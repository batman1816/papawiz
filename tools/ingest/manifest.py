"""Scope selection: turns the crawl manifest (one row per PDF) into paper jobs (one per question
paper, paired with its mark scheme and insert), in the priority order of the brief.

Cambridge: one variant per (syllabus, year, series, paper number): variant 2 when it exists,
else the lowest. Edexcel: every paper; "R" papers (alternative time-zone versions) become
variant "R" of the same paper number."""
from __future__ import annotations

import json
import re
from collections import defaultdict

CAM_SERIES = {"Feb/Mar": ("Feb/Mar", 3), "May/Jun": ("May/Jun", 6), "Oct/Nov": ("Oct/Nov", 11)}
EDX_SERIES = {"Jan": ("Jan", 1), "Mar": ("Feb/Mar", 3), "May": ("May/Jun", 6), "Jun": ("May/Jun", 6),
              "Oct": ("Oct/Nov", 11), "Nov": ("Oct/Nov", 11)}

EDX_IGCSE = {"Accounting": "4AC1", "Bangla": "4BA0", "Biology": "4BI1", "Business Studies": "4BS1",
             "Chemistry": "4CH1", "Commerce": "4CM1", "Economics": "4EC1", "English Language A": "4EA1",
             "English Language B": "4EB1", "English Literature": "4ET1", "Further Pure Mathematics": "4PM1",
             "Human Biology": "4HB1", "ICT": "4IT1", "Mathematics A": "4MA1", "Mathematics B": "4MB1",
             "Physics": "4PH1"}
EDX_IAL = {"Accounting": "YAC11", "Biology": "YBI11", "Business": "YBS11", "Chemistry": "YCH11",
           "Economics": "YEC11", "French": "YFR01", "IT": "YIT11", "Law": "YLA11", "Mathematics": "YMA01",
           "Physics": "YPH11", "Psychology": "YPS01", "Spanish": "YSP01"}

# Priority order of the brief (syllabus codes).
PRIORITY = (
    "4024 5054 5070 5090 4037 7707 2281 7115 2210 1123 7094 3204 5014 "
    "0580 0625 0620 0610 0606 0452 0455 0450 0478 0417 0500 "
    "4MA1 4PH1 4CH1 4BI1 4PM1 4MB1 4AC1 4EC1 4BS1 4HB1 4IT1 4CM1 4EA1 4EB1 4ET1 4BA0 "
    "9709 9702 9701 9700 9706 9708 9609 9618 9084 9990 8291 "
    "YMA01 YPH11 YCH11 YBI11 YAC11 YEC11 YBS11 YIT11 YLA11 YPS01 YFR01 YSP01"
).split()

# Components that cannot be answered as a printed written paper: practical work on a computer
# with source files. (Listening/speaking/coursework components are not in the manifest; lab
# practical tests are written papers and are kept.)
CAM_SKIP_PAPERS = {("0417", "2"): "computer practical (source files)",
                   ("0417", "3"): "computer practical (source files)",
                   ("9618", "4"): "computer practical (program files)"}
EDX_SKIP_PAPERS = {("4IT1", "2"): "computer practical (source files)"}

MONTHS = {"january": "Jan", "february": "Feb", "march": "Mar", "may": "May", "june": "Jun",
          "october": "Oct", "november": "Nov"}

_EDX_A = re.compile(
    r"^(?P<pfx>[A-Za-z,]*?)(?P<kind>question[-_ ]?paper|mark[-_ ]?scheme)-?(?P<pu>paper|unit)\s*"
    r"(?P<num>[0-9A-Za-z]+)(?:\((?P<code>[A-Za-z0-9]+)\))?-(?P<month>[A-Za-z]+)(?P<year>\d{4})"
    r"(?:\([A-Za-z]+\))?\.+pdf$", re.I)
_EDX_B = re.compile(
    r"^(?P<spec>[0-9a-z]{4,5})[-_](?P<paper>[0-9a-z]{1,4})[-_](?P<kind>que|qp|rms|ms|msc|pmt)[-_]"
    r"(?P<date>\d{8})\.pdf$", re.I)
_EDX_C = re.compile(r"^(?P<subj>[A-Za-z]+)_Paper_(?P<num>\d)_(?P<kind>QP|MS)\.pdf$", re.I)
_SCI_LETTER = {"biology": "B", "chemistry": "C", "physics": "P"}


def _norm_edx_paper(tok: str) -> tuple[str, str | None]:
    """'1HR' -> ('1H', 'R'); '2RF' -> ('2F', 'R'); '01r' -> ('1', 'R'); '1P' -> ('1P', None)."""
    t = tok.upper()
    variant = None
    m = re.match(r"^0*(\d+)([A-Z]*)$", t)
    if not m:
        return t, None
    digits, letters = m.group(1), m.group(2)
    if "R" in letters:
        variant = "R"
        letters = letters.replace("R", "")
    return digits + letters, variant


def parse_edexcel(row: dict) -> dict | None:
    """Returns {kind, paper_number, variant, unit_code, provisional} or None if unparseable."""
    fn = row["filename"]
    level = row["level"]
    m = _EDX_A.match(fn)
    if m:
        kind = "qp" if m.group("kind").lower().startswith("question") else "ms"
        pfx = m.group("pfx").lower()
        provisional = "provisional" in pfx
        unused = "unused" in pfx
        num, code = m.group("num"), (m.group("code") or "").upper() or None
        if level == "IAL":
            if code and re.match(r"^W[A-Z]{2}\d{2}$", code):
                um = re.match(r"^(\d+)([A-Z]*)$", num.upper())
                # filenames sometimes carry the wrong unit code (e.g. Unit2(WSP01)): trust the unit number
                if m.group("pu").lower() == "unit" and um and code[-1] != um.group(1)[-1]:
                    code = code[:-1] + um.group(1)[-1]
                var = (um.group(2) or None) if um else None   # Unit1A(WMA11): alternative paper "A"
                if unused:
                    var = "U"
                return dict(kind=kind, paper_number=code, variant=var, unit_code=code, provisional=provisional)
            if code:  # e.g. Paper1(YLA1): Law papers carry the qualification code only
                pn, var = _norm_edx_paper(num)
                return dict(kind=kind, paper_number=pn, variant=var, unit_code=None, provisional=provisional)
            return None
        pn, var = _norm_edx_paper(num)
        return dict(kind=kind, paper_number=pn, variant=var, unit_code=None, provisional=provisional)
    m = _EDX_B.match(fn)
    if m:
        k = m.group("kind").lower()
        kind = "qp" if k in ("que", "qp") else "ms" if k in ("rms", "ms", "msc") else None
        if kind is None:
            return None
        spec, paper = m.group("spec").upper(), m.group("paper")
        if level == "IAL" and re.match(r"^W[A-Z]{2}\d{2}$", spec):
            var = "R" if "R" in paper.upper() else None
            return dict(kind=kind, paper_number=spec, variant=var, unit_code=spec, provisional=False)
        pn, var = _norm_edx_paper(paper)
        return dict(kind=kind, paper_number=pn, variant=var, unit_code=None, provisional=False)
    m = _EDX_C.match(fn)
    if m and level == "IGCSE":
        letter = _SCI_LETTER.get(m.group("subj").lower(), "")
        return dict(kind="qp" if m.group("kind").upper() == "QP" else "ms", paper_number=m.group("num") + letter,
                    variant=None, unit_code=None, provisional=False)
    return None


def _cam_key(r):
    return (r["code"], r["year"], r["session"], r["paper"])


def build_jobs(manifest_path: str) -> tuple[list[dict], list[dict]]:
    """Returns (jobs, skipped) where each job is one question paper to ingest."""
    rows = json.load(open(manifest_path, encoding="utf-8"))
    jobs, skipped = [], []

    # ---- Cambridge ----
    cam = []
    for r in rows:
        if r["board"] != "Cambridge" or not r.get("paper"):
            continue
        r = dict(r)
        if r["paper"] == "0" and r.get("variant"):  # "qp_02" = single-variant paper 2
            r["paper"], r["variant"] = r["variant"], None
        cam.append(r)
    qps = defaultdict(list)
    others = defaultdict(list)
    for r in cam:
        if r["kind"] == "qp":
            qps[_cam_key(r)].append(r)
        others[(_cam_key(r), r.get("variant"), r["kind"])].append(r)
    for key, group in qps.items():
        code, year, session, paper = key
        variants = {r.get("variant"): r for r in group}
        if "2" in variants:
            v = "2"
        else:
            v = sorted(variants, key=lambda x: (x is None, x or ""))[0]
        qp = variants[v]
        if (code, paper) in CAM_SKIP_PAPERS:
            skipped.append(dict(qp=qp["filename"], reason=CAM_SKIP_PAPERS[(code, paper)]))
            continue
        ms = (others.get((key, v, "ms")) or [None])[0]
        ins = others.get((key, v, "in")) or []
        series, month = CAM_SERIES[session]
        jobs.append(dict(
            board="Cambridge", level=qp["level"], subject=qp["subject"], syllabus=code, year=year,
            series=series, month=month, paper_number=paper, variant=v,
            component_code=f"{paper}{v}" if v else paper,
            qp=qp, ms=ms, ins=ins[0] if ins else None,
            key=f"{code}/{year}/{series}/{paper}/{v or '-'}"))

    # ---- Edexcel ----
    edx = [r for r in rows if r["board"] == "Edexcel"]
    groups = defaultdict(lambda: {"qp": [], "ms": []})
    for r in edx:
        if r["kind"] not in ("qp", "ms"):
            continue
        p = parse_edexcel(r)
        if p is None:
            skipped.append(dict(qp=r["filename"], reason="unparsed Edexcel filename"))
            continue
        if p["kind"] != r["kind"]:
            p["kind"] = r["kind"]  # folder kind wins
        code = (EDX_IGCSE if r["level"] == "IGCSE" else EDX_IAL).get(r["subject"])
        if code is None:
            continue
        gk = (code, r["year"], r["session"], p["paper_number"], p["variant"])
        groups[gk][p["kind"]].append((p, r))
    for gk, g in groups.items():
        code, year, session, pn, var = gk
        if not g["qp"]:
            continue
        g["qp"].sort(key=lambda pr: (pr[0]["provisional"], pr[1]["filename"]))
        g["ms"].sort(key=lambda pr: (pr[0]["provisional"], pr[1]["filename"]))
        for i, (p, qp) in enumerate(g["qp"]):
            if (code, pn) in EDX_SKIP_PAPERS:
                skipped.append(dict(qp=qp["filename"], reason=EDX_SKIP_PAPERS[(code, pn)]))
                continue
            if i > 0:
                skipped.append(dict(qp=qp["filename"], reason=f"duplicate QP for {gk}"))
                continue
            series, month = EDX_SERIES[session]
            ms = g["ms"][0][1] if g["ms"] else None
            jobs.append(dict(
                board="Edexcel", level=qp["level"], subject=qp["subject"], syllabus=code, year=year,
                series=series, month=month, paper_number=pn, variant=var,
                component_code=pn + (var or ""),
                qp=qp, ms=ms, ins=None,
                key=f"{code}/{year}/{series}/{pn}/{var or '-'}"))

    order = {c: i for i, c in enumerate(PRIORITY)}
    ser = {"Jan": 0, "Feb/Mar": 1, "May/Jun": 2, "Oct/Nov": 3}
    jobs.sort(key=lambda j: (order.get(j["syllabus"], 999), -j["year"], ser[j["series"]],
                             j["paper_number"], j["variant"] or ""))
    return jobs, skipped


if __name__ == "__main__":
    import sys
    from collections import Counter
    jobs, skipped = build_jobs(sys.argv[1])
    print("jobs", len(jobs), Counter(j["board"] for j in jobs))
    print("with ms", sum(1 for j in jobs if j["ms"]), "with insert", sum(1 for j in jobs if j["ins"]))
    print("qp MB", round(sum(j["qp"]["size"] for j in jobs) / 1e6, 1),
          "ms MB", round(sum((j["ms"] or {}).get("size", 0) for j in jobs) / 1e6, 1))
    print("skipped", Counter(s["reason"].split(" for ")[0] for s in skipped))
    for s in skipped:
        if s["reason"].startswith("unparsed"):
            print("  ", s)
