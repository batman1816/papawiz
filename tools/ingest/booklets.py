"""Matches the owner's Source Booklet PDFs (a local folder, sub-folders fine) to the Edexcel papers
that were left out for want of one, by paper/unit code, month and year in the file name:
"WBS11 January 2024.pdf", "4EA1 01R May 2024.pdf". Anything unclear is reported, not guessed."""
from __future__ import annotations

import filecmp
import os
import re

CODE = re.compile(r"(?<![A-Z0-9])(W[A-Z]{2}\d{2}|4[A-Z]{2}\d)(?![0-9])")
DATE8 = re.compile(r"(?<!\d)(20\d\d)(0[1-9]|1[0-2])([0-3]\d)(?!\d)")
YEAR = re.compile(r"(?<!\d)(20[12]\d)(?!\d)")
MONTHS = (("Jan", r"JAN(UARY)?"), ("Feb/Mar", r"FEB(RUARY)?|MAR(CH)?"), ("May/Jun", r"MAY|JUNE?|SUMMER"),
          ("Oct/Nov", r"OCT(OBER)?|NOV(EMBER)?"))
MONTH_NO = {1: "Jan", 2: "Feb/Mar", 3: "Feb/Mar", 5: "May/Jun", 6: "May/Jun", 10: "Oct/Nov", 11: "Oct/Nov"}


def _fields(name: str) -> dict:
    """What one file or folder name says: any of code, year, series, paper ('1', '1R')."""
    t = re.sub(r"[_\-.,()&+/\\]+", " ", name.upper())
    out = {}
    codes = set(CODE.findall(t))
    if len(codes) == 1:
        out["code"] = codes.pop()
    d = DATE8.search(t)
    if d and int(d.group(2)) in MONTH_NO:
        out["year"], out["series"] = int(d.group(1)), MONTH_NO[int(d.group(2))]
        t = t[:d.start()] + " " + t[d.end():]
    else:
        years = set(YEAR.findall(t))
        if len(years) == 1:
            out["year"] = int(years.pop())
        # a month may be glued to the year or the code ("Jan2024"), never part of a longer word ("MARKET")
        found = {s for s, rx in MONTHS if re.search(rf"(?<![A-Z])(?:{rx})(?![A-Z])", t)}
        if len(found) == 1:
            out["series"] = found.pop()
    code = out.get("code", "")
    if code.startswith("4"):
        rest = t.split(code, 1)[1]
        m = re.match(r"\s*(?:(?:PAPER|UNIT)\s*)?0?([1-9])\s*(R?)(?![A-Z0-9])", rest) or \
            re.search(r"(?<![A-Z])PAPER\s*0?([1-9])\s*(R?)(?![A-Z0-9])", t) or \
            re.search(r"(?<![A-Z0-9])0([1-9])\s*(R?)(?![A-Z0-9])", t)
        if m:
            out["paper"] = m.group(1) + m.group(2)
    return out


def parse_name(relpath: str) -> dict:
    """Fields from the file name, gaps filled from the folders above it (nearest first)."""
    parts = os.path.normpath(relpath).split(os.sep)
    out = _fields(os.path.splitext(parts[-1])[0])
    for folder in reversed(parts[:-1]):
        for k, v in _fields(folder).items():
            out.setdefault(k, v)
    return out


def job_id(job: dict) -> tuple:
    paper = job["paper_number"] + ("R" if job.get("variant") == "R" else "")
    if job["level"] == "IAL":
        return (job["paper_number"], job["year"], job["series"], None)
    return (job["syllabus"], job["year"], job["series"], paper)


def waiting(job: dict, state: dict) -> bool:
    """True when the paper is in the list of those that still need a booklet (or could not finish)."""
    r = state.get(job["key"])
    return bool(r) and r.get("status") != "ingested" and (
        "booklet" in r.get("reason", "") or r.get("status") in ("failed", "dry"))


def scan(folder: str) -> list:
    out = []
    for root, dirs, files in os.walk(folder):
        dirs.sort()
        out += [os.path.relpath(os.path.join(root, f), folder) for f in sorted(files) if f.lower().endswith(".pdf")]
    return out


def match(folder: str, jobs: list, state: dict) -> tuple[dict, list, list]:
    """Returns (matched {job key: path}, unmatched [(file, why)], jobs still lacking a booklet)."""
    by_id = {}
    for j in jobs:
        if j["board"] == "Edexcel" and not j.get("ins"):
            by_id.setdefault(job_id(j), []).append(j)
    found: dict = {}
    unmatched = []
    for rel in scan(folder):
        f = parse_name(rel)
        missing = [n for k, n in (("code", "paper code"), ("series", "month"), ("year", "year")) if k not in f]
        if f.get("code", "").startswith("4") and "paper" not in f:
            missing.append("paper number")
        if missing:
            unmatched.append((rel, "name has no clear " + ", ".join(missing)))
            continue
        ial = f["code"].startswith("W")
        hits = by_id.get((f["code"], f["year"], f["series"], None if ial else f["paper"]), [])
        usable = [j for j in hits if waiting(j, state)]
        if len(usable) == 1:
            found.setdefault(usable[0]["key"], []).append(rel)
        elif not hits:
            unmatched.append((rel, "no such paper in the index (or outside --only/--syllabus)"))
        else:
            done = any(state.get(j["key"], {}).get("status") == "ingested" for j in hits)
            unmatched.append((rel, "paper is already imported" if done else
                              "more than one paper fits" if usable else "that paper is not waiting for a booklet"))
    matched = {}
    for key, rels in found.items():
        paths = [os.path.join(folder, r) for r in rels]
        if all(filecmp.cmp(paths[0], p, shallow=False) for p in paths[1:]):
            matched[key] = paths[0]
        else:
            unmatched += [(r, f"different files for the same paper {key}: keep one") for r in rels]
    lacking = [j for j in jobs if j["board"] == "Edexcel" and waiting(j, state) and j["key"] not in matched
               and "booklet" in state[j["key"]].get("reason", "")]
    return matched, unmatched, lacking


def report(matched: dict, unmatched: list, lacking: list, out=print) -> None:
    out(f"booklets matched: {len(matched)}")
    for k, p in sorted(matched.items()):
        out(f"  {k}  <-  {os.path.basename(p)}")
    out(f"booklet files not used: {len(unmatched)}")
    for rel, why in unmatched:
        out(f"  {rel}: {why}")
    out(f"papers still without a booklet: {len(lacking)}")
    for k in sorted(j["key"] for j in lacking):
        out(f"  {k}")
