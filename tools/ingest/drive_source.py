"""The owner's own Google Drive folder (or a local copy of it) as the importer's first source.

list-source.ts lists it and reads the names with the site's own code. Here those files become the
same paper jobs as manifest.build_jobs makes, a Drive file taking the place of the one from the
index (which stays as the fallback when the download fails). Nothing is guessed: files that can't
be placed are in the report."""
from __future__ import annotations

import difflib
import filecmp
import json
import os
import re
import subprocess
from collections import Counter, defaultdict

import manifest

HERE = os.path.dirname(os.path.abspath(__file__))
DOWNLOAD = "https://drive.usercontent.google.com/download?id={}&export=download&confirm=t"
SLOT = {"question_paper": "qp", "mark_scheme": "ms", "insert": "ins"}
MONTH = {"Jan": 1, "Feb/Mar": 3, "May/Jun": 6, "Oct/Nov": 11}
EDEXCEL = {**{c: ("IGCSE", s) for s, c in manifest.EDX_IGCSE.items()}, **{c: ("IAL", s) for s, c in manifest.EDX_IAL.items()}}
SAME_TEXT = 0.9
# the specification before ours ("4PH0", "WPH01"): its papers are in the library, but their questions don't go into the bank
OLD_UNIT = re.compile(r"^(?:W(?:AC|BI|BS|CH|EC|LA|PH|MA|DM)0\d|6[A-Z]{2}\d\d|6\d{3})$")


def older_course(paper: str, variant: str | None) -> bool:
    return bool(re.match(r"4[A-Z]{2}0", variant or "") or OLD_UNIT.match(paper or ""))


def read(source: str) -> dict:
    """Lists a Drive folder link or a local folder; see list-source.ts for what comes back."""
    if not source.startswith("http") and not os.path.isdir(source):
        raise SystemExit(f"--source: no such folder: {source}")
    r = subprocess.run(["node", os.path.join(HERE, "list-source.ts"), source], capture_output=True, text=True,
                       timeout=1800, env={**os.environ, "NODE_USE_ENV_PROXY": "1"})
    if r.returncode:
        lines = [ln for ln in r.stderr.splitlines() if "Error:" in ln]
        raise SystemExit(f"--source could not be read: {(lines or ['node failed'])[0][:300]}")
    return json.loads(r.stdout)


def _row(f: dict, drive: bool) -> dict:
    return {"filename": f["name"], "drive": True,
            "url": DOWNLOAD.format(f["id"]) if drive else None, "local": None if drive else f["id"],
            "drive_id": f["id"] if drive else None}


def _tidy(name: str) -> str:
    """The name without " (1)" and "Copy of"."""
    n = re.sub(r"(\.pdf)+$", "", name.lower())
    return re.sub(r"\s*\([1-9]\d?\)$|^copy of |[ _-]+copy$", "", n).strip()


def jobs_from(listing: dict, jobs: list, all_variants: bool = False) -> tuple[list, dict]:
    """(jobs that have at least one file in the source, report). `jobs` are the manifest's own."""
    known = {j["key"]: j for j in jobs}
    levels = {**{j["syllabus"]: (j["level"], j["subject"]) for j in jobs if j["board"] == "Cambridge"}, **EDEXCEL}
    rep = {"source": listing["name"], "complete": listing["complete"], "files": len(listing["files"]),
           "not_pdf": listing["others"], "unread": [], "other_spec": [], "copies": [], "two_files": [], "left_out": [],
           "no_question_paper": [], "not_for_questions": Counter()}

    papers = defaultdict(lambda: defaultdict(list))
    for f in listing["files"]:
        slot = SLOT.get(f["kind"])
        if slot is None:
            rep["not_for_questions"][f["kind"]] += 1
            continue
        if f["otherSpec"]:
            rep["other_spec"].append(f["path"])
            continue
        missing = [w for w, k in (("subject", "code"), ("year", "year"), ("session", "series"), ("paper number", "paper")) if not f[k]]
        if missing:
            rep["unread"].append((f["path"], "no clear " + ", ".join(missing)))
        elif f["code"] not in levels:
            rep["unread"].append((f["path"], f"{f['code']} is not one of our subjects"))
        else:
            papers[(f["code"], f["year"], f["series"], f["paper"], f["variant"])][slot].append(f)

    # one variant per Cambridge paper, as in the manifest: the one we have, else 2, else the lowest
    variants = defaultdict(set)
    for (code, year, series, paper, v), slots in papers.items():
        if re.fullmatch(r"\d{4}", code) and slots.get("qp"):
            variants[(code, year, series, paper)].add(v)
    have = {(j["syllabus"], j["year"], j["series"], j["paper_number"]): j["variant"] for j in jobs if j["board"] == "Cambridge"}

    out = []
    for (code, year, series, paper, v), slots in sorted(papers.items(), key=lambda kv: tuple(str(x) for x in kv[0])):
        key = f"{code}/{year}/{series}/{paper}/{v or '-'}"
        cambridge = bool(re.fullmatch(r"\d{4}", code))
        skip = (manifest.CAM_SKIP_PAPERS if cambridge else manifest.EDX_SKIP_PAPERS).get((code, paper)) or (
            "the course before this one" if older_course(paper, v) else None)
        if skip:
            rep["left_out"].append((key, skip))
            continue
        if cambridge and not all_variants:
            there = variants[(code, year, series, paper)]
            want = have.get((code, year, series, paper), "2" if "2" in there else min(there, key=str, default=v))
            if v != want:
                rep["left_out"].append((key, f"another variant of a paper we take (variant {want or 'none'})"))
                continue
        rows = {s: _row(_pick(files, key, listing["drive"], rep), listing["drive"]) for s, files in slots.items()}
        old = known.get(key)
        if not old and "qp" not in rows:
            rep["no_question_paper"] += [f["path"] for files in slots.values() for f in files]
            continue
        level, subject = levels[code]
        job = dict(old) if old else dict(
            board="Cambridge" if cambridge else "Edexcel", level=level, subject=subject, syllabus=code, year=year, series=series,
            month=MONTH[series], paper_number=paper, variant=v, component_code=paper + (v or ""), qp=None, ms=None, ins=None, key=key)
        for s, row in rows.items():
            if job[s]:
                row["fallback"] = job[s]
            if s == "ins" and not cambridge:
                row["booklet"] = True
            job[s] = row
        out.append(job)
    order = {c: i for i, c in enumerate(manifest.PRIORITY)}
    out.sort(key=lambda j: (order.get(j["syllabus"], 999), -j["year"], j["month"], j["paper_number"], j["variant"] or ""))
    rep["papers"] = len(out)
    return out, rep


def _pick(files: list, key: str, drive: bool, rep: dict) -> dict:
    """The file with the plainest name. The others are second copies, or go in the report as a question to the owner."""
    files = sorted(files, key=lambda f: (len(f["name"]), f["path"]))
    first = files[0]
    for f in files[1:]:
        same = filecmp.cmp(first["id"], f["id"], shallow=False) if not drive else _tidy(f["name"]) == _tidy(first["name"])
        if same:
            rep["copies"].append(f["path"])
        else:
            rep["two_files"].append((key, first["path"], f["path"]))
    return first


def file_ids(job: dict) -> list:
    """The source's files of a job: if they are the same as last time there is nothing to do."""
    out = []
    for s in ("qp", "ms", "ins"):
        row = job.get(s) or {}
        if row.get("drive"):
            out.append(row["drive_id"] or f"{row['filename']}:{os.path.getsize(row['local'])}")
    return out


# ---------------------------------------------------------------- the paper in the bank

def bank_paper(sb, job: dict, version_id: str) -> tuple[str, list] | None:
    """(id, questions) of this paper in the question bank, or None."""
    rows = sb.select("exam_papers", {"select": "id,variant,exam_sessions!inner(year,series)", "syllabus_version_id": f"eq.{version_id}",
                                     "paper_number": f"eq.{job['paper_number']}", "exam_sessions.year": f"eq.{job['year']}",
                                     "exam_sessions.series": f"eq.{job['series']}"})
    rows = [r for r in rows if (r["variant"] or None) == (job.get("variant") or None)]
    if len(rows) != 1:
        return None
    qs = sb.select("questions", {"select": "question_number,total_marks,content_hash,search_text,mark_schemes(id)",
                                 "exam_paper_id": f"eq.{rows[0]['id']}"})
    return (rows[0]["id"], qs) if qs else None


def _text(q: dict) -> str:
    runs = [i.get("text", "") for p in q["parts"] for b in p["content"]["blocks"] for i in b.get("inlines", [])]
    return " ".join(runs)


def _norm(t: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (t or "").lower()).strip()


def differs(bank: list, payload: dict) -> str | None:
    """None when the bank already has this content, else what is different, in a few words."""
    old = {str(q["question_number"]): q for q in bank}
    new = {q["question_number"]: q for q in payload["questions"]}
    if set(old) != set(new):
        return f"{len(old)} questions in the bank, {len(new)} in the file"
    marks = [n for n in new if old[n]["total_marks"] != sum(p["marks"] or 0 for p in new[n]["parts"])]
    if marks:
        return f"other marks for question {', '.join(marks[:8])}"
    text = [n for n in new if old[n]["content_hash"] != new[n]["content_hash"]
            and difflib.SequenceMatcher(None, _norm(old[n]["search_text"]), _norm(_text(new[n])), autojunk=False).ratio() < SAME_TEXT]
    if text:
        return f"other text in question {', '.join(text[:8])}"
    schemes = [n for n in new if new[n]["mark_schemes"] and not old[n]["mark_schemes"]]
    return f"the bank has no mark scheme for question {', '.join(schemes[:8])}" if schemes else None


# ---------------------------------------------------------------- report

def report(rep: dict, path: str | None, out=print) -> None:
    out(f"source \"{rep['source']}\": {rep['files']} PDFs, {rep['papers']} papers with something to use"
        + ("" if rep["complete"] else " (NOT READ TO THE END)"))
    out(f"  not used for questions: {dict(rep['not_for_questions'])}")
    for name, what in (("unread", "names that don't say enough"), ("other_spec", "another specification (modular or double award)"),
                       ("two_files", "two different files for one paper (first one used)"), ("no_question_paper", "no question paper to go with it"),
                       ("left_out", "left out"), ("copies", "second copies"), ("not_pdf", "not a PDF")):
        rows = rep[name]
        if rows:
            out(f"  {what}: {len(rows)}")
            for r in rows[:15]:
                out("     " + (r if isinstance(r, str) else ": ".join(r)))
            if len(rows) > 15:
                out("     ...")
    if path:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(rep, f, indent=1, ensure_ascii=False)
        out(f"  whole list: {path}")
