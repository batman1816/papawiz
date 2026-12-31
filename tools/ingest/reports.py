"""Splits examiner reports into one short note per question: what students got wrong and what helps.

    PY -I tools/ingest/reports.py extract <report.pdf | folder | Google Drive folder link> --out notes.json
    PY -I tools/ingest/reports.py upload notes.json        # refuses while the table examiner_notes doesn't exist

A Cambridge report covers every variant of a syllabus in one file; each "Paper 0625/42" in it gives
notes of its own. An Edexcel report ("Principal Examiner Feedback") is about one paper. Subject, year,
session and paper come from the file's name and folders, read by the site's own code, and are checked
against what the report itself says; when the two disagree the file is left out and named.

The notes help the marking AI to word its feedback. They never decide a mark, and they never reach a student as they are."""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from collections import Counter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import drive_source  # noqa: E402

NOTE_MAX = 1200            # characters per question, also a check in the table
MIN_NOTE = 25
SERIES = {"january": "Jan", "march": "Feb/Mar", "may": "May/Jun", "june": "May/Jun", "summer": "May/Jun",
          "october": "Oct/Nov", "november": "Oct/Nov"}
MONTH = {1: "Jan", 5: "May/Jun", 6: "May/Jun", 10: "Oct/Nov", 11: "Oct/Nov"}

PARTS = r"((?:\s*\(?(?:[a-h]|i{1,3}|iv|v|vi{0,3})\)|\s*[a-h](?=[\s:.]*$))(?:\s*\(?(?:[a-h]|i{1,3}|iv|v|vi{0,3})\))*)?"
HEAD = re.compile(rf"^(?:Questions?|Qu?)\s*\.?\s*0*(\d{{1,2}}){PARTS}(?:\s*(?:and|&|,|to|-|–)\s*(?:Q(?:uestion)?\s*)?0*(\d{{1,2}}))?\s*(?:[:.–-].{{0,60}})?$", re.I)
LABEL = re.compile(r"^((?:\((?:[a-h]|i{1,3}|iv|v|vi{0,3})\)\s*)+)(?=\S)", re.I)
STOP = re.compile(r"^((paper |exam |overall |general )?(summary|conclusions?|comments|advice|recommendations?|introduction)|grade boundaries|key messages?|"
                  r"section [a-e]\b.{0,40}|comments on specific questions|report on individual questions|pearson education limited.*|"
                  r"based on (their|the) performance.*)\s*:?$", re.I)
COMPONENT = re.compile(r"^Paper\s+(\d{4})/0?(\d)(\d)?\b")
CAMBRIDGE_HEAD = re.compile(r"\b(\d{4})\s+(.{3,60}?)\s+(March|June|November)\s+(20\d\d)\b")
PUBLICATION = re.compile(r"Publications?\s+Code\s*:?\s*([0-9A-Z]{4,5})[_ ]([0-9A-Z_ ]+)", re.I)


# ---------------------------------------------------------------- reading the PDF

def lines_of(path: str) -> list:
    """[(page, x0, top, bold, text)] without running heads, page numbers and the bits of broken-up formulas."""
    import pdfplumber
    out, seen = [], Counter()
    with pdfplumber.open(path) as pdf:
        if len(pdf.pages) > 400:
            raise ValueError("more than 400 pages")
        for i, pg in enumerate(pdf.pages):
            h = float(pg.height)
            here = set()
            for ln in pg.extract_text_lines(return_chars=True):
                text = re.sub(r"[\ue000-\uf8ff\x00-\x1f]", "", ln["text"]).strip()
                if not text:
                    continue
                # "Question 2 (a)" can stand at the very top of page after page, and is no running head
                edge = (ln["top"] < h * 0.07 or ln["top"] > h * 0.91) and not HEAD.match(text)
                mark = re.sub(r"\d+", "#", text)
                if edge:
                    here.add(mark)
                chars = [c for c in ln["chars"] if not c["text"].isspace()]
                bold = sum("bold" in c["fontname"].lower() for c in chars) / max(1, len(chars))
                out.append((i, round(ln["x0"]), ln["top"], bold, text, edge, mark))
            seen.update(here)
            pg.close()
    return [(p, x, t, b, s) for p, x, t, b, s, edge, mark in out if not (edge and (seen[mark] > 2 or re.fullmatch(r"[\d\s]+", s)))]


def prose(text: str) -> bool:
    """A line with words in it. Formulas come out of the PDF in pieces that say nothing."""
    letters = len(re.findall(r"[A-Za-z]", text))
    return bool(re.search(r"[A-Za-z]{3,}", text)) and letters > 0.45 * len(text.replace(" ", ""))


def split(lines: list) -> dict:
    """{question number: [(part label or "", text)]} of the lines of one paper."""
    body = [x for _, x, _, _, s in lines if len(s) > 60]
    left = Counter(body).most_common(1)[0][0] if body else 0
    notes: dict = {}
    now: list = []             # the questions the text belongs to
    part = ""
    for _, x, _, bold, text in lines:
        head = HEAD.match(text)
        if head and (bold > 0.5 or len(text) < 30):
            first, last = int(head[1]), int(head[3] or head[1])
            if last < first or last - first > 9:
                last = first
            pair = re.search(r"\band\b|&|,", text, re.I) and head[3]
            now = [str(first), str(last)] if pair else [str(n) for n in range(first, last + 1)]
            part = _label(head[2] or "")
            continue
        if bold > 0.5 and STOP.match(text):
            now, part = [], ""
            continue
        if not now:
            continue
        before = max((rows[-1][1] for rows in (notes.get(q) for q in now) if rows), default="")
        # "(c)" at the start of a line can also be the middle of "in part (c)"
        label = LABEL.match(text) if x <= left + 4 and (not before or re.search(r"[.!?:)”\"]$", before)) else None
        if label:
            new = _label(label[1])
            # "(ii)" under "(a)" is (a)(ii); "(b)" starts again
            part = part.split("(i")[0].split("(v")[0] + new if re.match(r"\((i|v)", new) and part else new
            text = text[label.end():].strip()
        if x > left + 45 or not prose(text):      # a comment on a student's work shown as a picture, or a piece of a formula
            continue
        for q in now:
            rows = notes.setdefault(q, [])
            if rows and rows[-1][0] == part:
                rows[-1][1] += " " + text
            else:
                rows.append([part, text])
    return notes


def _label(s: str) -> str:
    return "".join(f"({m.lower()})" for m in re.findall(r"[a-h](?![a-z])|[iv]+", s, re.I))


# ---------------------------------------------------------------- short notes

WRONG = re.compile(r"\b(errors?|mistakes?|misconceptions?|misunderst\w+|misread\w*|confus\w+|incorrect\w*|wrong\w*|fail\w*|forgot\w*|forget\w*|omit\w*|"
                   r"lost|lose|losing|did not|didn.t|do not|unable|struggl\w+|weaker|instead of|rather than|not (?:enough|sufficient)|insufficient|poor\w*|"
                   r"only (?:a )?(?:few|minority|the (?:most|best|strongest))|challenging|difficult\w*|careless\w*|premature\w*)\b", re.I)
ADVICE = re.compile(r"\b(should|must|need(?:s|ed)? to|remember|remind\w*|ensure|advised|encouraged|important|essential|required|expected)\b", re.I)
EMPTY = re.compile(r"\b(well answered|answered well|good (?:start|discriminat)|accessible|straightforward|high standard)\b", re.I)


# what is left of a sentence whose formula fell to pieces: "s i n =", "used the vector rather than 2 .", "= + ="
BROKEN = re.compile(r"\b(?:[a-z] ){2,}[a-z]\b|[=+×÷][\s,]*[=+×÷]|=\s*(?:[a-z]{4,}|$)|[a-z0-9] [.,;](?:\s|$)|^\W*$", re.I)


def sentences(text: str) -> list:
    text = re.sub(r"\s+", " ", text).strip()
    return [s for s in (s.strip(" •") for s in re.split(r"(?<=[.!?])\s+(?=[A-Z(‘'\"“•])|\s(?=•)", text)) if s and not BROKEN.search(s)]


def shorten(rows: list, limit: int = NOTE_MAX) -> str:
    """The rows as "(a) ...\\n(b) ...". Too long: the sentences about mistakes and advice stay, spread over the parts."""
    parts = [(label, sentences(text)) for label, text in rows]
    size = lambda keep: sum(len(s) + 1 for i, (_, ss) in enumerate(parts) for j, s in enumerate(ss) if (i, j) in keep) + sum(len(l) + 2 for l, _ in parts)  # noqa: E731,E741
    keep = {(i, j) for i, (_, ss) in enumerate(parts) for j in range(len(ss))}
    if size(keep) > limit:
        ranked = {}
        for i, (_, ss) in enumerate(parts):
            score = {j: 2 * bool(WRONG.search(s)) + bool(ADVICE.search(s)) - bool(EMPTY.search(s)) - (len(s) > 400) for j, s in enumerate(ss)}
            ranked[i] = sorted(score, key=lambda j: (-score[j], j))
        keep = set()
        for turn in range(max(map(len, ranked.values()), default=0)):          # one sentence for every part, then the next
            for i, order in ranked.items():
                if turn < len(order) and size(keep | {(i, order[turn])}) <= limit:
                    keep.add((i, order[turn]))
    out = []
    for i, (label, ss) in enumerate(parts):
        text = " ".join(s for j, s in enumerate(ss) if (i, j) in keep)
        if text:
            out.append(f"{label} {text}".strip())
    return "\n".join(out)


# ---------------------------------------------------------------- one report

def paper_key(code, year, series, paper, variant) -> str:
    """The same key as paperKey in src/features/library/merge.ts and paper_key_of in the database."""
    return "|".join([code.upper(), str(year), series, (paper or "").upper(), (variant or "").upper()])


def _notes(key: str, lines: list) -> list:
    out = []
    for q, rows in sorted(split(lines).items(), key=lambda kv: int(kv[0])):
        # "Q02(b)(ii)" in the note of question 2: the question can have another number in a paper made from the bank
        note = shorten([[label, re.sub(rf"\b(?:Q|[Qq]uestion )0*{q} ?(?=\()", "part ", text)] for label, text in rows])
        if len(note) >= MIN_NOTE:
            out.append({"paper_key": key, "question": q, "note": note})
    return out


def read_report(path: str, name: dict) -> tuple[list, str | None]:
    """(notes, problem). `name` is what the file name and folders say: code, year, series, paper, variant; any may be None."""
    lines = lines_of(path)
    if not lines:
        return [], "no text in it (a scan?)"
    top = " ".join(s for p, _, _, _, s in lines if p < 2)
    sections = [i for i, ln in enumerate(lines) if ln[3] > 0.5 and COMPONENT.match(ln[4])]
    if sections:
        return _cambridge(path, name, lines, sections)

    # ---- Edexcel: one paper
    pub = PUBLICATION.search(top)
    said = {}
    if pub:
        said["code"] = pub[1].upper()
        when = re.search(r"(?<!\d)(2\d)(0[156]|1[01])(?!\d)", pub[2])
        if when:
            said["year"], said["series"] = 2000 + int(when[1]), MONTH[int(when[2])]
        p = re.match(r"0?(\d)([A-Z]?)(R?)(?:_|\s|$)", pub[2].upper())
        if p and not said["code"].startswith("W"):
            said["paper"], said["variant"] = p[1] + p[2].replace("R", ""), "R" if "R" in p[2] + p[3] else None
        if said["code"].startswith("W"):
            said["paper"] = said["code"]
            said["code"] = None
    for k in ("code", "year", "series", "paper"):
        if said.get(k) and name.get(k) and said[k] != name[k]:
            return [], f"the name says {name[k]}, the report itself {said[k]}"
    code, year, series, paper = (name.get(k) or said.get(k) for k in ("code", "year", "series", "paper"))
    variant = name.get("variant") if name.get("paper") else said.get("variant")
    if code and code not in drive_source.EDEXCEL:
        return [], f"{code} is not one of our subjects"
    if not (code and year and series and paper):
        return [], "no clear " + ", ".join(w for w, v in (("subject", code), ("year", year), ("session", series), ("paper", paper)) if not v)
    notes = _notes(paper_key(code, year, series, paper, variant), lines)
    return notes, None if notes else "no question headings found"


def _cambridge(path: str, name: dict, lines: list, sections: list) -> tuple[list, str | None]:
    import pdfplumber
    with pdfplumber.open(path) as pdf:
        head = CAMBRIDGE_HEAD.search(re.sub(r"\s+", " ", (pdf.pages[0].crop((0, 0, pdf.pages[0].width, 80)).extract_text() or "")))
    if not head:
        return [], "the report doesn't say its session"
    code, year, series = head[1], int(head[4]), SERIES[head[3].lower()]
    for k, v in (("code", code), ("year", year), ("series", series)):
        if name.get(k) and name[k] != v:
            return [], f"the name says {name[k]}, the report itself {v}"
    out = []
    for i, j in zip(sections, sections[1:] + [len(lines)]):
        m = COMPONENT.match(lines[i][4])
        if m[1] == code:
            out += _notes(paper_key(code, year, series, m[2], m[3]), lines[i + 1:j])
    return out, None if out else "no question headings found"


# ---------------------------------------------------------------- command line

def extract(source: str, pdf_dir: str, out=print) -> dict:
    folder = source.startswith("http") or os.path.isdir(source)
    listing = drive_source.read(source if folder else os.path.dirname(os.path.abspath(source)))
    files = [f for f in listing["files"] if (f["kind"] == "examiner_report" if folder else f["id"] == os.path.abspath(source))]
    fetcher = None
    if listing["drive"]:
        from fetch import Fetcher
        fetcher = Fetcher(pdf_dir, log=lambda *x: None)
    notes: dict = {}
    problems, papers = [], {}
    for f in files:
        if f["otherSpec"]:
            problems.append((f["path"], "another specification (modular)"))
            continue
        path = None
        try:
            path = fetcher.get(drive_source.DOWNLOAD.format(f["id"])) if fetcher else f["id"]
            got, problem = read_report(path, f)
        except Exception as e:  # noqa: BLE001 - one bad file must not stop the rest
            got, problem = [], f"{type(e).__name__}: {e}"[:200]
        finally:
            if fetcher and path and os.path.exists(path):
                os.remove(path)
        if problem:
            problems.append((f["path"], problem))
        for n in got:
            k = (n["paper_key"], n["question"])
            if k in notes and papers[n["paper_key"]] != f["path"]:
                continue                                   # the same report twice: the first one counts
            papers.setdefault(n["paper_key"], f["path"])
            notes[k] = {**n, "source": f["name"]}
    out(f"{len(files)} reports, {len(papers)} papers, {len(notes)} notes, {sum(len(n['note']) for n in notes.values()) // max(1, len(notes))} characters each")
    for p, why in problems:
        out(f"  not used: {p}: {why}")
    return {"notes": list(notes.values()), "problems": problems}


def upload(sb, notes: list) -> int:
    """Writes the notes; the ones that are there are replaced. Needs migration 20261226000052_examiner_notes.sql."""
    from sbclient import SupabaseError
    try:
        sb.select("examiner_notes", {"select": "paper_key", "limit": "1"})
    except SupabaseError as e:
        if e.status in (400, 404):
            raise SystemExit("REFUSING TO RUN: the table examiner_notes does not exist yet (migration 20261226000052_examiner_notes.sql).") from None
        raise
    rows = [{k: n[k] for k in ("paper_key", "question", "note", "source")} for n in notes]
    for i in range(0, len(rows), 500):
        sb.upsert("examiner_notes", rows[i:i + 500], "paper_key,question")
    return len(rows)


def main(argv=None) -> int:
    from ingest import DEFAULTS
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["extract", "upload"])
    ap.add_argument("source")
    ap.add_argument("--out", default=None)
    ap.add_argument("--pdf-dir", default=DEFAULTS["pdf_dir"])
    ap.add_argument("--env", default=DEFAULTS["env"])
    ap.add_argument("--secrets", default=DEFAULTS["secrets"])
    a = ap.parse_args(argv)
    if a.cmd == "extract":
        r = extract(a.source, a.pdf_dir)
        if a.out:
            with open(a.out, "w", encoding="utf-8") as f:
                json.dump(r, f, indent=1, ensure_ascii=False)
            print("written to", a.out)
        return 0
    with open(a.source, encoding="utf-8") as f:
        notes = json.load(f)["notes"]
    from sbclient import Supabase
    print(upload(Supabase(a.env, a.secrets), notes), "notes saved")
    return 0


if __name__ == "__main__":
    sys.exit(main())
