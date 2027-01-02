"""Repairs papers that were cut badly, question by question: adds what is missing and replaces only what is wrong.
Ids, checks, topics and mark schemes of questions that are right are not touched.

    PY -I tools/ingest/repair.py --list papers.txt --out DIR              # dry run (default): DIR/plan.md to read
    PY -I tools/ingest/repair.py --papers 0417/2025/ 2281/2023/Oct/Nov/1/2 --out DIR
    PY -I tools/ingest/repair.py --apply --out DIR                         # does exactly what DIR/plan.json says
    PY -I tools/ingest/repair.py --undo --out DIR                          # puts every row back

A dry run fetches each paper, builds it with the importer as it is now (kept in DIR/build, so a second run is quick),
reads the bank (or --bank FILE, a snapshot made with the query in --print-bank-sql) and compares question by question.
Needs migration 20270102000056_repair_paper.sql for --apply and --undo. A question that a student's saved paper uses is
only ever given other marks. Old pictures are never deleted, so the undo is complete."""
from __future__ import annotations

import argparse
import collections
import concurrent.futures as cf
import difflib
import json
import multiprocessing as mp
import os
import re
import shutil
import sys
import threading
import urllib.parse
import uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import ingest  # noqa: E402
import manifest  # noqa: E402
from fetch import cached_ok  # noqa: E402

SAME_CUT = 0.9          # share of the two pictures' heights that must lie on each other
SAME_TEXT = 0.9         # a decoded text less like the stored one than this replaces it

BANK_SQL = """select json_agg(x) from (
 select e.id, s.code, es.year, es.series, e.paper_number, e.variant, e.total_marks,
  (select json_agg(json_build_object('id', q.id, 'n', q.question_number, 'marks', q.total_marks, 'status', q.status,
     'updated_at', q.updated_at, 'text', q.search_text,
     'used', exists(select 1 from generated_paper_items i where i.question_id = q.id)
          or exists(select 1 from user_question_history h where h.question_id = q.id),
     'parts', (select json_agg(json_build_object('label', p.display_label, 'marks', p.marks) order by p.sort_order)
                 from question_parts p where p.question_id = q.id),
     'segments', (select a.meta -> 'segments' from question_assets a where a.question_id = q.id and a.kind = 'page_crop' limit 1))
     order by q.sort_order) from questions q where q.exam_paper_id = e.id) as questions
 from exam_papers e join exam_sessions es on es.id = e.session_id
 join syllabus_versions v on v.id = e.syllabus_version_id join syllabuses s on s.id = v.syllabus_id
 where concat_ws('/', s.code, es.year, es.series, e.paper_number, coalesce(e.variant, '-')) in (%s)) x;"""


def paper_key(b: dict) -> str:
    return f"{b['code']}/{b['year']}/{b['series']}/{b['paper_number']}/{b.get('variant') or '-'}"


# ---------------------------------------------------------------- compare (pure)

def region(segments: list) -> dict:
    """{page: [(top, bottom)]} of a question's own picture (insert pages left out)."""
    out: dict = {}
    for s in segments or []:
        if not s.get("doc"):
            out.setdefault(s["page"], []).append((s["bbox"][1], s["bbox"][3]))
    return out


def height(r: dict) -> float:
    return sum(b - t for spans in r.values() for t, b in spans)


def common(a: dict, b: dict) -> float:
    return sum(max(0.0, min(b1, b2) - max(t1, t2))
               for page, spans in a.items() for t1, b1 in spans for t2, b2 in b.get(page, []))


def overlap(a: dict, b: dict) -> float:
    union = height(a) + height(b) - common(a, b)
    return common(a, b) / union if union else 0.0


def text_of(q: dict) -> str:
    return " ".join(i.get("text", "") for p in q["parts"] for bl in p["content"]["blocks"] for i in bl.get("inlines", []))


def marks_of(q: dict) -> int:
    return sum(p["marks"] or 0 for p in q["parts"])


def segments_of(q: dict) -> list:
    return q["assets"][0]["meta"]["segments"] if q.get("assets") else []


def _norm(t: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (t or "").lower()).strip()


def verdict(bank: dict, payload: dict) -> tuple[str, str]:
    """How far the new reading of the whole paper can be trusted: "good" (all numbers, marks add up), "better" (all
    numbers, marks nearer the printed total than the bank's) or "no"."""
    new = payload["questions"]
    nums = [int(q["question_number"]) for q in new]
    if nums != list(range(1, len(nums) + 1)):
        return "no", "the new reading has gaps in the numbering too"
    # numbers with no marks above the last one are not questions (a table read as questions)
    top = max((int(q["n"]) for q in bank["questions"] if str(q["n"]).isdigit() and q["marks"]), default=0)
    if len(nums) < top:
        return "no", f"the new reading has {len(nums)} questions, the bank goes up to {top}"
    checks = " ".join(payload["report"]["paper_checks"])
    total = payload["paper"]["total_marks"]
    have = sum(marks_of(q) for q in new)
    if "paper total not found" in checks:
        return "no", "no total on the cover to check against"
    if have == total or any(q["provenance"].get("choice_paper") for q in new):
        return "good", f"marks add up ({have}, cover {total})"
    was = sum(q["marks"] for q in bank["questions"])
    if abs(have - total) < abs(was - total):
        return "better", f"marks {have} of {total} (bank {was})"
    return "no", f"marks {have} of {total}, not nearer than the bank's {was}"


def _part_marks(b: dict, q: dict, marks: int) -> list | None:
    """The new marks for the parts the bank has, or None when they cannot be shared out."""
    old = b["parts"] or []
    new = {p["display_label"]: p["marks"] for p in q["parts"]}
    if {p["label"] for p in old} == set(new):
        return [{"display_label": k, "marks": v} for k, v in new.items()]
    if len(old) == 1:
        return [{"display_label": old[0]["label"], "marks": marks}]
    return None


def _text_parts(b: dict, q: dict) -> list | None:
    old = b["parts"] or []
    new = {p["display_label"]: p["content"] for p in q["parts"]}
    if {p["label"] for p in old} == set(new):
        return [{"display_label": k, "content": v} for k, v in new.items()]
    if len(old) == 1:
        lines = [bl for p in q["parts"] for bl in p["content"]["blocks"]]
        return [{"display_label": old[0]["label"], "content": {"v": 1, "blocks": lines}}]
    return None


def compare(bank: dict, payload: dict, decoded: bool = False) -> tuple[list, list, str]:
    """-> (changes, notes, verdict). bank: one row of BANK_SQL; payload: build.build_paper()'s."""
    trust, why = verdict(bank, payload)
    old = {str(q["n"]): q for q in bank["questions"]}
    new = {q["question_number"]: q for q in payload["questions"]}
    changes, notes = [], []
    if trust == "no":
        notes.append(f"left alone: {why}")      # only missing marks and unreadable text of the same pictures
    for n, q in new.items():
        b = old.get(n)
        marks = marks_of(q)
        if b is None:
            if trust == "no":
                continue
            if not q["assets"]:
                notes.append(f"question {n} is missing and has no picture: not added")
            else:
                changes.append({"action": "add", "n": n, "why": "missing from the bank", "question": q})
            continue
        a, z = region(b.get("segments")), region(segments_of(q))
        same = overlap(a, z) >= SAME_CUT
        change = None
        if same:
            if marks != b["marks"]:
                parts = _part_marks(b, q, marks)
                if marks < 1 or parts is None:
                    notes.append(f"question {n}: marks {b['marks']} -> {marks} cannot be applied to its parts")
                elif trust == "good" or (b["marks"] == 0 and marks <= payload["paper"]["total_marks"]
                                         and (trust == "better" or q["status"] == "approved")):
                    change = {"action": "marks", "why": f"marks {b['marks']} -> {marks}", "parts": parts,
                              "status": q["status"]}
            elif (decoded and not b["used"] and _norm(text_of(q))
                  and difflib.SequenceMatcher(None, _norm(b["text"])[:500], _norm(text_of(q))[:500], autojunk=False).ratio() < SAME_TEXT):
                parts = _text_parts(b, q)
                if parts:
                    change = {"action": "text", "why": "stored text is scrambled or misread", "parts": parts,
                              "content_hash": q["content_hash"]}
        elif trust != "no" and q["assets"] and marks >= 1:
            joined = [m for m, other in new.items() if m != n and m not in old and height(region(segments_of(other)))
                      and common(a, region(segments_of(other))) >= 0.7 * height(region(segments_of(other)))]
            swallowed = [m for m, other in new.items() if m != n and height(region(segments_of(other)))
                         and common(a, region(segments_of(other))) >= 0.7 * height(region(segments_of(other)))]
            short = height(z) and common(a, z) < 0.8 * height(z)
            evidence = []
            if b["marks"] != marks:
                evidence.append(f"marks {b['marks']} -> {marks}")
            if joined or swallowed:
                evidence.append(f"the stored picture also holds question {', '.join(joined or swallowed)}")
            if short and trust == "good":
                evidence.append("the stored picture misses part of the question")
            # where the new reading does not add up, only clear cases
            if evidence and (trust == "good" or b["marks"] == 0 or joined or swallowed):
                change = {"action": "replace", "why": "; ".join(evidence), "question": q,
                          "keep_ms_crop": marks == b["marks"]}
            else:
                notes.append(f"question {n}: cut differently now, no sign that the stored one is wrong")
        if change is None:
            continue
        if b["used"] and change["action"] != "marks":
            notes.append(f"question {n} is wrong ({change['why']}) but is in a student's saved paper: not touched")
            continue
        change.update(n=n, id=b["id"], updated_at=b["updated_at"],
                      old={"marks": b["marks"], "status": b["status"], "text": (b["text"] or "")[:120]})
        changes.append(change)
    extra = sorted(set(old) - set(new), key=lambda x: (len(x), x))
    if trust == "good":
        for n in [n for n in extra if old[n]["marks"] == 0 and not old[n]["used"] and old[n]["status"] != "retired"]:
            b = old[n]
            changes.append({"action": "retire", "n": n, "id": b["id"], "updated_at": b["updated_at"],
                            "why": "no marks and no such question in the paper",
                            "old": {"marks": 0, "status": b["status"], "text": (b["text"] or "")[:120]}})
            extra.remove(n)
    if extra and trust != "no":
        notes.append(f"in the bank but not found in the paper: {', '.join(extra)} (left as they are)")
    return changes, notes, trust


# ---------------------------------------------------------------- build

def _folder(root: str, key: str) -> str:
    return os.path.join(root, key.replace("/", "_"))


def _build(job: dict, paths: dict) -> dict:
    import build
    import pdfmodel
    try:
        res = build.build_paper(job, paths["qp"], paths.get("ms"), paths.get("in"), {})
        if res["status"] == "ok":
            res["decoded"] = any("decoded" in p.tags for p in pdfmodel.load(paths["qp"], only={1, 2}))
        return res
    except Exception as e:  # noqa: BLE001
        return {"status": "error", "reason": f"{type(e).__name__}: {e}"[:300]}


def from_mirror(mirror: str | None, url: str, to: str) -> None:
    """Puts the file of a local copy of the index (same folders as on the site) where the fetcher looks first."""
    if not mirror or os.path.exists(to):
        return
    parts = urllib.parse.unquote(urllib.parse.urlsplit(url).path).lstrip("/").split("/")
    local = os.path.join(mirror, *parts)
    if ".." not in parts and os.path.isfile(local) and cached_ok(local):
        shutil.copyfile(local, to)


def build_all(jobs: list, out: str, pdf_dir: str, workers: int, log, mirror: str | None = None) -> None:
    from fetch import Fetcher, FetchError
    fetcher = Fetcher(pdf_dir, log=lambda *a: None)
    todo = [j for j in jobs if not os.path.exists(os.path.join(_folder(out, j["key"]), "result.json"))]
    log(f"{len(todo)} papers to build ({len(jobs) - len(todo)} built before)")
    with cf.ProcessPoolExecutor(workers, mp_context=mp.get_context("fork")) as pool, cf.ThreadPoolExecutor(2) as net:
        one_at_a_time = threading.Lock()
        def one(job):
            paths = {}
            for k, row in (("qp", job["qp"]), ("ms", job.get("ms")), ("in", job.get("ins"))):
                if row:
                    try:
                        with one_at_a_time:
                            from_mirror(mirror, row["url"], fetcher.path_for(row["url"]))
                            paths[k] = fetcher.get(row["url"], attempts=5)
                    except FetchError as e:
                        if k == "qp":
                            return job, {"status": "error", "reason": f"download: {e}"[:300]}
            return job, pool.submit(_build, job, paths).result()
        for i, f in enumerate(cf.as_completed([net.submit(one, j) for j in todo]), 1):
            job, res = f.result()
            d = _folder(out, job["key"])
            os.makedirs(d, exist_ok=True)
            for n, pdf in enumerate(res.pop("crops", [])):
                with open(os.path.join(d, f"crop_{n:02d}.pdf"), "wb") as fh:
                    fh.write(pdf)
            with open(os.path.join(d, "result.json"), "w") as fh:
                json.dump(res, fh)
            if i % 20 == 0 or res["status"] != "ok":
                log(f"[{i}/{len(todo)}] {job['key']} {res['status']} {res.get('reason', '')}")


# ---------------------------------------------------------------- bank

def bank_rows(sb, jobs: list) -> list:
    """The same shape as BANK_SQL, read over the API. "used" is asked of the database (repair_used)."""
    versions = {}
    out = []
    for j in jobs:
        if not versions:
            versions = ingest.load_versions(sb, ingest.DEFAULTS["catalog"])
        vid = versions.get(j["syllabus"])
        papers = sb.select("exam_papers", {"select": "id,variant,total_marks,exam_sessions!inner(year,series)",
                                           "syllabus_version_id": f"eq.{vid}", "paper_number": f"eq.{j['paper_number']}",
                                           "exam_sessions.year": f"eq.{j['year']}", "exam_sessions.series": f"eq.{j['series']}"})
        papers = [p for p in papers if (p["variant"] or None) == (j.get("variant") or None)]
        if len(papers) != 1:
            continue
        try:
            used = set(sb.rpc("repair_used", {"p_paper": papers[0]["id"]}) or [])
        except Exception:  # noqa: BLE001 - before the migration; repair_paper() still refuses used questions
            used = set()
        qs = sb.select("questions", {"select": "id,question_number,total_marks,status,updated_at,search_text,"
                                               "question_parts(display_label,marks,sort_order),question_assets(kind,meta)",
                                     "exam_paper_id": f"eq.{papers[0]['id']}", "order": "sort_order"})
        out.append({"id": papers[0]["id"], "code": j["syllabus"], "year": j["year"], "series": j["series"],
                    "paper_number": j["paper_number"], "variant": j.get("variant"), "total_marks": papers[0]["total_marks"],
                    "questions": [{"id": q["id"], "n": q["question_number"], "marks": q["total_marks"], "status": q["status"],
                                   "updated_at": q["updated_at"], "text": q["search_text"], "used": q["id"] in used,
                                   "parts": [{"label": p["display_label"], "marks": p["marks"]}
                                             for p in sorted(q["question_parts"], key=lambda p: p["sort_order"])],
                                   "segments": next((a["meta"].get("segments") for a in q["question_assets"]
                                                     if a["kind"] == "page_crop"), None)} for q in qs]})
    return out


def snapshot(sb, ids: list) -> list:
    """Every row of these questions, as repair_undo() wants them."""
    if not ids:
        return []
    inside = f"in.({','.join(ids)})"
    qs = sb.select("questions", {"select": "*", "id": inside})
    rows = {t: sb.select(t, {"select": "*", "question_id": inside}) for t in ("question_parts", "question_assets", "mark_schemes")}
    parts = [p["id"] for p in rows["question_parts"]]
    answers = []
    for i in range(0, len(parts), 100):
        answers += sb.select("answers", {"select": "*", "part_id": f"in.({','.join(parts[i:i + 100])})"})
    reviews = sb.select("review_items", {"select": "*", "entity_id": inside})
    out = []
    for q in qs:
        q.pop("search", None)
        mine = {p["id"] for p in rows["question_parts"] if p["question_id"] == q["id"]}
        out.append({"question": q, "parts": [p for p in rows["question_parts"] if p["question_id"] == q["id"]],
                    "assets": [a for a in rows["question_assets"] if a["question_id"] == q["id"]],
                    "mark_schemes": [m for m in rows["mark_schemes"] if m["question_id"] == q["id"]],
                    "answers": [a for a in answers if a["part_id"] in mine],
                    "review_items": [r for r in reviews if r["entity_id"] == q["id"]]})
    return out


# ---------------------------------------------------------------- plan

def write_plan(out: str, plan: list, left: list) -> None:
    with open(os.path.join(out, "plan.json"), "w") as f:
        json.dump(plan, f)
    count = collections.Counter(c["action"] for p in plan for c in p["changes"])
    approved = collections.Counter(c["question"]["status"] for p in plan for c in p["changes"] if "question" in c)
    lines = ["# repair plan", "",
             f"{sum(bool(p['changes']) for p in plan)} papers change: {count['add']} questions added, "
             f"{count['replace']} replaced, {count['marks']} get other marks only, {count['text']} get readable text only, "
             f"{count['retire']} that are no questions are retired.",
             f"New and replaced questions: {approved['approved']} pass the importer's own checks, "
             f"{approved['needs_review']} wait for review.", ""]
    for p in plan:
        if not p["changes"] and not p["notes"]:
            continue
        lines.append(f"## {p['key']}  ({p['verdict']})")
        for c in p["changes"]:
            status = f" [{c['question']['status']}]" if "question" in c else ""
            lines.append(f"- {c['action']} {c['n']}{status}: {c['why']}")
        lines += [f"- note: {n}" for n in p["notes"]]
        lines.append("")
    if left:
        lines += ["## not built", ""] + [f"- {k}: {why}" for k, why in left]
    with open(os.path.join(out, "plan.md"), "w") as f:
        f.write("\n".join(lines) + "\n")


def make_plan(a, log) -> int:
    jobs, _ = manifest.build_jobs(a.manifest)
    wanted = list(a.papers or [])
    if a.list:
        with open(a.list) as f:
            wanted += [ln.strip() for ln in f if ln.strip()]
    if not wanted:
        raise SystemExit("name the papers: --papers or --list")
    jobs = [j for j in jobs if any(j["key"] == w or (w.endswith("/") and j["key"].startswith(w)) for w in wanted)]
    build_dir = a.built or os.path.join(a.out, "build")
    build_all(jobs, build_dir, a.pdf_dir, a.workers, log, a.mirror)
    if a.bank:
        bank = []
        for path in a.bank:
            with open(path) as f:
                bank += json.load(f)
    else:
        from sbclient import Supabase
        bank = bank_rows(Supabase(a.env, a.secrets), jobs)
    bank = {paper_key(b): b for b in bank}
    plan, left = [], []
    for j in jobs:
        d = _folder(build_dir, j["key"])
        with open(os.path.join(d, "result.json")) as f:
            res = json.load(f)
        if j["key"] not in bank:
            left.append((j["key"], "not in the bank"))
        elif res["status"] != "ok":
            left.append((j["key"], res.get("reason", res["status"])))
        else:
            changes, notes, trust = compare(bank[j["key"]], res["payload"], res.get("decoded", False))
            for c in changes:
                if "question" in c:
                    for asset in c["question"]["assets"]:
                        sp = asset["storage_path"]
                        if sp.startswith("__CROP_"):
                            asset["file"] = os.path.abspath(os.path.join(d, f"crop_{int(sp[7:-2]):02d}.pdf"))
                if c["action"] == "add":
                    c["id"] = str(uuid.uuid4())
            plan.append({"key": j["key"], "exam_paper_id": bank[j["key"]]["id"], "verdict": trust,
                         "changes": changes, "notes": notes})
    wanted_missing = [w for w in wanted if not w.endswith("/") and w not in {j["key"] for j in jobs}]
    left += [(w, "not in the manifest") for w in wanted_missing]
    write_plan(a.out, plan, left)
    with open(os.path.join(a.out, "plan.md")) as f:
        log("".join(f.readlines()[:5]).strip())
    log(f"read {os.path.join(a.out, 'plan.md')}; then --apply")
    return 0


# ---------------------------------------------------------------- apply, undo

def apply(a, log, sb=None) -> int:
    if sb is None:
        from sbclient import Supabase
        sb = Supabase(a.env, a.secrets)
    with open(os.path.join(a.out, "plan.json")) as f:
        plan = json.load(f)
    undo_path = os.path.join(a.out, "undo.jsonl")
    done = {json.loads(ln)["key"] for ln in open(undo_path)} if os.path.exists(undo_path) else set()
    failed = 0
    for p in plan:
        if not p["changes"] or p["key"] in done:
            continue
        uploaded = []
        try:
            for c in p["changes"]:
                for asset in c.get("question", {}).get("assets", []):
                    if "file" in asset:
                        path = f"qa/{uuid.uuid4()}.pdf"
                        with open(asset.pop("file"), "rb") as f:
                            sb.upload(ingest.BUCKET, path, f.read(), "application/pdf")
                        uploaded.append(path)
                        asset["storage_path"] = path
            before = snapshot(sb, [c["id"] for c in p["changes"] if c["action"] != "add"])
            entry = {"key": p["key"], "ts": ingest.now(), "added": [c["id"] for c in p["changes"] if c["action"] == "add"],
                     "questions": before, "uploaded": uploaded}
            with open(undo_path, "a") as f:             # written before the change, so it is there whatever happens
                f.write(json.dumps(entry) + "\n")
                f.flush()
                os.fsync(f.fileno())
            r = sb.rpc("repair_paper", {"p": {"exam_paper_id": p["exam_paper_id"], "changes": p["changes"]}})
            log(p["key"], r)
        except Exception as e:  # noqa: BLE001 - one paper is one transaction: nothing of it was changed
            failed += 1
            log(p["key"], "NOT changed:", str(e)[:300])
            if uploaded:
                try:
                    sb.delete_objects(ingest.BUCKET, uploaded)
                except Exception:  # noqa: BLE001
                    pass
            _forget(undo_path, p["key"])
    log(f"finished, {failed} papers not changed. Replaced questions lost their mark scheme picture where the marks "
        "changed: run ms_crops.py run --missing, then the topic tagger for the added ones.")
    return 1 if failed else 0


def _forget(undo_path: str, key: str) -> None:
    if os.path.exists(undo_path):
        with open(undo_path) as f:
            keep = [ln for ln in f if json.loads(ln)["key"] != key]
        with open(undo_path + ".tmp", "w") as f:
            f.writelines(keep)
        os.replace(undo_path + ".tmp", undo_path)


def undo(a, log, sb=None) -> int:
    if sb is None:
        from sbclient import Supabase
        sb = Supabase(a.env, a.secrets)
    undo_path = os.path.join(a.out, "undo.jsonl")
    with open(undo_path) as f:
        entries = [json.loads(ln) for ln in f]
    failed = 0
    for e in reversed(entries):
        try:
            log(e["key"], sb.rpc("repair_undo", {"p": {"added": e["added"], "questions": e["questions"]}}))
            _forget(undo_path, e["key"])
        except Exception as ex:  # noqa: BLE001
            failed += 1
            log(e["key"], "not undone:", str(ex)[:300])
    return 1 if failed else 0


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--papers", nargs="*", help="job keys, or prefixes ending in /")
    ap.add_argument("--list", help="file with one job key per line")
    ap.add_argument("--out", required=False)
    ap.add_argument("--dry-run", action="store_true", help="the default")
    ap.add_argument("--apply", action="store_true")
    ap.add_argument("--undo", action="store_true")
    ap.add_argument("--bank", nargs="*", help="JSON snapshot files instead of reading the database")
    ap.add_argument("--print-bank-sql", action="store_true", help="print the read-only query for --bank")
    ap.add_argument("--mirror", help="local copy of the index (collect.py) to take files from before downloading")
    ap.add_argument("--built", help="folder with papers already built (default <out>/build)")
    ap.add_argument("--workers", type=int, default=2)
    for k in ("manifest", "env", "secrets", "pdf_dir"):
        ap.add_argument("--" + k.replace("_", "-"), default=ingest.DEFAULTS[k])
    a = ap.parse_args(argv)
    log = ingest.Log(None)
    if a.print_bank_sql:
        keys = list(a.papers or []) + ([ln.strip() for ln in open(a.list) if ln.strip()] if a.list else [])
        print(BANK_SQL % ", ".join("'" + k.replace("'", "") + "'" for k in keys))
        return 0
    if not a.out:
        ap.error("--out is required")
    if sum((a.apply, a.undo, a.dry_run)) > 1:
        ap.error("one of --dry-run, --apply, --undo")
    os.makedirs(a.out, exist_ok=True)
    os.makedirs(a.pdf_dir, exist_ok=True)
    if a.apply:
        return apply(a, log)
    if a.undo:
        return undo(a, log)
    return make_plan(a, log)


if __name__ == "__main__":
    sys.exit(main())
