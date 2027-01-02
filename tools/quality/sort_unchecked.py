"""Sorts unchecked questions (status needs_review) into clean / look / broken, with short reason codes.

Reads only files: the saved results of queries.sql and the picture text written by crop_text.py. It never
talks to the database. "clean" means the picture, the marks and the mark scheme each agree with what the
board itself printed; anything that cannot be confirmed is "look", never guessed.

    python3 -I tools/quality/sort_unchecked.py <data dir> <dump files...>   # writes <data dir>/sorting.json
"""
from __future__ import annotations

import collections
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from dump import load_rows  # noqa: E402

# codes that mean the question is certainly wrong as it stands
BROKEN = {"no_marks", "no_picture", "other_question_inside", "marks_differ_from_paper", "extra_marks_in_picture"}

# Papers known to be split badly (checked by hand, Dec 2026): none of their questions may be "clean".
# (syllabus, years, series, paper number + variant) for whole papers ...
BAD_PAPERS = [
    ("0417", {2024}, {"Oct/Nov"}, "12"), ("0417", {2025}, {"May/Jun", "Oct/Nov"}, "12"),
    ("0450", {2024}, {"Oct/Nov"}, "12"), ("0450", {2025}, {"May/Jun", "Oct/Nov"}, "12"),
    ("5054", {2025}, {"May/Jun"}, "32"), ("2281", {2023}, {"Oct/Nov"}, "12"), ("5014", {2025}, {"Oct/Nov"}, "12"),
    ("8291", {2025}, {"Oct/Nov"}, "22"), ("9708", {2025}, {"Oct/Nov"}, "22"),
]
# ... and (syllabus, paper number) -> question numbers, in every session
BAD_QUESTIONS = {("3204", "2"): {"15"}, ("4BA0", "1"): {"1", "3", "4"}}


def badly_split(r: dict) -> bool:
    paper = f"{r['pn']}{r['var'] or ''}"
    return r["n"] in BAD_QUESTIONS.get((r["code"], r["pn"]), ()) or any(
        r["code"] == c and r["yr"] in y and r["ser"] in s and paper == p for c, y, s, p in BAD_PAPERS)


EDX_TOTAL = re.compile(r"total\s+for\s+question\s+(\d{1,2})\s*(?:=|is|:)?\s*(\d{1,3})\s*marks?", re.I)
CAM_TOTAL = re.compile(r"\[\s*total\s*(?:marks?)?\s*:?\s*(\d{1,3})\s*(?:marks?)?\s*\]", re.I)
CAM_MARK = re.compile(r"\[\s*(\d{1,2})\s*(?:marks?)?\s*\]")
EDX_MARK = re.compile(r"(?m)^\s*\((\d{1,2})\)\s*$")
FURNITURE = re.compile(
    r"©\s*(UCLES|Pearson|UC ?LES)|\[\s*Turn over|\bTurn over\b|BLANK PAGE|DO NOT WRITE|"
    r"\*\s*\d{10,}\s*\*|\*P\d{5}|Permission to reproduce|Every reasonable effort", re.I)
# printed after the last question, or between sections: not part of the question above it
DATA_SHEET = re.compile(r"Important values,? constants|The Periodic Table of Elements|Qualitative analysis\s+notes|"
                        r"\bList of formulae\b|\bData and formulae\b|^\s*FORMULAE SHEET", re.I | re.M)
SECTION = re.compile(r"END OF (?:QUESTIONS|PAPER)|(?m:^\s*SECTION\s+[A-E]\b)", re.I)
GRID_AWAY = re.compile(r"\b(grid|graph paper|axes)\b[^.\n]{0,30}\bon\s+page\s+\d+", re.I)
BARCODE = re.compile(r"(?m)^[\t ,;:.]*(?:[\x01-\x08][\t ,;:.]*){5,}$")  # barcode fonts read as control characters
SCRAMBLED = re.compile(r"[\x01-\x08\x0b\x0c\x0e-\x1f\x80-\x9f]")


def scrambled_line(text: str) -> bool:
    """A line in a font whose letters can't be read, under readable ones: almost always the foot of the page."""
    return any(len(ln) >= 10 and len(SCRAMBLED.findall(ln)) >= max(4, 0.15 * len(ln)) for ln in text.splitlines())


def scrap(seg_text: str, seg: list) -> bool:
    """A low piece on a further page without a word or a mark in it: the top of the next question's formula, or a stray rule."""
    height = seg[1][3] - seg[1][1]
    return height < 45 and not re.search(r"[^\W\d_]{3,}|\[\s*\d+\s*\]|\(\s*\d+\s*\)|\.{5,}", seg_text)


BOOKLET = re.compile(
    r"\binsert\b|\bsource booklet\b|\bresource booklet\b|\bin the (?:source |resource )?booklet\b|"
    r"\bextracts? booklet\b|\bdata booklet\b(?!.*\bcalculator\b)|\bpre-release\b|\bRead the (?:passage|extract|text)\b", re.I)
EXTRACT_REF = re.compile(r"\b(Extract|Source|Text|Passage|Figure|Item|Appendix)\s+([A-H]|\d{1,2}(?:\.\d)?)\b")
FIG_REF = re.compile(r"\b(Fig\.|Figure|Table|Diagram)\s*(\d{1,2}\.\d{1,2})")
EITHER = re.compile(r"(?m)^\s*(EITHER|OR)\b")


def readable(text: str) -> bool:
    """False when the PDF's words are garbage (scrambled fonts): nothing can be confirmed from them."""
    if not text.strip():
        return False
    plain = sum(c.isascii() and c.isalpha() for c in text)
    odd = sum(0xFF00 <= ord(c) <= 0xFFEF or c == "�" for c in text)
    words = re.findall(r"\b(the|of|and|to|is|a|in|which|what|your|for)\b", text, re.I)
    return odd < 0.03 * len(text) and (plain > 15 and (bool(words) or len(text) < 250))


def scheme_codes(r: dict, mcq: bool) -> set:
    ms, m = r["ms"] or [], r["m"]
    if mcq:
        return set() if r["ans"] and all(re.fullmatch(r"[A-D]", a or "") for a in r["ans"]) else {"mc_no_answer"}
    # the board's own scheme rows, already cut as a picture: ms_crops.py only attaches them when the total,
    # the part labels and the marks of each part agree with the question
    if r["msc"]:
        return set()
    if not ms:
        return {"no_mark_scheme"}
    good = [x for x in ms if x[1] == "approved" and x[0] == m]
    if not good:
        return {"scheme_marks_differ"}  # students would not see it: only approved schemes are printed
    codes = set()
    text = "\n".join(x[2] or "" for x in good)
    cut = text.rstrip().endswith("…") or any(x[3] > 1500 for x in good)
    body = re.sub(r"(?m)^\s*\d{1,2}(\([a-z]{1,4}\))*\s*|\[\d+\]|\(see mark scheme\)|Total.*$|…", "", text).strip()
    if len(body) < 1:
        codes.add("scheme_empty")
    elif cut:
        codes.add("scheme_cut_short")  # the importer's text scheme stops with "…"
    labels = [lab for x in good for lab in (x[4] or [])]
    if labels:
        if any(lab.split("(")[0] != r["n"] for lab in labels):
            codes.add("scheme_has_other_question")
        top = lambda s: (re.findall(r"\(([a-z]+)\)", s) or [""])[0]  # noqa: E731
        ours = {top(p[0]) for p in r["parts"] if p[1]} - {""}
        theirs = {top(lab) for lab in labels} - {""}
        if ours and theirs and (theirs - ours or (not cut and ours - theirs)):
            codes.add("scheme_parts_differ")
    return codes


def picture_codes(r: dict, segs: list | None, mcq: bool, ctx: dict) -> set:
    """What the words inside the picture say about it."""
    m, n = r["m"], int(r["n"]) if r["n"].isdigit() else None
    codes: set = set()
    if segs is None:
        return {"picture_not_checked"}
    text = "\n".join(segs)
    if "\x00rotated" in text or not readable(text):
        return {"text_unreadable"}
    cambridge = r["board"].startswith("Cambridge")
    if DATA_SHEET.search(text) and len(segs) > 1 and DATA_SHEET.search("\n".join(segs[1:])):
        codes.add("data_sheet_in_picture")
    if SECTION.search(text):
        codes.add("section_text_in_picture")
    if GRID_AWAY.search(text):
        codes.add("grid_on_another_page")
    if FURNITURE.search(text) or BARCODE.search(text) or any(
            re.fullmatch(r"[\s.]*\d{1,2}[\s.]*", t) for t in segs[1:]) or scrambled_line(text):
        codes.add("page_edge_in_picture")
    own = [s for s in r["crop"][1] if not s[2]]
    if any(t.strip() and scrap(t, s) for t, s in list(zip(segs, own))[1:]):
        codes.add("scrap_of_another_question")
    if cambridge:
        totals = [int(x) for x in CAM_TOTAL.findall(text)]
        marks = [int(x) for x in CAM_MARK.findall(CAM_TOTAL.sub(" ", text))]
        if totals and (len(totals) > 1 or totals[0] != m):
            codes.add("marks_differ_from_paper")
        if mcq:
            letters = set(re.findall(r"(?<![A-Za-z])([A-D])(?![A-Za-z'’])", text))
            if len(letters) < 4:
                codes.add("mc_options_not_seen")
            if marks:
                codes.add("extra_marks_in_picture")
        else:
            total = sum(marks)
            either = len(EITHER.findall(text)) >= 1
            if total != m and not (totals == [m] and total == 0):
                if either and total > m:
                    codes.add("either_or_choice")
                elif total > m:
                    codes.add("extra_marks_in_picture")
                else:
                    codes.add("marks_not_all_seen")
            elif not totals:
                # words after the last mark: the start of something else, or a cut table
                tail = text[list(CAM_MARK.finditer(text))[-1].end():] if marks else ""
                tail = FURNITURE.sub(" ", tail)
                if len(re.findall(r"[^\W\d_]{3,}", tail)) >= 2:
                    codes.add("text_after_last_mark")
    else:
        totals = [(int(a), int(b)) for a, b in EDX_TOTAL.findall(text)]
        if any(a != n for a, _ in totals):
            codes.add("other_question_inside")
        own = [b for a, b in totals if a == n]
        if own and own[-1] != m:
            codes.add("marks_differ_from_paper")
        if not own:
            part_sum = sum(int(x) for x in EDX_MARK.findall(text))
            if ctx["total_lines"]:
                codes.add("end_not_seen")
            elif part_sum != m and not (mcq and part_sum == 0):
                codes.add("marks_not_all_seen")
        elif len(totals) == 1:
            tail = text[list(EDX_TOTAL.finditer(text))[-1].end():]
            tail = re.sub(r"(?i)use this space.*|total for (section|paper).*|.*will gain no credit.*", " ", tail)
            if len(re.findall(r"\b[A-Za-z]{3,}\b", tail)) >= 8:
                codes.add("text_after_end")
    first = text.lstrip()
    if re.match(r"\((?:[b-h]|ii|iii|iv)\)", first):
        codes.add("start_not_seen")
    elif first[:1].islower() and not re.match(r"(a|i|x|y|n)\b", first):
        codes.add("starts_mid_sentence")
    has_insert = any(s[2] for s in r["crop"][1])
    if not has_insert:
        if BOOKLET.search(text):
            codes.add("needs_booklet")
        # "Extract B" / "Fig. 3.1" pointed at, but no heading or caption for it inside the picture
        for pat in (FIG_REF, EXTRACT_REF):
            for kind, num in set(pat.findall(text)):
                word = "(?:Fig\\.|Figure)" if kind in ("Fig.", "Figure") else kind
                if not re.search(rf"(?mi)^\s*{word}\s*{re.escape(num)}(?![\d.]\d)\s*(?:$|[:\-–(A-Z])", text):
                    codes.add("figure_or_extract_not_seen")
    return codes


def classify(r: dict, segs: list | None, ctx: dict) -> set:
    codes: set = set()
    m = r["m"]
    mcq = r["type"] == "multiple_choice"
    if m <= 0:
        codes.add("no_marks")
    if not r["crop"]:
        return codes | {"no_picture"}
    codes |= picture_codes(r, segs, mcq, ctx)
    codes |= scheme_codes(r, mcq)
    if mcq and m != 1:
        codes.add("mc_marks_not_1")
    if sum(p[1] or 0 for p in r["parts"]) != m:
        codes.add("parts_do_not_add_up")
    if r["ptot"] and m > r["ptot"]:
        codes.add("more_marks_than_paper")
    notes = " ".join(x[1] for x in r["rv"] or [])
    if "has no marks" in notes or "marks before the first part" in notes:
        codes.add("parts_uncertain")
    if "top edge unsure" in notes:
        codes.add("top_edge_unsure")
    if "insert booklet could not be read" in notes:
        codes.add("needs_booklet")
    if r["so"] + 1 not in r["nums"] and r["so"] < max(r["nums"]):
        codes.add("next_question_missing")
    height = sum(s[1][3] - s[1][1] for s in r["crop"][1] if not s[2])
    if height < 22 or (segs is not None and len("".join(segs).strip()) < 40):
        codes.add("very_short")
    if len(r["crop"][1]) > 12:
        codes.add("very_long")
    if r["duph"]:
        codes.add("duplicate_of_accepted")
    if r["rep"]:
        codes.add("reported")
    if badly_split(r):
        codes.add("paper_badly_split")
    return codes


def context(rows: list, texts: dict) -> dict:
    """Per source paper: does it print a "Total for Question" line at all?"""
    out: dict = collections.defaultdict(lambda: {"total_lines": False})
    for r in rows:
        if EDX_TOTAL.search("\n".join(texts.get(r["id"]) or [])):
            out[r["src"]]["total_lines"] = True
    return out


def verdict(codes: set) -> str:
    return "broken" if codes & BROKEN else "look" if codes else "clean"


def main() -> None:
    data_dir, dumps = sys.argv[1], sys.argv[2:]
    rows = load_rows(dumps)
    texts: dict = {}
    by_ocr: set = set()
    barcoded: set = set()
    with open(os.path.join(data_dir, "text.jsonl")) as f:
        for line in f:
            texts.update(json.loads(line)["q"])
    # scrambled fonts: take the OCR of the picture instead, where ocr_crops.py has read it
    ocr_path = os.path.join(data_dir, "ocr.jsonl")
    if os.path.exists(ocr_path):
        with open(ocr_path) as f:
            for line in f:
                rec = json.loads(line)
                if not readable("\n".join(texts.get(rec["id"]) or [])):
                    if BARCODE.search("\n".join(texts.get(rec["id"]) or [])):
                        barcoded.add(rec["id"])
                    texts[rec["id"]] = rec["text"]
                    by_ocr.add(rec["id"])
    # barcodes.py looked at the pictures: True = a page barcode inside, None = it could not be opened
    seen_path = os.path.join(data_dir, "barcodes.json")
    looked: dict = {}
    if os.path.exists(seen_path):
        with open(seen_path) as f:
            looked = json.load(f)
    # confirm_numbers.py: the question number printed beside the picture. redraw.py plan: pictures where something is missing
    printed, missing = None, set()
    if os.path.exists(os.path.join(data_dir, "numbers.json")):
        with open(os.path.join(data_dir, "numbers.json")) as f:
            printed = json.load(f)
    if os.path.exists(os.path.join(data_dir, "missing_ink.json")):
        with open(os.path.join(data_dir, "missing_ink.json")) as f:
            missing = set(json.load(f))
    ctx = context(rows, texts)
    result: dict = {"clean": [], "look": {}, "broken": {}}
    board = collections.Counter()
    reasons = {"look": collections.Counter(), "broken": collections.Counter()}
    for r in sorted(rows, key=lambda r: r["id"]):
        codes = classify(r, texts.get(r["id"]), ctx[r["src"]])
        if r["id"] in barcoded:  # seen in the PDF's own words, which the OCR replaced
            codes.add("page_edge_in_picture")
        # OCR drops and misreads digits: it may confirm a question, never condemn one
        if r["id"] in by_ocr:
            doubt = {"marks_not_all_seen", "marks_differ_from_paper", "extra_marks_in_picture", "other_question_inside"}
            if codes & doubt:
                codes = codes - doubt | {"marks_not_confirmed"}
        if looked.get(r["id"]):
            codes.add("page_edge_in_picture")
        elif r["id"] in looked and looked[r["id"]] is None:
            codes.add("picture_not_checked")
        if printed is not None and printed.get(r["id"]) != r["n"]:
            codes.add("number_not_confirmed")
        if r["id"] in missing:
            codes.add("ink_missing")
        v = verdict(codes)
        board[(r["board"], v)] += 1
        if v == "clean":
            result["clean"].append(r["id"])
        else:
            result[v][r["id"]] = sorted(codes)
            reasons[v].update(codes)
    with open(os.path.join(data_dir, "sorting.json"), "w") as f:
        json.dump(result, f, separators=(",", ":"))
    print({k: len(v) for k, v in result.items()})
    for k, v in sorted(board.items()):
        print(" ", *k, v)
    for k, c in reasons.items():
        print(k, c.most_common())


if __name__ == "__main__":
    main()
