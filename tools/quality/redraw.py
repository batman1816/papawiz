"""Mends question pictures: puts back what the importer lost (turned text), cuts off barcodes and footers, drops empty scraps.
What is printed once for several questions goes to each of them: "questions 9 and 10 refer to the graph", the key of the old
chemistry questions 31 to 40, the source page of a law question. What belongs to the next section goes: headings, data sheets.
Works from the lists of lost_ink.py, page_edges.py and shared_stems.py.

    PY -I tools/quality/redraw.py plan  <work> <pdf folder>..   # what has to be done to which picture -> <work>/plan.json
    PY -I tools/quality/redraw.py draw  <work> <pdf folder>..   # new pictures in <work>/new, each compared with its page again
    PY -I tools/quality/redraw.py apply <work> [approved]       # uploads them and points the questions to them; <work>/applied.jsonl is the way back
    PY -I tools/quality/redraw.py undo  <work>                  # points the questions to the old pictures again (they are never deleted here)"""
from __future__ import annotations

import collections
import hashlib
import io
import json
import os
import re
import sys
import uuid
from concurrent.futures import ProcessPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "drive"), os.path.join(HERE, "..", "ingest")]

import img2pdf  # noqa: E402
import numpy as np  # noqa: E402
import pypdfium2 as pdfium  # noqa: E402
from PIL import Image  # noqa: E402

import crop  # noqa: E402
import lost_ink  # noqa: E402
from page_edges import FOOT  # noqa: E402
import segment  # noqa: E402

MEANT = re.compile(r"^\W*(?:question\s+\d{1,2}(?:\s+continued)?|continued.*|\d{1,3}|(?:this is )?the end of.*|.*(?:©|turn over|ucles|pearson|do not write|blank page).*)\W*$", re.I)


def meant(text: str) -> bool:
    """Text the importer takes out on purpose."""
    t = " ".join(text.split())
    return bool(t) and (bool(MEANT.match(t)) or any(p.search(t) for p in segment.NOISE_LINE) or bool(segment.CONTINUED_LINE.match(t)))


def why_lost(tp, page_top: float, x0: float, top: float, x1: float, bottom: float) -> str:
    """'meant', 'text' or 'line' for a box in page points from the top left."""
    here = tp.get_text_bounded(left=x0 - 1, right=x1 + 1, top=page_top - top + 1, bottom=page_top - bottom - 1).strip()
    row = tp.get_text_bounded(left=0, right=2000, top=page_top - top + 1, bottom=page_top - bottom - 1).strip()
    if meant(here) or (here and meant(row)):
        return "meant"
    return "text" if re.search(r"\w", here) else "line"


WORDS = re.compile(r"[^\W\d_]{3,}|\[\s*\d+\s*\]|\(\s*\d+\s*\)|\.{5,}")


def words_in(doc, pno: int, box: list) -> str:
    page = doc[pno - 1]
    top_edge, tp = page.get_mediabox()[3], page.get_textpage()
    text = tp.get_text_bounded(left=box[0], right=box[2], top=top_edge - box[1], bottom=top_edge - box[3])
    tp.close()
    return text


REFERS = re.compile(r"questions?\s+(\d{1,2})\s*(?:and|to|[-–&])\s*(\d{1,2})\s+(?:refer|relate|are about|are based)", re.I)
THREE = re.compile(r"for each of the questions in this section, one or more of the three", re.I)
KEY_AGAIN = re.compile(r"should be selected on the basis of", re.I)
SOURCE = re.compile(r"^source material for (?:section [a-z] )?question (\d)", re.I)
MARK = re.compile(r"\[\s*(?:total\s*(?:marks?)?\s*:?\s*)?\d{1,3}\s*(?:marks?)?\s*\]", re.I)
DATA = re.compile(r"^\W*(?:important values,? constants|notes for use in qualitative analysis|qualitative analysis\s+notes|the periodic table of(?: the)? elements|blank page$|permission to reproduce items)", re.I)
TAIL = re.compile(DATA.pattern + r"|^(?:(?:organisational|consumer|health|clinical) psychology$|psychology and (?:abnormality|consumer behaviour|health|organisations)$|"
                  r"the boundaries and names shown|questions? \d+(?: and \d+)? (?:is|are|starts?|begins?|appears?)\b.*\bpage|\[?turn to page \d|from paragraphs? \d+$|"
                  r"(?:narrative|descriptive|argumentative|discursive) writing$|choose two of questions|idioms, proverbs|sentence transformation|section [a-e]\b.{0,60}$|(?:either|or)$)", re.I)
PEARSON = re.compile(r"\(?\s*total\s+for\s+question\s+(\d{1,2})\s*(?:=|is|:)?\s*\d{1,3}\s*marks?", re.I)
ON_PAGE = re.compile(r"appears? on page \d+\W*$", re.I)


LINES: dict = {}


def lines_on(doc, pno: int) -> list:
    """[(x0, y0, x1, y1, words)] of a page, from the top, in points from its top left corner."""
    if (id(doc), pno) in LINES:
        return LINES[id(doc), pno]
    page = doc[pno - 1]
    h, tp, out = page.get_mediabox()[3], page.get_textpage(), []
    for k in range(tp.count_rects()):
        a, b, c, d = tp.get_rect(k)
        t = " ".join(tp.get_text_bounded(a, b, c, d).split())
        if t:
            out.append((a, h - d, c, h - b, t))
    tp.close()
    LINES[id(doc), pno] = sorted(out, key=lambda r: (round(r[1] / 3), r[0]))
    return LINES[id(doc), pno]


def inside(doc, pno: int, box: list) -> str:
    """The lines that are whole inside the box (the top of a tall fraction of the next question is not)."""
    return "\n".join(q[4] for q in lines_on(doc, pno) if q[1] >= box[1] - 2.5 and q[3] <= box[3] + 2.5 and q[2] > box[0] and q[0] < box[2])


def shared_blocks(doc, rows: list, said: list) -> list:
    """[{first, last, page, box, where}]: what is printed once for the questions first to last."""
    out = []
    number = {int(r[6]): r for r in rows if str(r[6]).isdigit()}

    def add(a: int, b: int, pno: int, top: float, bottom: float, where: str, x1: float) -> None:
        # tall thin "lines" are turned text in the margin
        inside = [q for q in lines_on(doc, pno) if q[0] > 40 and q[1] >= top - 1 and q[3] <= bottom + 2 and q[3] - q[1] < 40]
        if inside and bottom - top > 12:
            out.append({"first": a, "last": b, "page": pno, "where": where, "box": [round(min(q[0] for q in inside) - 4, 2), round(top, 2), x1, round(bottom, 2)]})

    for a, b, pno, words in said:
        first = number.get(a)
        if REFERS.search(words) and first and first[2][0][0] == pno:
            at = next((q for q in lines_on(doc, pno) if (m := REFERS.search(q[4])) and int(m[1]) == a), None)
            if at and at[1] < first[2][0][1][1]:
                add(a, b, pno, at[1] - 3, first[2][0][1][1], "before", first[2][0][1][2])
    if re.search(r"/9701_[msw]\d\d_qp_1", rows[0][4]):
        for pno in sorted({r[2][0][0] for r in rows}):
            at = next((q for q in lines_on(doc, pno) if THREE.search(q[4])), None)
            below = [n for n, r in number.items() if at and r[2][0][0] == pno and r[2][0][1][1] > at[1]]
            if below:
                first = number[min(below)]
                add(min(below), max(number), pno, at[1] - 3, first[2][0][1][1], "before", first[2][0][1][2])
    if re.search(r"/9084_[msw]\d\d_qp_2", rows[0][4]):
        starts = {r[2][0][0] for r in rows}
        for first in range(1, len(doc) + 1):
            at = next((q for q in lines_on(doc, first) if SOURCE.search(q[4])), None)
            pno, top = first, at[1] if at else 0
            while at:
                here = [q for q in lines_on(doc, pno) if q[1] >= top - 1 and q[3] < 800 and not FOOT.search(q[4])]
                while here and ON_PAGE.search(here[-1][4]):
                    here.pop()
                n = int(SOURCE.search(at[4])[1])
                add(n, n, pno, top - 3, max(q[3] for q in here) + 4, "after", 552)
                pno += 1
                body = [q for q in lines_on(doc, pno) if q[1] > 50] if pno <= len(doc) and pno not in starts else []
                if not body or re.match(r"blank page|question \d+ (?:appears|is|starts)|source material|permission", body[0][4], re.I):
                    break
                top = body[0][1]
    return out


CASE = re.compile(r"/(0455|2281)_[msw]\d\d_qp_2|/(9609)_[msw]\d\d_qp_4")
PEARSON_LEADS = re.compile(r"/(?:Business|Commerce|Economics|Information%20and%20Communication%20Technology)/")
ORDERS = re.compile(r"^(?:section [a-e]\b.{0,40}$|answer$|all$|both$|one$|parts?\b.{0,80}$|questions?\.?$|answers? (?:a )?(?:all|both|this|the|question)\b|read the (?:source material|following extract)|write your answers?|some questions must|"
                    r"if you change|mind about an|with a cross|.{0,40}put a line through|and then mark|refer to the source|(?:do )?not write in this|you are advised|\W*$)", re.I)


def lead_in(doc, rows: list, r: list) -> list:
    """[[page, box]]: the source, case study or extract that is printed above (or on the pages before) the question's number."""
    first, box, src = r[2][0]
    case = CASE.search(r[4])
    n = int(r[6]) if str(r[6]).isdigit() else 0
    out = []

    def block(pno: int, lines: list, x0: float, x1: float, bottom: float | None = None) -> None:
        if len(re.findall(r"[^\W\d_]{3,}", " ".join(q[4] for q in lines))) >= 4:
            out.append([pno, [round(x0, 2), round(min(q[1] for q in lines) - 4, 2), x1, round(bottom or max(q[3] for q in lines) + 4, 2)]])

    if src or not n:
        return out
    if case:
        if case[1] and n != 1:
            return out
        one = next((x for x in rows if str(x[6]) == "1"), None)
        if not one:
            return out
        last, top = one[2][0][0], one[2][0][1][1]
        for pno in range(2, last + 1):
            here = [q for q in lines_on(doc, pno) if q[1] > 55 and q[3] < 798 and q[0] < 552 and not FOOT.search(q[4]) and (pno < last or q[3] <= top + 3)]
            orders = [k for k, q in enumerate(here) if ORDERS.search(q[4])]
            while orders and orders[0] == 0:                   # "Section A", "Read the source material ..." at the start
                here, orders = here[1:], [k - 1 for k in orders[1:]]
            if pno == last and orders:                         # "Answer all parts of Question 1." at the end
                here = [q for q in here if q[3] <= here[orders[-1]][1] + 2 and not ORDERS.search(q[4])]
            if here:
                block(pno, here, 45.6, 552)
        return out
    if PEARSON_LEADS.search(r[4]) or "/Mathematics/" in r[4]:
        here = [q for q in lines_on(doc, first) if q[1] > 60 and q[3] <= box[1] + 3 and q[0] > box[0] - 25 and q[0] < box[2] and q[3] - q[1] < 40]
        ends = [k for k, q in enumerate(here) if PEARSON.search(q[4]) or ORDERS.search(q[4]) or re.search(r"^total for section", q[4], re.I)]
        here = here[ends[-1] + 1:] if ends else here
        if "/Mathematics/" in r[4] and not (here and re.match(r"\[\s*in this question", here[0][4], re.I)):
            return out
        if here:
            block(first, here, min(box[0], *(q[0] - 4 for q in here)), box[2], box[1])
    return out


def one_plan(job: tuple) -> list:
    path, rows, lost, edges, shared, tails = job
    LINES.clear()
    doc, out = pdfium.PdfDocument(path), []
    blocks = shared_blocks(doc, rows, shared.get(rows[0][4], []))
    for r in rows:
        add, cut, drop, n = [], {}, [], int(r[6]) if str(r[6]).isdigit() else 0
        for b in lost.get(r[0], []):
            pno, x0, y0, x1, y1, px, ax, ay = b
            page = doc[pno - 1]
            tp = page.get_textpage()
            kind = why_lost(tp, page.get_mediabox()[3], ax, ay, ax + x1 - x0, ay + y1 - y0)
            tp.close()
            if kind != "meant":
                add.append([*b, kind])

        def trim(i: int, lo: float = 0, hi: float = 9999) -> None:
            a, b = cut.get(i, [0, r[2][i][1][3] - r[2][i][1][1]])
            cut[i] = [round(max(a, lo), 1), round(min(b, hi), 1)]

        for i, x0, y0, x1, y1, what in edges.get(r[0], []):
            if what == "barcode" and r[2][i][1][1] + y0 < 60:
                trim(i, lo=y1 + 4)
            elif r[2][i][1][1] + y0 > 780:         # a page number beside the barcode goes with it
                pno, own, _ = r[2][i]
                rest = [q for q in lines_on(doc, pno) if q[3] > own[1] + y0 and q[1] < own[3] and own[0] < q[2] and q[0] < own[2] and re.search(r"[^\W\d_]{3,}", q[4]) and not FOOT.search(q[4])]
                if not rest:
                    trim(i, hi=y0 - 2)
        before = [b for b in blocks if b["where"] == "before" and b["first"] <= n <= b["last"]]
        after = [b for b in blocks if b["where"] == "after" and b["first"] == n]
        lead = [] if before else lead_in(doc, rows, r)
        for i, (pno, own, src) in enumerate(r[2]):
            for b in blocks:                      # the same words in the picture of the question above, or cut short in its own
                if not src and b["page"] == pno and own[3] > b["box"][1] + 2 and own[1] < b["box"][3] - 2:
                    if own[1] >= b["box"][1] - 6:
                        drop.append(i)
                    else:
                        trim(i, hi=b["box"][1] - own[1])
            if i and not src and before and KEY_AGAIN.search(words_in(doc, pno, own)):
                drop.append(i)
        if r[0] in tails:
            end = tail_of(doc, r[2], n if '/CAIE/' not in r[4] else None)
            if end:
                trim(end[0], hi=end[1])
                drop += [i for i in range(end[0] + 1, len(r[2])) if not r[2][i][2]]
        for i, (pno, box, src) in enumerate(r[2]):
            lo, hi = cut.get(i, [0, box[3] - box[1]])
            if not src and i > 0 and hi - lo < 45 and not (hi > lo and WORDS.search(inside(doc, pno, [box[0], box[1] + lo, box[2], box[1] + hi]))):
                drop.append(i)
        for i in set(drop):
            cut.pop(i, None)
        if add or cut or drop or before or after or lead:
            out.append({"id": r[0], "asset": r[7], "status": r[5], "add": add, "cut": cut, "drop": sorted(set(drop)),
                        "before": [[b["page"], b["box"]] for b in before] + lead, "after": [[b["page"], b["box"]] for b in after]})
    doc.close()
    return out


def tail_of(doc, pieces: list, pearson: int | None) -> tuple | None:
    """(piece, height in it) where the question ends and something for the next one begins. pearson: the number of a Pearson question."""
    flat = [(i, q) for i, (pno, box, src) in enumerate(pieces) if not src for q in lines_on(doc, pno)
            if q[1] >= box[1] - 2 and q[3] <= box[3] + 3 and q[2] > box[0] and q[0] < box[2]]
    if pearson is not None:
        end = next(((i, q[3]) for i, q in flat if (m := PEARSON.search(q[4])) and int(m[1]) == pearson), None)
        below = [q for i, q in flat if end and (i > end[0] or i == end[0] and q[1] > end[1] - 2)]
        return (end[0], round(end[1] - pieces[end[0]][1][1] + 3, 1)) if below else None
    marks = [k for k, (_, q) in enumerate(flat) if MARK.search(q[4])]
    for k, (i, q) in enumerate(flat):
        if (marks and k > marks[-1] and TAIL.search(q[4])) or (not marks and k > 2 and (DATA.search(q[4]) or re.search(r"^questions? \d+.* page\.?$", q[4], re.I))):
            return i, round(q[1] - pieces[i][1][1] - 3, 1)
    return None


def cmd_tails(work: str, *texts: str) -> None:
    """Which questions have words after their last mark that look like the start of something else. texts: text.jsonl files."""
    ids = set()
    with open(f"{work}/rows.json") as f:
        pearson = {r[0]: str(r[6]) for r in json.load(f) if "/CAIE/" not in r[4]}
    for path in texts:
        with open(path) as f:
            for line in f:
                for qid, segs in json.loads(line)["q"].items():
                    text = "\n".join(segs)
                    if qid in pearson:
                        end = next((m for m in PEARSON.finditer(text) if m[1] == pearson[qid]), None)
                        if end and re.search(r"[^\W\d_]{3,}|\.{5,}", text[end.end():]):
                            ids.add(qid)
                        continue
                    marks = list(MARK.finditer(text))
                    if any((TAIL if marks else DATA).search(" ".join(ln.split())) or re.search(r"^\s*questions? \d+.* page", ln, re.I) for ln in text[marks[-1].end() if marks else 0:].splitlines()):
                        ids.add(qid)
    with open(f"{work}/tails.json", "w") as f:
        json.dump(sorted(ids), f)
    print(len(ids), "questions")


def jobs_for(work: str, folders: tuple, want, *more) -> list:
    with open(f"{work}/rows.json") as f:
        rows = [r for r in json.load(f) if want is None or r[0] in want]
    by = collections.defaultdict(list)
    for r in rows:
        by[r[4]].append(r)
    return [(p, rs, *more) for u, rs in by.items() if (p := lost_ink.find(u, list(folders)))]


def cmd_plan(work: str, *folders: str) -> None:
    with open(f"{work}/lost.jsonl") as f:
        lost = {r["id"]: r["lost"] for r in map(json.loads, f) if sum(b[5] for b in r["lost"]) >= 20}
    with open(f"{work}/edges.jsonl") as f:
        edges = {r["id"]: r["boxes"] for r in map(json.loads, f) if r["boxes"]}
    with open(f"{work}/shared.json") as f:
        shared = {u: v for u, v in json.load(f).items() if any(REFERS.search(x[3]) for x in v)}
    with open(f"{work}/tails.json") as f:
        tails = set(json.load(f))
    with open(f"{work}/rows.json") as f:
        low = {r[0] for r in json.load(f) if any(i and not s[2] and s[1][3] - s[1][1] < 45 for i, s in enumerate(r[2])) or r[4] in shared or re.search(r"/9701_[msw]\d\d_qp_1|/9084_[msw]\d\d_qp_2", r[4]) or CASE.search(r[4]) or PEARSON_LEADS.search(r[4]) or "/Mathematics/" in r[4]} | tails
    with ProcessPoolExecutor(2) as pool:
        out = [x for part in pool.map(one_plan, jobs_for(work, folders, set(lost) | set(edges) | low, lost, edges, shared, tails), chunksize=4) for x in part]
    with open(f"{work}/plan.json", "w") as f:
        json.dump(out, f)
    print(len(out), "pictures to mend", {k: dict(collections.Counter(r["status"] for r in out if r[k])) for k in ("add", "cut", "drop", "before", "after")})


def put_back(arr: np.ndarray, dpi: int, rend, doc_page, pno: int, box: list, number_x, first: bool) -> np.ndarray:
    """The old picture plus everything of the page that it lacks, except what was taken out on purpose and the question number."""
    s, (m, c) = dpi / 72, (doc_page.get_mediabox(), doc_page.get_cropbox())
    full = rend.page(pno - 1, dpi, True)
    r0, c0 = int(round((box[1] - (m[3] - c[3])) * s)), int(round((box[0] - (c[0] - m[0])) * s))
    want = full[max(0, r0):r0 + arr.shape[0], max(0, c0):c0 + arr.shape[1]]
    want = np.pad(want, [(0, arr.shape[0] - want.shape[0]), (0, arr.shape[1] - want.shape[1])], constant_values=255)
    fresh = np.array(crop.binarize(want).convert("L")) if dpi == crop.G4_DPI else want
    new = (fresh < 128) & ~crop._box_any(arr < 200, 3)
    if first and number_x is not None:
        a = int((number_x - 3 - box[0]) * s)
        new[:int(26 * s), max(0, a):max(0, a + int(22 * s))] = False
    tp, take = doc_page.get_textpage(), np.zeros(arr.shape, bool)
    for x0, y0, x1, y1, px in lost_ink.boxes(new):
        at = [box[0] + x0 / s, box[1] + y0 / s, box[0] + x1 / s, box[1] + y1 / s]
        if px >= 4 and why_lost(tp, m[3], *at) != "meant":
            take[max(0, y0 - 2):y1 + 2, max(0, x0 - 2):x1 + 2] = True
    tp.close()
    return np.where(take, np.minimum(arr, fresh), arr).astype(np.uint8)


def one_draw(job: tuple) -> list:
    path, rows, plan, out_dir = job
    rend, out = crop.Renderer(path), []
    for r in rows:
        todo = plan[r[0]]
        try:
            with open(f"{lost_ink.PICS}/{re.sub(r'^qa/|[.]pdf$', '', r[1])}", "rb") as f:
                old = f.read()
            pic, files, kept, left = pdfium.PdfDocument(old), [], [], 0

            def block(pno: int, box: list) -> None:
                c, m, s = rend.doc[pno - 1].get_cropbox(), rend.doc[pno - 1].get_mediabox(), crop.G4_DPI / 72
                y0, y1, x0, x1 = (int(round(v * s)) for v in (box[1] - (m[3] - c[3]), box[3] - (m[3] - c[3]), box[0] - (c[0] - m[0]), box[2] - (c[0] - m[0])))
                im = crop.binarize(rend.page(pno - 1, crop.G4_DPI, True)[y0:y1, x0:x1])
                buf = io.BytesIO()
                im.save(buf, format="TIFF", compression="group4", dpi=(crop.G4_DPI, crop.G4_DPI))
                files.append(buf.getvalue())
                kept.append([None, [round(v, 2) for v in box], round(im.size[0] / s, 2), round(im.size[1] / s, 2), pno])

            for b in todo["before"]:
                block(*b)
            for i, (pno, box, src) in enumerate(r[2]):
                if i in todo["drop"]:
                    continue
                arr, dpi = lost_ink.raster(pic[i])
                s, box = dpi / 72, list(box)
                if not src and any(b[0] == pno for b in todo["add"]):
                    arr = put_back(arr, dpi, rend, rend.doc[pno - 1], pno, box, r[3], i == 0)
                lo, hi = todo["cut"].get(str(i), [0, None])
                arr = arr[int(lo * s):int(hi * s) if hi else None]
                rows_ = np.flatnonzero((arr < 200).any(axis=1))
                if str(i) in todo["cut"]:                    # close up to what is left
                    if rows_.size == 0:
                        continue
                    a, b = max(0, rows_[0] - int(3 * s)), min(arr.shape[0], rows_[-1] + int(3 * s) + 1)
                    arr = arr[a:b]
                    box[1], box[3] = box[1] + lo + a / s, box[1] + lo + b / s
                buf = io.BytesIO()
                if dpi == crop.G4_DPI:
                    Image.fromarray(arr).convert("1", dither=Image.Dither.NONE).save(buf, format="TIFF", compression="group4", dpi=(dpi, dpi))
                else:
                    Image.fromarray(arr).save(buf, format="JPEG", quality=75, optimize=True, dpi=(dpi, dpi))
                files.append(buf.getvalue())
                kept.append([i, [round(v, 2) for v in box], round(arr.shape[1] / s, 2), round(arr.shape[0] / s, 2)])
            pic.close()
            for b in todo["after"]:
                block(*b)
            if not any(k[0] is not None for k in kept):
                raise ValueError("nothing would be left")
            pdf = img2pdf.convert(files)
            with open(f"{out_dir}/{r[7]}.pdf", "wb") as f:
                f.write(pdf)
            if todo["add"]:
                left = lost_after(pdf, rend, r, kept)
            out.append({"id": r[0], "asset": r[7], "old": r[1], "status": r[5], "left": left, "kept": kept, "bytes": [len(old), len(pdf)], "sha256": hashlib.sha256(pdf).hexdigest()})
        except Exception as e:  # noqa: BLE001
            out.append({"id": r[0], "asset": r[7], "old": r[1], "status": r[5], "error": f"{type(e).__name__}: {e}"[:150]})
    rend.close()
    return out


def lost_after(pdf: bytes, rend, r: list, kept: list) -> int:
    """How much is still missing in the new picture (pixels at 100 dpi), without what is left out on purpose."""
    pic, left, s = pdfium.PdfDocument(pdf), 0, lost_ink.S
    for j, (i, box, *_) in enumerate(kept):
        if i is None:
            continue
        pno, _, src = r[2][i]
        if src:
            continue
        page = rend.doc[pno - 1]
        m, c, tp = page.get_mediabox(), page.get_cropbox(), page.get_textpage()
        full, got = lost_ink.gray(page), lost_ink.stored_ink(pic[j])
        r0, c0 = max(0, int(round((box[1] - (m[3] - c[3])) * s))), max(0, int(round((box[0] - (c[0] - m[0])) * s)))
        want = full[r0:r0 + got.shape[0], c0:c0 + got.shape[1]]
        h, w = want.shape
        miss = (want < 100) & ~lost_ink.grow(got[:h, :w], 4)
        if i == 0 and r[3] is not None:
            a = int((r[3] - 3 - box[0]) * s)
            miss[:int(26 * s), max(0, a):max(0, a + int(22 * s))] = False
        left += sum(b[4] for b in lost_ink.boxes(miss) if b[4] >= 4 and why_lost(tp, m[3], box[0] + b[0] / s, box[1] + b[1] / s, box[0] + b[2] / s, box[1] + b[3] / s) != "meant")
        tp.close()
    pic.close()
    return left


def cmd_draw(work: str, *folders: str) -> None:
    with open(f"{work}/plan.json") as f:
        plan = {r["id"]: r for r in json.load(f)}
    os.makedirs(f"{work}/new", exist_ok=True)
    with ProcessPoolExecutor(2) as pool:
        out = [x for part in pool.map(one_draw, jobs_for(work, folders, plan, plan, f"{work}/new"), chunksize=2) for x in part]
    with open(f"{work}/drawn.json", "w") as f:
        json.dump(out, f)
    good = [r for r in out if "error" not in r and r["left"] < 8]
    print(len(out), "drawn,", len(good), "right,", sum("error" in r for r in out), "errors,", sum(r["bytes"][1] - r["bytes"][0] for r in good), "bytes more")
    for r in [r for r in out if r not in good][:12]:
        print("  ", {k: v for k, v in r.items() if k != "kept"})


def cmd_apply(work: str, status: str = "") -> None:
    from pack import bank
    sb = bank()
    done = set()
    if os.path.exists(f"{work}/applied.jsonl"):
        with open(f"{work}/applied.jsonl") as f:
            done = {json.loads(line)["asset"] for line in f}
    with open(f"{work}/drawn.json") as f:
        todo = [r for r in json.load(f) if "error" not in r and r["left"] < 8 and r["asset"] not in done and status in ("", r["status"])]
    with open(f"{work}/applied.jsonl", "a", buffering=1) as log:
        for n, r in enumerate(todo, 1):
            with open(f"{work}/new/{r['asset']}.pdf", "rb") as f:
                pdf = f.read()
            row = sb.select("question_assets", {"select": "storage_path,sha256,meta", "id": f"eq.{r['asset']}"})[0]
            if row["storage_path"] != r["old"]:
                print("changed meanwhile, left alone:", r["asset"])
                continue
            pieces = [{**(row["meta"]["segments"][k[0]] if k[0] is not None else {"page": k[4], "dpi": 250, "encoding": "g4", "shared": True}),
                       "bbox": k[1], "w_pt": k[2], "h_pt": k[3]} for k in r["kept"]]
            path = f"qa/{uuid.uuid4()}.pdf"
            sb.upload("question-assets", path, pdf, "application/pdf")
            log.write(json.dumps({"asset": r["asset"], "question": r["id"], "old": row, "new": path}) + "\n")
            change(sb, r["asset"], {"storage_path": path, "sha256": r["sha256"], "meta": {**row["meta"], "segments": pieces, "bytes": len(pdf), "mended": True}})
            with open(f"{lost_ink.PICS}/{path[3:-4]}", "wb") as f:
                f.write(pdf)
            if n % 100 == 0 or n == len(todo):
                print(f"{n}/{len(todo)}", flush=True)


def cmd_undo(work: str) -> None:
    from pack import bank
    sb = bank()
    with open(f"{work}/applied.jsonl") as f:
        for r in map(json.loads, f):
            change(sb, r["asset"], r["old"])
    print("the old pictures are back")


def change(sb, asset: str, values: dict) -> None:
    r = sb._request_simple("PATCH", f"{sb.url}/rest/v1/question_assets?id=eq.{asset}", "change picture", data=json.dumps(values),
                           ctype="application/json", extra={"Prefer": "return=minimal"})
    if r.status_code >= 300:
        raise SystemExit(f"HTTP {r.status_code} {r.text[:200]}")


if __name__ == "__main__":
    globals()["cmd_" + sys.argv[1]](*sys.argv[2:])
