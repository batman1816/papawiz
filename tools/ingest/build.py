"""Turns one downloaded paper (question paper, mark scheme, optional insert) into an
ingest_paper payload plus the question crop PDFs. Pure function of the files: no network.

Runs inside worker processes; the caller uploads the crops (and fills their storage paths)
and calls the RPC.
"""
from __future__ import annotations

import hashlib
import itertools
import os
import re
import time

import crop
import difficulty
import markscheme
import pdfmodel
import segment

METHOD = "importer v1"
LICENCE = {
    "Cambridge": "Cambridge University Press & Assessment",
    "Edexcel": "Pearson Education Ltd",
}
LICENCE_NOTES = ("Past paper imported at the platform owner's instruction from a public index; "
                 "redistribution rights not verified.")
DRIVE_NOTES = ("Past paper imported at the platform owner's instruction from the owner's own Google Drive; "
               "redistribution rights not verified.")
MAX_Q_TEXT = 500           # search text only (the crop is the question); keeps the trigram index small
INSERT_REF = re.compile(r"\binsert\b|\bsource\s+[A-H1-9]\b|\btext\s+[A-D]\b|\bpassage\b|\bcase study\b|\bextract\b", re.I)

# ---------------------------------------------------------------- small helpers

# Edexcel Source Booklets. Business and Accounting questions all work from the booklet, often without
# saying so; elsewhere it is attached to the questions that point at it.
BOOKLET_ALL = {"YBS11", "YAC11"}
BOOKLET_REF = re.compile(
    r"\bbooklet\b|\binsert\b|\bpassage\b|\bcase study\b|\bextract\b|\bsource\s+[A-H1-9]\b|"
    r"\btext\s+(?:[A-D]|one|two|three)\b|\blines?\s+\d|\bthe writers?\b|\bin the section\b", re.I)


def booklet_users(syllabus: str, texts: list) -> list:
    """Which questions (by position) get the booklet; all of them when we cannot tell."""
    hit = [syllabus in BOOKLET_ALL or bool(BOOKLET_REF.search(t or "")) for t in texts]
    return hit if any(hit) else [True] * len(texts)


def content(text: str) -> dict:
    text = (text or "").replace("\x00", "").strip()
    blocks = [{"type": "paragraph", "inlines": [{"type": "text", "text": ln}]}
              for ln in text.split("\n") if ln.strip()] or [
        {"type": "paragraph", "inlines": [{"type": "text", "text": "(see image)"}]}]
    return {"v": 1, "blocks": blocks}


def norm_hash(text: str) -> str:
    t = re.sub(r"[^a-z0-9]+", " ", (text or "").lower()).strip()
    return hashlib.sha1(t.encode()).hexdigest()


def sha256_file(path: str) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def clip(text: str, n: int) -> str:
    text = (text or "").replace("\x00", "").strip()
    return text if len(text) <= n else text[: n - 1].rstrip() + "…"


# ---------------------------------------------------------------- heuristics

def question_type(mcq: bool, text: str, marks: int, n_parts: int, has_figure: bool) -> str:
    t = (text or "").lower()
    if mcq:
        return "multiple_choice"
    if marks >= 6 and re.search(r"\b(discuss|evaluate|assess|to what extent|justify your answer|analyse)\b", t):
        return "essay"
    if re.search(r"\b(calculate|work out|find the value|show that|determine the value|solve)\b", t):
        return "calculation"
    if re.search(r"\b(table|graph|data|extract|source|chart)\b", t):
        return "data_response"
    if has_figure or re.search(r"\b(diagram|fig\.|figure)\b", t):
        return "diagram_based"
    if n_parts > 1:
        return "structured"
    return "short_answer"


def a2_paper(job: dict) -> bool:
    """Second-year (A2) components, which are harder than AS ones."""
    pn = job["paper_number"]
    if job["board"] == "Cambridge" and job["level"] == "A Level":
        a2 = {"9709": {"3", "6"}, "9702": {"4", "5"}, "9701": {"4", "5"}, "9700": {"4", "5"}, "8291": set()}
        return pn in a2.get(job["syllabus"], {"3", "4"})
    if job["board"] == "Edexcel" and job["level"] == "IAL":
        m = re.match(r"^W([A-Z]{2})(\d)(\d)$", pn)
        if not m:
            return False
        fam, n = m.group(1), int(m.group(3))
        if fam in ("PH", "CH", "BI"):
            return n >= 4
        if fam in ("FM", "ME", "ST", "AC", "IT", "LA"):
            return n >= 2
        return n >= 3
    return False


def difficulties(questions: list, job: dict, tier: str | None) -> list:
    """questions: [(number, marks)] in order -> [(slug, score)]; within-paper ranking (difficulty.py)."""
    return difficulty.rank([m for _, m in questions], difficulty.shift_for(tier, a2_paper(job)))


def title_for(job: dict, cover: dict, pages: list) -> str:
    pn = job["paper_number"]
    var = job.get("variant")
    if job["board"] == "Cambridge":
        t = cover.get("title") or f"Paper {pn}"
        return t
    # Edexcel
    if job["level"] == "IAL":
        name = None
        lines = [ln.text.strip() for ln in pages[0].lines] if pages else []
        for i, t in enumerate(lines):
            if re.match(r"^International Advanced (Subsidiary|Level)", t) and i + 1 < len(lines):
                nxt = lines[i + 1]
                if len(nxt) > 3 and not re.match(r"^(paper|you must|time|total|unit$)", nxt, re.I):
                    name = nxt
                    break
        if not name:
            for t in lines[:30]:
                m = re.match(r"^Unit\s*\d+\s*:?\s*(.+)$", t)
                if m and len(m.group(1)) > 3:
                    name = t
                    break
        base = name or f"Unit {pn}"
    else:
        base = f"Paper {pn}"
        if pn.endswith("H"):
            base += " Higher Tier"
        elif pn.endswith("F"):
            base += " Foundation Tier"
    if var == "R":
        base += " (alternative paper R)"
    elif var == "U":
        base += " (unused paper)"
    elif var == "A":
        base += " (paper A)"
    return clip(base, 120)


def tier_for(job: dict, cover: dict) -> str | None:
    if job["board"] == "Edexcel" and job["level"] != "IAL":
        pn = job["paper_number"]
        if pn.endswith("H"):
            return "higher"
        if pn.endswith("F"):
            return "foundation"
        return None
    return cover.get("tier")


def choice_ok(marks: list, total: int, answer_n: int | None) -> bool:
    if len(marks) > 14:
        return False
    sizes = [answer_n] if answer_n else range(1, len(marks))
    for k in sizes:
        for combo in itertools.combinations(marks, k):
            if sum(combo) == total:
                return True
    return False


# ---------------------------------------------------------------- crops

def question_segments(L, q, pages):
    """One segment per page of the question, from just right of the question number to the
    right content edge. Where content reaches left of that edge (axis labels, wide tables) the
    segment starts at the content instead and the number itself is whited out."""
    segs = []
    for r in q.regions:
        pg = pages[r.page]
        if r.bottom - r.top < 4:
            continue
        b = L.body[r.page]
        lefts = [ln.x0 for p, ln in q.lines
                 if p == r.page and ln is not q.start.line and not segment.ANSWER_LINE.match(ln.text)]
        if r.page == q.start.page:
            lefts += [w.x0 for w in q.start.line.words[1:]]
        for (gx0, gt, gx1, gb, kind) in pg.graphics:
            if gt >= r.top - 1 and gb <= r.bottom + 1 and gx0 >= b[0] - 1 and 1 < gx1 - gx0 < 0.9 * (b[2] - b[0]):
                lefts.append(gx0)
        x0 = L.crop_x0
        noise = list(L.noise.get(r.page, []))
        widened = False
        if lefts and min(lefts) < x0 - 0.5:
            x0 = max(b[0], min(lefts) - 2.0)
            widened = True
            if r.page == q.start.page:
                w = q.start.word
                noise.append((w.x0 - 1.0, w.top - 1.0, w.x1 + 1.0, w.bottom + 1.0))
        segs.append(dict(page=pg, x0=x0, top=r.top, x1=L.crop_x1, bottom=r.bottom, noise=noise, widened=widened))
    return segs


def trim_segments(segs, rend, noise):
    out = []
    for sg in segs:
        tr = crop.trim_vertical(sg["page"], sg["x0"], sg["top"], sg["x1"], sg["bottom"], sg.get("rend", rend),
                                sg.get("noise", noise.get(sg["page"].index, [])))
        if tr and tr[1] - tr[0] > 3:
            out.append({**sg, "top": tr[0], "bottom": tr[1]})
    return out


def insert_segments(ins_path: str):
    """Content pages of an insert as full-width segments (cover and blank pages dropped)."""
    pages = pdfmodel.load(ins_path)
    rend = crop.Renderer(ins_path)
    segs = []
    for pg in pages:
        body, noise = segment.page_body(pg)
        if pg.index == 0 and len(pages) > 1:
            continue
        if segment.is_blank_page(pg, body):
            continue
        txt = " ".join(ln.text for ln in pg.lines).lower()
        if "blank page" in txt and len(pg.lines) < 6:
            continue
        segs.append(dict(page=pg, x0=body[0], top=body[1], x1=body[2], bottom=body[3], rend=rend, noise=noise, doc="in"))
    segs = trim_segments(segs, rend, {})
    return segs, len(pages)


# ---------------------------------------------------------------- main entry

def build_paper(job: dict, qp_path: str, ms_path: str | None, in_path: str | None, fetched: dict) -> dict:
    """Returns {"status": "ok"|"skip", "reason", "payload", "crops": [bytes], "stats"}.
    payload questions carry asset placeholders: storage_path "__CROP_<i>__"."""
    t0 = time.time()
    pages = pdfmodel.load(qp_path, max_pages=120)
    rend = crop.Renderer(qp_path)
    L = segment.analyse(pages, job["board"], rend)
    cover = L.cover
    if cover.get("listening"):
        return {"status": "skip", "reason": "listening paper (audio needed)"}
    if cover.get("computer_practical"):
        return {"status": "skip", "reason": "computer practical (files needed)"}
    if cover.get("needs_booklet") and not in_path:
        return {"status": "skip", "reason": "needs a separate source/resource booklet that is not in the index"}
    if not L.questions:
        return {"status": "skip", "reason": "no questions found (layout not recognised)"}
    mcq = bool(cover.get("mcq"))
    tier = tier_for(job, cover)

    ms = {}
    if ms_path:
        try:
            ms = markscheme.parse(pdfmodel.load(ms_path, max_pages=120))
        except Exception as e:  # noqa: BLE001 - a broken mark scheme must not stop the paper
            ms = {}
            L.warnings.append(f"mark scheme unparsed: {type(e).__name__}")

    ins_segs, ins_pages = ([], 0)
    if in_path:
        try:
            ins_segs, ins_pages = insert_segments(in_path)
        except Exception as e:  # noqa: BLE001
            L.warnings.append(f"insert unreadable: {type(e).__name__}")
    booklet = bool((job.get("ins") or {}).get("booklet"))
    if booklet and not ins_segs:
        return {"status": "skip", "reason": "the source booklet given could not be read or has no content pages"}

    infos = []
    for q in L.questions:
        parts, problem = segment.build_parts(q, mcq)
        marks = sum(p.marks or 0 for p in parts)
        infos.append((q, parts, problem, marks))

    # ---- paper-level validation
    nums = [q.number for q in L.questions]
    total = cover.get("total_marks")
    s = sum(m for *_, m in infos)
    paper_reasons = []
    if nums != list(range(1, len(nums) + 1)):
        paper_reasons.append(f"question numbers not 1..N ({nums[:3]}…)")
    if L.gaps:
        paper_reasons.append("gap in question numbering")
    choice = False
    if total is None:
        paper_reasons.append("paper total not found on cover")
    elif s != total:
        if (cover.get("choice") or cover.get("answer_n")) and choice_ok([m for *_, m in infos], total, cover.get("answer_n")):
            choice = True
        else:
            paper_reasons.append(f"question marks sum to {s}, cover says {total}")
    if mcq and any(m != 1 for *_, m in infos):
        paper_reasons.append("multiple-choice paper with non-1-mark items")

    qmarks = [(q.number, m) for q, _, _, m in infos]
    diffs = difficulties(qmarks, job, tier)

    takes_booklet = booklet_users(job["syllabus"], [q.text for q, *_ in infos]) if booklet else []
    questions, crops = [], []
    n_appr = n_rev = 0
    for idx, (q, parts, problem, marks) in enumerate(infos):
        reasons = list(paper_reasons)
        if marks < 1:
            reasons.append("no marks found")
        # Owner rule: anything the importer is unsure about goes to needs_review, never approved.
        if problem:
            reasons.append(f"parts uncertain: {problem}")
        if ms_path and not ms:
            reasons.append("mark scheme could not be read")
        elif ms and ms.get(q.number) is None:
            reasons.append("no mark scheme entry found for this question")
        elif ms and ms.get(q.number) is not None:
            m0 = ms[q.number]
            if not (m0.rows or m0.key):
                reasons.append("mark scheme entry is empty")
            elif not ((m0.scheme_marks == marks) or (mcq and m0.key is not None)):
                reasons.append(f"mark scheme marks ({m0.scheme_marks}) differ from question marks ({marks})")
        if any(w.startswith("insert unreadable") for w in L.warnings):
            reasons.append("insert booklet could not be read")
        segs = trim_segments(question_segments(L, q, pages), rend, L.noise)
        widened = any(sg.get("widened") for sg in segs)
        if not segs:
            reasons.append("empty crop")
            continue_crop = False
        else:
            continue_crop = True
        uses_insert = bool(ins_segs) and (INSERT_REF.search(q.text or "") is not None)
        if ins_segs and not any(INSERT_REF.search(qq.text or "") for qq, *_ in infos):
            uses_insert = True        # paper needs the insert but no question names it: attach to all
        if booklet:
            uses_insert = takes_booklet[idx]
        all_segs = segs + (ins_segs if uses_insert else [])
        if not continue_crop:
            pdf, meta, enc = b"", [], "none"
        else:
            pdf, meta, enc = crop.encode_segments(rend, all_segs, L.noise)
        h_total = sum(m["h_pt"] for m in meta)
        if continue_crop and (h_total < 20 or any(m["h_pt"] > 900 for m in meta)):
            reasons.append("crop size implausible")
        if len(pdf) > 9_500_000:
            reasons.append("crop over 9.5 MB")
            pdf = b""
        if widened:
            reasons.append("crop had to be widened to the left (layout uncertain)")
        reasons += [f for f in q.flags if f.startswith("top edge unsure")]
        status = "needs_review" if reasons else "approved"
        if status == "approved":
            n_appr += 1
        else:
            n_rev += 1
        diff, dscore = diffs[idx]
        text = clip(q.text, MAX_Q_TEXT)
        has_fig = any(g[4] in ("image", "curve") for r in q.regions for g in pages[r.page].graphics
                      if r.top <= g[1] <= r.bottom)
        qtype = question_type(mcq, q.text, marks, len([p for p in parts if p.marks is not None]), has_fig)
        part_rows = []
        budget = MAX_Q_TEXT
        for p in parts:
            ptxt = clip(p.text or (text if len(parts) == 1 else ""), max(80, budget))
            budget = max(0, budget - len(ptxt))
            part_rows.append({
                "key": p.key, "parent_key": p.parent_key, "label": p.label, "display_label": p.display_label,
                "sort_order": p.sort_order, "content": content(ptxt or f"Question {p.display_label}"),
                "marks": p.marks, "type": qtype if p.marks is not None else None,
                "page_number": p.page + 1, "selectable_alone": False,
            })
        assets = []
        if pdf:
            crops.append(pdf)
            first = meta[0]
            assets.append({
                "kind": "page_crop", "storage_path": f"__CROP_{len(crops) - 1}__", "mime_type": "application/pdf",
                "width": int(max(m["w_pt"] for m in meta)), "height": int(round(h_total)),
                "page_number": first["page"], "bbox": first["bbox"],
                "sha256": hashlib.sha256(pdf).hexdigest(), "is_primary": True,
                "alt_text": f"Question {q.number} as printed",
                "meta": {"segments": [{k: m[k] for k in ("page", "bbox", "w_pt", "h_pt", "dpi", "encoding") }
                                      | ({"doc": m["doc"]} if m.get("doc") else {}) for m in meta],
                         "dpi": crop.G4_DPI, "encoding": enc, "bytes": len(pdf),
                         "number_x_pt": round(q.start.word.x0, 2)},
            })
        mss, answers = [], []
        m_ = ms.get(q.number)
        if m_ and (m_.rows or m_.key):
            ok = (m_.scheme_marks == marks) or (mcq and m_.key is not None)
            ctext = m_.compact() if m_.rows else ""
            if mcq and m_.key:
                ctext = f"Answer: {m_.key}"
            mss.append({"part_key": None, "page_number": m_.page, "content": content(ctext or "(see mark scheme)"),
                        "marks": m_.scheme_marks or None, "status": "approved" if ok else "needs_review",
                        "document_key": "ms"})
            if mcq and m_.key:
                answers.append({"part_key": part_rows[0]["key"], "answer_type": "mcq_key", "value_text": m_.key,
                                "content": content(m_.key)})
        pages_used = sorted({r.page + 1 for r in q.regions})
        conf = 0.9 if status == "approved" else (0.6 if not paper_reasons else 0.4)
        qrow = {
            "question_number": str(q.number), "sort_order": q.number, "document_key": "qp",
            "type": qtype, "difficulty": diff, "difficulty_score": dscore, "status": status,
            "page_start": pages_used[0] if pages_used else None, "page_end": pages_used[-1] if pages_used else None,
            "content_hash": norm_hash(f"{job['syllabus']}|{q.text}"), "extraction_confidence": conf,
            "provenance": {"qp_pages": pages_used, "method": METHOD, "difficulty": difficulty.VERSION,
                           "type": "heuristic v1 (keywords)", "parts": problem or "ok",
                           **({"insert_pages": True} if uses_insert else {}),
                           **({"crop_widened_left": True} if widened else {}), **({"choice_paper": True} if choice else {})},
            "stem": None, "parts": part_rows, "assets": assets, "mark_schemes": mss, "answers": answers, "topics": [],
        }
        if status == "needs_review":
            qrow["review"] = {"reason": clip("; ".join(dict.fromkeys(reasons)), 400)}
        questions.append(qrow)

    docs = []
    for key, kind, path in (("qp", "question_paper", qp_path), ("ms", "mark_scheme", ms_path), ("in", "insert", in_path)):
        if not path:
            continue
        row = job[{"qp": "qp", "ms": "ms", "in": "ins"}[key]]
        np_ = len(pages) if key == "qp" else (ins_pages if key == "in" else None)
        if np_ is None:
            try:
                import pypdfium2 as pdfium
                d = pdfium.PdfDocument(path)
                np_ = len(d)
                d.close()
            except Exception:  # noqa: BLE001
                np_ = None
        docs.append({"key": key, "kind": kind, "file_name": row["filename"], "sha256": sha256_file(path),
                     "size_bytes": os.path.getsize(path), "page_count": np_,
                     "storage_provider": "gdrive" if row.get("drive_id") else "supabase",
                     "external_file_id": row.get("drive_id"), "mime_type": "application/pdf",
                     "provenance": {"source_url": row["url"], "fetched_at": fetched.get(key)}})

    payload = {
        "syllabus_version_id": None,   # filled by the caller
        "session": {"year": job["year"], "series": job["series"], "month": job["month"]},
        "paper": {"paper_number": job["paper_number"], "variant": job.get("variant"),
                  "component_code": job["component_code"], "tier": tier,
                  "title": title_for(job, cover, pages), "duration_minutes": cover.get("duration_minutes"),
                  "total_marks": total if total is not None else s},
        "licence": {"status": "owner_authorised", "rights_holder": LICENCE[job["board"]], "notes": DRIVE_NOTES if job["qp"].get("drive") else LICENCE_NOTES},
        "documents": docs,
        "questions": questions,
        "report": {"method": METHOD, "questions": len(questions), "approved": n_appr, "needs_review": n_rev,
                   "paper_checks": paper_reasons or ["ok"], "warnings": L.warnings[:10],
                   "mark_scheme_questions": len(ms), "insert_pages": len(ins_segs), "seconds": round(time.time() - t0, 1)},
    }
    return {"status": "ok", "payload": payload, "crops": crops,
            "stats": {"questions": len(questions), "approved": n_appr, "needs_review": n_rev,
                      "crop_bytes": sum(len(c) for c in crops), "qp_bytes": os.path.getsize(qp_path)}}
