"""Mark-scheme crops: cuts each question's rows out of the REAL mark scheme PDF as a small vector PDF.

For every non-multiple-choice question already in the bank, the question's rows (without the
question-number column, the header row, the page margins or the source-site watermark) are kept
as vector content and attached as a `question_assets` row of kind 'mark_scheme_crop'
(mime application/pdf, one page per segment, meta describing columns and rows so PapaWiz can
draw its own question-number column and header, see `build_meta`).

Pipeline per paper (paper = a job that the importer has ingested; state in ingest/state.jsonl is
only READ, our own state is ms_crops_state.jsonl):
  1. the database's questions + parts for that paper (REST, importer login),
  2. the mark-scheme PDF (fetch.py, polite) -> ruled tables (PyMuPDF geometry),
  3. rows -> question numbers by the printed label ("2(b)(i)" is question 2, part "(b)(i)"),
  4. a question is accepted only when its part labels and marks agree with the database,
  5. what this reader turns down goes to a second one, ms_regions.py, that follows a question from its number to its
     printed total (alternatives, notes, a table per part, essays with levels ...), with checks of its own,
  6. a small PDF per accepted question (content outside the crop removed, fonts subset).

Run with the interpreter that has PyMuPDF + fonttools (see README) and always with -I:
  python -I tools/ingest/ms_crops.py plan
  python -I tools/ingest/ms_crops.py run --dry-run --papers 0580/2023 --out DIR
  python -I tools/ingest/ms_crops.py run --budget-mb 250            # needs the migration first
"""
from __future__ import annotations

import argparse
import collections
import dataclasses
import hashlib
import io
import json
import os
import re
import shutil
import sys
import time
import uuid
import warnings

warnings.filterwarnings("ignore")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import pymupdf  # noqa: E402  (PyMuPDF)

SCRATCH = os.environ.get("PAPAWIZ_SCRATCH", "/tmp/claude-0/s/711542353282/scratchpad")
BUCKET = "question-assets"
KIND = "mark_scheme_crop"
STORAGE_LIMIT = 850 * 1000 * 1000
CUT_PASS = 3                        # raise it when the cutting rules change, so --missing goes over the papers again
MAX_CROP_BYTES = 1_500_000          # a single crop above this is skipped (should never happen)

# ================================================================= 1. geometry of one page

TOL = 2.0                  # points: rules closer than this are the same rule
MIN_RULE = 6.0             # shortest rule that counts
INK_FILL = 0.92            # fills lighter than this (0..1 grey) are "shaded", else treated as white


@dataclasses.dataclass
class Rule:
    pos: float             # x for a vertical rule, y for a horizontal one
    a: float               # start along the rule
    b: float               # end along the rule


@dataclasses.dataclass
class Word:
    x0: float
    y0: float
    x1: float
    y1: float
    text: str

    @property
    def cx(self):
        return (self.x0 + self.x1) / 2

    @property
    def cy(self):
        return (self.y0 + self.y1) / 2


@dataclasses.dataclass
class PageGeo:
    index: int
    width: float
    height: float
    vrules: list           # [Rule] merged
    hrules: list
    shaded: list           # [(x0,y0,x1,y1)] filled non-white rectangles (header bands)
    words: list            # [Word] upright words
    garbled: bool = False
    rotation: int = 0


def _is_white(c) -> bool:
    return c is None or (len(c) >= 3 and min(c[:3]) >= 0.97)


def _merge(rules: list, tol: float = TOL) -> list:
    """Merges collinear rules: positions within tol of each other form one line, and the pieces of a line that
    overlap or touch (within tol) become one rule."""
    out: list = []
    lines: list = []
    for r in sorted(rules, key=lambda r: r.pos):
        if lines and r.pos - lines[-1][-1].pos <= tol:
            lines[-1].append(r)
        else:
            lines.append([r])
    for ln in lines:
        ln.sort(key=lambda r: r.a)
        cur = None
        for r in ln:
            if cur is not None and r.a <= cur[2] + tol:
                cur[2] = max(cur[2], r.b)
                cur[3] += 1
                cur[4] += r.pos
            else:
                if cur is not None:
                    out.append(Rule(cur[4] / cur[3], cur[1], cur[2]))
                cur = [r.pos, r.a, r.b, 1, r.pos]
        if cur is not None:
            out.append(Rule(cur[4] / cur[3], cur[1], cur[2]))
    return out


def page_geometry(page) -> PageGeo:
    v, h, shaded = [], [], []
    for dr in page.get_drawings():
        col, fill = dr.get("color"), dr.get("fill")
        stroked = col is not None and not _is_white(col)
        for it in dr["items"]:
            op = it[0]
            if op == "l":
                p1, p2 = it[1], it[2]
                if not stroked:
                    continue
                dx, dy = abs(p1.x - p2.x), abs(p1.y - p2.y)
                if dx <= 0.8 and dy >= MIN_RULE:
                    v.append(Rule((p1.x + p2.x) / 2, min(p1.y, p2.y), max(p1.y, p2.y)))
                elif dy <= 0.8 and dx >= MIN_RULE:
                    h.append(Rule((p1.y + p2.y) / 2, min(p1.x, p2.x), max(p1.x, p2.x)))
            elif op == "re":
                r = it[1]
                w, hh = r.x1 - r.x0, r.y1 - r.y0
                filled_dark = fill is not None and not _is_white(fill)
                if filled_dark and w <= 3.0 and hh >= MIN_RULE:
                    v.append(Rule((r.x0 + r.x1) / 2, r.y0, r.y1))
                elif filled_dark and hh <= 3.0 and w >= MIN_RULE:
                    h.append(Rule((r.y0 + r.y1) / 2, r.x0, r.x1))
                elif stroked and w > 3.0 and hh > 3.0:       # a stroked rectangle: four rules
                    v.append(Rule(r.x0, r.y0, r.y1)); v.append(Rule(r.x1, r.y0, r.y1))
                    h.append(Rule(r.y0, r.x0, r.x1)); h.append(Rule(r.y1, r.x0, r.x1))
                elif stroked and w <= 3.0 and hh >= MIN_RULE:
                    v.append(Rule((r.x0 + r.x1) / 2, r.y0, r.y1))
                elif stroked and hh <= 3.0 and w >= MIN_RULE:
                    h.append(Rule((r.y0 + r.y1) / 2, r.x0, r.x1))
                elif filled_dark and w > 6 and hh > 6 and min(fill[:3]) < INK_FILL:
                    shaded.append((r.x0, r.y0, r.x1, r.y1))
    words = []
    for x0, y0, x1, y1, t, *_ in page.get_text("words"):
        if t.strip():
            words.append(Word(x0, y0, x1, y1, t))
    # rotated margin text (site stamp, barcodes) is dropped: only upright words are table text
    return PageGeo(page.number, page.rect.width, page.rect.height, _merge(v), _merge(h), shaded, words,
                   rotation=page.rotation)


# ================================================================= 2. tables, rows, labels

HEADER_WORDS = {"question", "number", "answer", "answers", "scheme", "marks", "mark", "notes", "guidance", "partial",
                "working", "no", "no."}
LABEL_Q = re.compile(r"^Q?(\d{1,2})\.?((?:\([a-z]{1,5}\))*)$", re.I)
LABEL_P = re.compile(r"^((?:\([a-z]{1,5}\))+)$", re.I)
MARK_TOK = re.compile(r"^\(?(?:d{0,2}M|DM|A|B|C|E|P|SC|SCB)?(\d{1,2})\)?(?:ft|FT|cso|CSO|cao|oe|dep|\*)?$")
# several credit marks printed together: "M1A1", "B1B1ft", "M1 A1" (the second form is split on spaces already)
COMPOUND_TOK = re.compile(r"^(?:\(?(?:d{0,2}M|DM|A|B|E|P)\d{1,2}\)?(?:ft|FT|cso|CSO|cao|oe|dep|\*)?){2,}$")
COMPOUND_ONE = re.compile(r"\(?(?:d{0,2}M|DM|A|B|E|P)(\d{1,2})\)?")
PLAIN_TOK = re.compile(r"^[\(\[]?(\d{1,2})[\)\]]?$")
STAMP = re.compile(r"xtremepape|^https?://", re.I)


@dataclasses.dataclass
class Row:
    y0: float
    y1: float
    label_text: str = ""
    kind: str = "body"        # body | header
    qnum: int | None = None   # set while assigning
    part: str = ""            # "(b)(i)" without the number, "" = whole / continues
    label_ok: bool = True     # False: the label cell has text we cannot read as a label
    alt: bool = False         # "ALT (b)": an alternative method for a part; continues the row above, adds no marks


@dataclasses.dataclass
class Block:
    page: int
    x0: float
    y0: float
    x1: float
    y1: float
    cols: list                # x of the vertical rules, left to right (cols[0] = left border)
    rows: list
    headers: list = dataclasses.field(default_factory=list)       # [(x0, x1, text)] per column after the label column
    marks_col: tuple | None = None                                # (x0, x1)
    has_header: bool = False
    label_header: str = ""                                        # text of the header's first cell, lower case
    geo: PageGeo | None = None


def _cluster(xs: list, tol: float = TOL) -> list:
    out: list = []
    for x in sorted(xs):
        if out and x - out[-1][-1] <= tol:
            out[-1].append(x)
        else:
            out.append([x])
    return [sum(c) / len(c) for c in out]


def _components(geo: PageGeo) -> list:
    """Groups of rules that touch each other: one group per ruled table."""
    rules = [("v", r) for r in geo.vrules] + [("h", r) for r in geo.hrules]
    n = len(rules)
    parent = list(range(n))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    vs = [i for i, (k, _) in enumerate(rules) if k == "v"]
    hs = [i for i, (k, _) in enumerate(rules) if k == "h"]
    for i in vs:
        v = rules[i][1]
        for j in hs:
            h = rules[j][1]
            if v.a - 2.5 <= h.pos <= v.b + 2.5 and h.a - 2.5 <= v.pos <= h.b + 2.5:
                parent[find(i)] = find(j)
    # vertical rules of one table that never touch a horizontal rule (a table cut by the page edge has open ends)
    for ii, i in enumerate(vs):
        a = rules[i][1]
        for j in vs[ii + 1:]:
            b = rules[j][1]
            ov = min(a.b, b.b) - max(a.a, b.a)
            if ov >= 0.8 * min(a.b - a.a, b.b - b.a) and find(i) != find(j):
                parent[find(i)] = find(j)
    comps: dict = collections.defaultdict(list)
    for i in range(n):
        comps[find(i)].append(rules[i])
    return list(comps.values())


def _label_cell_text(geo: PageGeo, x0: float, x1: float, y0: float, y1: float) -> str:
    ws = [w for w in geo.words if x0 - 1 <= w.cx <= x1 + 1 and y0 <= w.cy <= y1 and not STAMP.search(w.text)]
    ws.sort(key=lambda w: (round(w.cy / 3), w.x0))
    return "".join(w.text for w in ws).replace("\u00a0", "")


def _row_words(geo: PageGeo, x0, x1, y0, y1) -> list:
    return [w for w in geo.words if x0 - 1 <= w.cx <= x1 + 1 and y0 <= w.cy <= y1 and not STAMP.search(w.text)]


def _split_label_cell(geo: PageGeo, x0: float, x1: float, y0: float, y1: float) -> list:
    """One label cell -> one row, or several rows when the cell holds several labels far apart (the scheme
    prints "(b)" and "(c)" in one tall cell without a rule between them)."""
    ws = [w for w in geo.words if x0 - 1 <= w.cx <= x1 + 1 and y0 <= w.cy <= y1 and not STAMP.search(w.text)]
    ws.sort(key=lambda w: (w.cy, w.x0))
    lines: list = []
    for w in ws:
        if lines and abs(lines[-1][-1].cy - w.cy) <= 3:
            lines[-1].append(w)
        else:
            lines.append([w])
    texts = ["".join(w.text for w in sorted(ln, key=lambda w: w.x0)) for ln in lines]
    if len(lines) >= 2:
        parsed = [parse_label(tx) for tx in texts]
        if all(ok and (q is not None or p) for q, p, ok in parsed) and \
                all(lines[i + 1][0].y0 - lines[i][0].y0 > 14 for i in range(len(lines) - 1)):
            cuts = [y0] + [ln[0].y0 - 3 for ln in lines[1:]] + [y1]
            return [Row(cuts[i], cuts[i + 1], texts[i]) for i in range(len(lines))]
    return [Row(y0, y1, "".join(texts))]


ALT_LABEL = re.compile(r"^ALT(?:ERNATIVE)?(?:I{1,3}V?|V|\d)?(?:\([a-z]{1,5}\))*(?:\(?[a-z]\)?)?(?:Last\d+marks)?$", re.I)
ICT_LABEL = re.compile(r"^(\d{1,2})([a-hj-uwyz])((?:i{1,3}|iv|v|vi{1,3}|ix|x))?$")


def parse_label(text: str):
    """-> (qnum or None, part, ok). "2(b)(i)" -> (2, "(b)(i)"); "(ii)" -> (None, "(ii)"); "" -> (None, "")."""
    t = re.sub(r"\s+", "", text or "")
    t = re.sub(r"\(?(?:cont(?:inued|\.|d)?)\)?\.?$", "", t, flags=re.I)         # "1(b) cont." is row 1(b) again
    if not t:
        return None, "", True
    m = LABEL_Q.match(t)
    if m:
        return int(m.group(1)), m.group(2).lower(), True
    m = LABEL_P.match(t)
    if m:
        return None, m.group(1).lower(), True
    m = ICT_LABEL.match(t)                                  # "2ai" is question 2 (a)(i): no brackets printed
    if m:
        return int(m.group(1)), f"({m.group(2)})" + (f"({m.group(3)})" if m.group(3) else ""), True
    return None, "", False


def _full_cols(vs: list, height: float, share: float = 0.9) -> list:
    """x of the vertical rules whose pieces reach from (nearly) the top to (nearly) the bottom of the table. A picture
    sitting across the rule leaves a gap in it; a table inside an answer cell starts and ends in the middle."""
    byx: list = []
    for r in sorted(vs, key=lambda r: r.pos):
        if byx and r.pos - byx[-1][-1].pos <= TOL:
            byx[-1].append(r)
        else:
            byx.append([r])
    out = []
    for grp in byx:
        if max(r.b for r in grp) - min(r.a for r in grp) >= share * height:
            out.append(sum(r.pos for r in grp) / len(grp))
    return out


NESTED_PAD = 10.0          # a real column is wider than this: two rules closer are a cell border and a table inside the cell


def _drop_nested_cols(cols: list) -> list:
    """A table drawn inside an answer cell can run the whole height of the page's table, so its rules look like columns.
    It gives itself away by its two sides: each sits just inside a real rule (cell padding). The sides and everything
    between them go; the real rules stay."""
    cols = list(cols)
    while True:
        pairs = [i for i in range(1, len(cols) - 1) if cols[i + 1] - cols[i] < NESTED_PAD]
        if len(pairs) < 2:
            return cols
        del cols[pairs[0] + 1:pairs[1] + 1]


def find_blocks(geo: PageGeo) -> list:
    blocks = []
    for comp in _components(geo):
        vs = [r for k, r in comp if k == "v"]
        hs = [r for k, r in comp if k == "h"]
        if len(vs) < 3:
            continue
        x0, x1 = min(r.pos for r in vs), max(r.pos for r in vs)
        y0, y1 = min([r.a for r in vs] + [r.pos for r in hs]), max([r.b for r in vs] + [r.pos for r in hs])
        if x1 - x0 < 120 or y1 - y0 < 14:
            continue
        height = y1 - y0
        cols = _full_cols(vs, height)                                            # rules that run the whole table
        if len(cols) < 3:
            cols = _cluster([r.pos for r in vs if r.b - r.a >= 0.5 * height])
        cols = _drop_nested_cols(cols)
        if len(cols) < 3 or abs(cols[0] - x0) > 3 or abs(cols[-1] - x1) > 3:
            # outer borders must be real rules and there must be a label column plus at least two more
            if len(cols) < 3:
                continue
        lc0, lc1 = cols[0], cols[1]
        # row boundaries: horizontal rules that cross the label column
        ys = [r.pos for r in hs if r.a <= lc0 + 3 and r.b >= lc1 - 3]
        ys = _cluster(ys + [y0, y1])
        rows = []
        for a, b in zip(ys, ys[1:]):
            if b - a < 3:
                continue
            rows.extend(_split_label_cell(geo, lc0, lc1, a, b))
        if not rows:
            continue
        blocks.append(Block(geo.index, x0, y0, x1, y1, cols, rows, geo=geo))
    blocks.sort(key=lambda b: (round(b.y0 / 5), b.x0))
    return blocks


def classify_rows(blk: Block) -> None:
    """Marks header rows (kept out of the crop) and reads header names and the marks column."""
    geo = blk.geo
    first_label = None
    for i, r in enumerate(blk.rows):
        q, p, ok = parse_label(r.label_text)
        if q is not None or p:
            first_label = i
            break
    hdr_idx = []
    for i, r in enumerate(blk.rows):
        lt = r.label_text.lower()
        before_first = first_label is None or i < first_label
        words = {w.text.lower().strip(":") for w in _row_words(geo, blk.cols[0], blk.cols[-1], r.y0, r.y1)}
        n_hdr = len(words & HEADER_WORDS)
        if lt.startswith("question") or lt in ("q", "no.", "no") or lt.startswith("q.no") or (before_first and n_hdr >= 2 and len(words) <= 14) \
                or (before_first and n_hdr >= 2 and i == 0):
            r.kind = "header"
            hdr_idx.append(i)
    # header rows must be at the top of the block (repeated headers further down also count)
    blk.has_header = bool(hdr_idx)
    for i in range(hdr_idx[0] if hdr_idx else 0):       # title or note rows above the header row are not table body
        blk.rows[i].kind = "pre"
    # the shaded/lettered band right below a header row that carries no label is part of the header too
    if blk.has_header:
        i = 1
        while i < len(blk.rows) and blk.rows[i].kind == "body":
            q, p, ok = parse_label(blk.rows[i].label_text)
            wd = [w.text for w in _row_words(geo, blk.cols[1], blk.cols[-1], blk.rows[i].y0, blk.rows[i].y1)]
            if q is None and not p and ok and (not wd or {x.lower() for x in wd} <= HEADER_WORDS) and i - 1 in hdr_idx:
                blk.rows[i].kind = "header"
                hdr_idx.append(i)
                i += 1
            else:
                break
    if hdr_idx:
        blk.label_header = re.sub(r"\s+", " ", blk.rows[hdr_idx[0]].label_text).strip().lower()
    # header names per column (after the label column)
    if hdr_idx:
        y0, y1 = blk.rows[hdr_idx[0]].y0, blk.rows[hdr_idx[-1]].y1
        for a, b in zip(blk.cols[1:], blk.cols[2:]):
            ws = _row_words(geo, a, b, y0, y1)
            ws.sort(key=lambda w: (round(w.cy / 3), w.x0))
            blk.headers.append((a, b, " ".join(w.text for w in ws)))
        for a, b, t in blk.headers:
            if re.fullmatch(r"marks?", t.strip(), re.I) or t.lower().startswith("mark") and len(t) < 16:
                blk.marks_col = (a, b)
    for r in blk.rows:
        q, p, ok = parse_label(r.label_text)
        if r.kind == "body":
            r.qnum, r.part, r.label_ok = q, p, ok
            if not ok and ALT_LABEL.match(r.label_text.replace(" ", "")):
                r.qnum, r.part, r.label_ok, r.alt = None, "", True, True


# ================================================================= 3. the mark scheme as questions

@dataclasses.dataclass
class QSeg:
    block: Block
    i0: int                    # first row index (inclusive) in block.rows
    i1: int                    # last row index (inclusive)


@dataclasses.dataclass
class MSQ:
    n: int
    segs: list = dataclasses.field(default_factory=list)
    flags: set = dataclasses.field(default_factory=set)
    closed: bool = False

    def declared_total(self):
        for sg in self.segs:
            for i in range(sg.i0, sg.i1 + 1):
                v, _ = row_total(sg.block, sg.block.rows[i])
                if v is not None:
                    return v
        return None

    def groups(self, rowwise: bool = False, count_c: bool = False):
        """[(part, marks)] one group per labelled row plus the rows that continue it. rowwise: every row's own marks
        are added up (Cambridge prints "2", "A1", "(2)" per row; the bracketed ones are alternatives). count_c: see
        row_mark_tokens."""
        out: list = []
        for sg in self.segs:
            blk = sg.block
            for i in range(sg.i0, sg.i1 + 1):
                r = blk.rows[i]
                if r.kind != "body":
                    continue
                if r.alt:
                    continue                    # an alternative method: its marks are not on top of the part's
                toks = row_mark_tokens(blk, r, count_c)
                if r.part or r.qnum is not None or not out:
                    out.append([r.part, [], []])
                if rowwise:
                    out[-1][1].append(row_marks(*toks))
                else:
                    out[-1][1] += toks[0]
                    out[-1][2] += toks[1]
        res = []
        for part, plain, lettered in out:
            res.append((part, sum(plain) if rowwise else group_marks(plain, lettered)))
        return res


TOTAL_LINE = re.compile(r"^total(?:\s+for\s+questions?\s+\d+)?\s*(?:=|is)?\s*(\d{1,3})(?:\s*marks?)?$", re.I)


def row_total(blk: Block, r: Row):
    """-> (value, words) of a "Total 9" / "Total for Question 2 = 9 marks" line inside the row, else (None, [])."""
    ws = _row_words(blk.geo, blk.cols[1], blk.cols[-1], r.y0, r.y1)
    for w in ws:
        if not w.text.lower().startswith("total"):
            continue
        line = sorted([x for x in ws if abs(x.cy - w.cy) <= 3 and x.x0 >= w.x0 - 1], key=lambda x: x.x0)
        m = TOTAL_LINE.match(" ".join(x.text for x in line))
        if m:
            return int(m.group(1)), line
    return None, []


def row_mark_tokens(blk: Block, r: Row, count_c: bool = False):
    """-> (plain, lettered): numbers like "3" / "(3)" and credit tokens like "M1" / "(A1)" in the marks column of the
    row, each as (value, in_brackets). Words of a "Total 9" line are left out. count_c: Cambridge physics prints
    compensation marks (C1) that are part of the total; elsewhere "C1" is not a mark of its own."""
    if blk.marks_col is None:
        return [], []
    plain, lettered = [], []
    _, skip = row_total(blk, r)
    for w in _row_words(blk.geo, blk.marks_col[0], blk.marks_col[1], r.y0, r.y1):
        if any(w is s for s in skip):
            continue
        for tok in re.split(r"[,;\s]+", w.text):
            if not tok:
                continue
            br = tok.startswith("(")
            m = PLAIN_TOK.match(tok)
            if m:
                plain.append((int(m.group(1)), br))          # "[2]" is the part total as printed
                continue
            if COMPOUND_TOK.match(tok):
                lettered.extend((int(v), False) for v in COMPOUND_ONE.findall(tok))
                continue
            m = MARK_TOK.match(tok)
            if m and (count_c or tok.lstrip("(")[0] != "C") and not tok.lstrip("(").startswith("SC"):
                lettered.append((int(m.group(1)), br))
    return plain, lettered


def row_marks(plain: list, lettered: list) -> int:
    """What one row earns: its plain numbers outside brackets, else its credit marks outside brackets."""
    for toks in (plain, lettered):
        outer = [v for v, br in toks if not br]
        if outer:
            return sum(outer)
    return 0


def group_marks(plain: list, lettered: list) -> int:
    """A part's marks: plain numbers outside brackets (the part total), else plain numbers in brackets
    ("(2)" under the credit lines), else the credit tokens (M1 A1 B1), brackets last (alternatives)."""
    for toks in (plain, lettered):
        outer = [v for v, br in toks if not br]
        if outer:
            return sum(outer)
        if toks and toks is plain:
            return sum(v for v, br in toks)
    return sum(v for v, br in lettered)


def _carry_header(blk: Block, ref: Block) -> None:
    """A table without a header row of its own (continued table) takes the names and the marks column of the last
    header that had the same number of columns; the marks column is the column at the same position."""
    blk.headers = [(blk.cols[k + 1], blk.cols[k + 2], ref.headers[k][2]) for k in range(len(ref.headers))]
    if ref.marks_col is not None:
        for k, (a, b, _t) in enumerate(ref.headers):
            if (a, b) == ref.marks_col:
                blk.marks_col = (blk.cols[k + 1], blk.cols[k + 2])


def _is_part_table(blk: Block) -> bool:
    lh = blk.label_header
    return lh.startswith("part") and not lh.startswith("partial")


def _drop_inner_rules(blk: Block, ref: Block, tol: float = 8.0) -> bool:
    """A continued table may have extra vertical rules inside one cell (an answer cell split in two), or rules that
    stop short of the table's end. When the table has more column rules than the header's table, only the rules that
    run the whole height of the table count. Always True (the caller still compares the columns)."""
    if len(blk.cols) <= len(ref.cols) or blk.geo is None:
        return True
    h = blk.y1 - blk.y0
    full = _cluster([r.pos for r in blk.geo.vrules
                     if blk.x0 - 3 <= r.pos <= blk.x1 + 3 and r.a <= blk.y0 + 0.04 * h + 3 and r.b >= blk.y1 - 0.04 * h - 3])
    if len(full) == len(ref.cols) and abs(full[0] - blk.cols[0]) <= 3 and abs(full[-1] - blk.cols[-1]) <= 3:
        blk.cols = full
    return True


def _same_cols(a: list, b: list, tol: float = 5.0) -> bool:
    return len(a) == len(b) and all(abs(x - y) <= tol for x, y in zip(a, b))


def parse_doc(path: str, max_pages: int = 120):
    """-> (questions {n: MSQ}, info). info: pages, garbled, blocks, reason (when nothing usable)."""
    doc = pymupdf.open(path)
    info = {"pages": len(doc), "blocks": 0, "garbled": False}
    qs: dict = {}
    cur = None
    last_hdr = None                 # last block that had a header (for headerless continuations)
    cur_top = ""                    # last top-level part letter of the current question, e.g. "(d)"
    prev_blk = None
    n_words = 0
    n_garble = 0
    for pno in range(min(len(doc), max_pages)):
        page = doc[pno]
        geo = page_geometry(page)
        for w in geo.words:
            n_words += 1
            if any(0xFF61 <= ord(c) <= 0xFF9F or ord(c) in (0xFFFD,) for c in w.text) or "(cid:" in w.text:
                n_garble += 1
        blocks = find_blocks(geo)
        for bi, blk in enumerate(blocks):
            classify_rows(blk)
            info["blocks"] += 1
            if blk.has_header and blk.marks_col is not None:
                if _is_part_table(blk):
                    last_hdr = None     # "Part | Mark | Additional Guidance": examiner notes, not the question's rows
                    continue            # (and so are the continued pages of that table)
                last_hdr = blk
            elif last_hdr is not None and not blk.has_header and _drop_inner_rules(blk, last_hdr) \
                    and len(blk.cols) == len(last_hdr.cols) \
                    and abs(blk.cols[1] - last_hdr.cols[1]) <= 20 and abs(blk.cols[-1] - last_hdr.cols[-1]) <= 8 \
                    and abs(blk.cols[0] - last_hdr.cols[0]) <= 8:
                _carry_header(blk, last_hdr)
                body = [r for r in blk.rows if r.kind == "body"]
                if body and not body[0].label_ok:
                    continue            # a different table that happens to have the same shape
            else:
                continue                # not a question table (guidance, acronyms, level descriptors ...)
            # leading unlabelled body rows continue the previous question only for the same table at a page top
            lead_ok = (prev_blk is not None and cur is not None and _same_cols(blk.cols, prev_blk.cols)
                       and bi == 0 and blk.y0 < 0.35 * geo.height
                       and prev_blk.y1 > 0.45 * prev_blk.geo.height)
            i = 0
            rows = blk.rows
            seg_start: dict = {}
            last_q = None
            for i, r in enumerate(rows):
                if r.kind != "body":
                    last_q = None
                    continue
                if r.qnum is not None:
                    cur_top = ""
                if r.part:
                    r.part, cur_top = _resolve_part(r.part, cur_top)
                if not r.label_ok:
                    if cur is not None:
                        cur.flags.add("label not readable")
                    last_q = None
                    continue
                if r.qnum is not None:
                    if r.qnum in qs and qs[r.qnum] is not cur:
                        qs[r.qnum].flags.add("question number appears twice")
                    q = qs.setdefault(r.qnum, MSQ(r.qnum))
                    if cur is not None and cur is not q:
                        cur.closed = True
                    cur = q
                    last_q = q
                    _extend(q, blk, i)
                elif r.part:
                    if cur is None:
                        continue
                    last_q = cur
                    _extend(cur, blk, i)
                else:                                   # unlabelled: continues the current question
                    if last_q is not None:
                        _extend(last_q, blk, i)
                    elif i == 0 or all(x.kind == "header" for x in rows[:i]):
                        if lead_ok and cur is not None:
                            last_q = cur
                            _extend(cur, blk, i)
            prev_blk = blk
    info["garbled"] = n_words > 40 and n_garble / n_words > 0.2
    info["words"] = n_words
    return qs, info


ROMAN = {"(i)", "(ii)", "(iii)", "(iv)", "(v)", "(vi)", "(vii)", "(viii)", "(ix)", "(x)"}


def _resolve_part(part: str, top: str) -> tuple:
    """"(ii)" alone after "(d)(i)" is "(d)(ii)". -> (full part, current top-level letter)."""
    toks = re.findall(r"\([a-z]+\)", part)
    if len(toks) == 1 and toks[0] in ROMAN and top and not (toks[0] == "(i)" and top == "(h)"):
        return top + toks[0], top
    if toks:
        return part, toks[0]
    return part, top


def _extend(q: MSQ, blk: Block, i: int) -> None:
    if blk.geo is not None and blk.geo.rotation:
        q.flags.add("rotated page")
    if q.segs and q.segs[-1].block is blk and q.segs[-1].i1 == i - 1:
        q.segs[-1].i1 = i
    else:
        q.segs.append(QSeg(blk, i, i))


# ================================================================= 4. the crop PDF

COL_TOL_MAX = 25.0  # segments whose column rules differ more than this from the first segment are not cut
COL_TOL = 4.0       # up to this the first segment's columns describe every segment
PAD = 0.5          # keeps the outer hairlines whole
GAP = 2.0          # content this close outside the crop is removed too (the clip hides what is left)
SERIF_RE = re.compile(r"times|serif|cambria|georgia|garamond|palatino|minion|roman|stix|cmr|book|mathtime|mt-|nimbus ?rom",
                      re.I)


def seg_rect(sg: QSeg):
    b = sg.block
    return (b.cols[1] - PAD, b.rows[sg.i0].y0 - PAD, b.cols[-1] + PAD, b.rows[sg.i1].y1 + PAD)


def detect_font(page, rect) -> str:
    serif = sans = 0
    for blk in page.get_text("dict", clip=pymupdf.Rect(*rect)).get("blocks", []):
        for ln in blk.get("lines", []):
            for sp in ln.get("spans", []):
                n = len(sp.get("text", ""))
                if "sans" in sp.get("font", "").lower() or not SERIF_RE.search(sp.get("font", "")):
                    sans += n
                else:
                    serif += n
    return "serif" if serif > sans else "sans"


def build_meta(q: MSQ, layout: str, font: str, rects: list) -> dict:
    first = q.segs[0].block
    x0 = rects[0][0]
    headers = [header_name(h[2]) for h in first.headers]
    headers = [h if 0 < len(h) <= 28 else ("Answer" if i == 0 else h[:28]) for i, h in enumerate(headers)]
    segments = []
    for sg, rc in zip(q.segs, rects):
        rows = []
        for i in range(sg.i0, sg.i1 + 1):
            r = sg.block.rows[i]
            if r.kind != "body":
                continue
            rows.append({"label": r.part if r.part else "", "y0": round(r.y0 - rc[1], 1), "y1": round(r.y1 - rc[1], 1)})
        if rows:
            rows[0]["y0"] = 0 if rows[0]["y0"] <= PAD + 0.1 else rows[0]["y0"]
        seg = {"w": round(rc[2] - rc[0], 1), "h": round(rc[3] - rc[1], 1), "rows": rows}
        own = [round(c - rc[0], 1) for c in sg.block.cols[1:]]
        if not _same_cols(own, [round(c - rects[0][0], 1) for c in first.cols[1:]], COL_TOL):
            seg["cols"] = [round(c - rc[0], 1) for c in sg.block.cols[1:]]      # this page's own rules
        segments.append(seg)
    cols = [round(c - rects[0][0], 1) for c in first.cols[1:]]
    return {"v": 1, "layout": layout, "font": font, "headers": headers, "cols": cols, "segments": segments}


def make_pdf(src, q: MSQ, rects: list) -> bytes:
    """One vector page per segment, size = segment size."""
    return build_pdf(src, [[(sg.block.page, rc, 1.0)] for sg, rc in zip(q.segs, rects)])


def normal_heights(doc) -> None:
    """Some fonts for formulas (Cambria Math) claim that their letters are many lines high. Text is removed by that height: wiping
    what stands above a crop would take letters inside it along. Nothing is drawn from these two numbers, so they are set to
    the height of ordinary letters."""
    import struct
    for x in range(1, doc.xref_length()):
        o = doc.xref_object(x, compressed=True)
        for m in re.finditer(r"/FontFile[23] (\d+) 0 R", o):
            ff = int(m.group(1))
            raw = doc.xref_stream(ff)
            if not raw or raw[:4] not in (b"\x00\x01\x00\x00", b"true", b"OTTO"):
                continue
            tables = {raw[12 + 16 * i:16 + 16 * i]: struct.unpack(">II", raw[20 + 16 * i:28 + 16 * i])
                      for i in range(struct.unpack(">H", raw[4:6])[0]) if len(raw) >= 28 + 16 * i}
            if b"hhea" not in tables or b"head" not in tables:
                continue
            em = struct.unpack(">H", raw[tables[b"head"][0] + 18:tables[b"head"][0] + 20])[0] or 1000
            at = tables[b"hhea"][0] + 4
            up, down = struct.unpack(">hh", raw[at:at + 4])
            if up > 1.5 * em or down < -0.8 * em:
                doc.update_stream(ff, raw[:at] + struct.pack(">hh", min(up, round(0.95 * em)), max(down, round(-0.25 * em))) + raw[at + 4:])


def _stamps(page) -> list:
    """Where the site's stamp stands on the page."""
    return [pymupdf.Rect(w[:4]) for w in page.get_text("words") if STAMP.search(w[4])]


def letters_inside(page, rects: list) -> int:
    """How many printed letters stand (with their foot) inside the rectangles, the site's stamp not counted."""
    stamps = _stamps(page)
    n = 0
    for span in page.get_texttrace():
        for c in span["chars"]:
            if c[0] > 32 and any(r[0] <= c[2][0] <= r[2] and r[1] <= c[2][1] <= r[3] for r in rects) \
                    and not any(r.x0 <= c[2][0] <= r.x1 and r.y0 <= c[2][1] <= r.y1 for r in stamps):
                n += 1
    return n


def wipe_outside(pg, rects: list, text: bool = True) -> None:
    """Removes what stands outside the rectangles of a page: pictures, small drawings and (unless text is False) letters. The
    site's stamp goes in any case, wherever it sits."""
    W, H = pg.rect.width, pg.rect.height
    stamps = _stamps(pg)
    for r in stamps:
        pg.add_redact_annot(r, fill=False)
    if stamps and not text:
        pg.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_NONE, graphics=pymupdf.PDF_REDACT_LINE_ART_NONE, text=pymupdf.PDF_REDACT_TEXT_REMOVE)
    y = 0.0
    strips_here = sorted(rects, key=lambda r: r[1])
    for k, (x0, y0, x1, y1) in enumerate(strips_here):
        def side(other, edge: float, out: float) -> float:
            """Where the wiped margin beside this strip ends. Next to a strip that reaches further left or right it stops short,
            or the first letters of that strip's line would go too (the clip hides what stays in the margin)."""
            near = other is not None and min(abs(other[1] - y1), abs(y0 - other[3])) <= 2 * GAP
            return edge - 2.5 * out if near and (abs(other[0] - x0) > 1 or abs(other[2] - x1) > 1) else edge + GAP * out
        ya = side(strips_here[k - 1] if k else None, y0, -1)
        yb = side(strips_here[k + 1] if k + 1 < len(strips_here) else None, y1, 1)
        for r in ((0, y, W, y0 - GAP), (0, ya, x0 - GAP, yb), (x1 + GAP, ya, W, yb)):
            if r[2] - r[0] > 0.5 and r[3] - r[1] > 0.5:
                pg.add_redact_annot(pymupdf.Rect(*r), fill=False)
        y = max(y, y1 + GAP)
    if H - y > 0.5:
        pg.add_redact_annot(pymupdf.Rect(0, y, W, H), fill=False)
    pg.apply_redactions(images=pymupdf.PDF_REDACT_IMAGE_PIXELS, graphics=pymupdf.PDF_REDACT_LINE_ART_REMOVE_IF_COVERED,
                        text=pymupdf.PDF_REDACT_TEXT_REMOVE if text else pymupdf.PDF_REDACT_TEXT_NONE)


def build_pdf(src, pages: list) -> bytes:
    """The crop file. pages: for every page of the crop its strips [(source page, rect, scale)], stacked top to bottom without
    a gap. Content outside the strips is removed (text, small graphics, pictures) and fonts are subset, so the file holds only
    what is shown."""
    used: dict = collections.defaultdict(list)
    for strips in pages:
        for pno, rc, _ in strips:
            used[pno].append(rc)
    order = sorted(used)
    tmp = pymupdf.open()                                   # one working copy for all pages: what they share is stored once
    for i, pno in enumerate(order):
        tmp.insert_pdf(src, from_page=pno, to_page=pno, links=0, annots=0, widgets=0, final=i == len(order) - 1)
    normal_heights(tmp)
    for i, pno in enumerate(order):
        pin_pens(tmp, tmp[i])
        before = letters_inside(tmp[i], used[pno])
        wipe_outside(tmp[i], used[pno])
        if letters_inside(tmp[i], used[pno]) < before:      # a letter inside went along: this page keeps all its text, hidden
            tmp.delete_page(i)                              # outside the crop, rather than lose any of the scheme
            tmp.insert_pdf(src, from_page=pno, to_page=pno, start_at=i, links=0, annots=0, widgets=0)
            pin_pens(tmp, tmp[i])
            wipe_outside(tmp[i], used[pno], text=False)
    out = pymupdf.open()
    for strips in pages:
        size = [(round((rc[2] - rc[0]) * k, 2), round((rc[3] - rc[1]) * k, 2)) for _, rc, k in strips]
        newp = out.new_page(width=max(w for w, _ in size), height=round(sum(h for _, h in size), 2))
        y = 0.0
        for (pno, rc, _), (w, h) in zip(strips, size):
            newp.show_pdf_page(pymupdf.Rect(0, y, w, y + h), tmp, order.index(pno), clip=pymupdf.Rect(*rc))
            y += h
    tmp.close()
    try:
        out.subset_fonts()
    except Exception:  # noqa: BLE001  (fonts that cannot be subset stay whole)
        pass
    dehint_fonts(out)
    slim_images(out)
    tidy_drawings(out)
    out.set_metadata({})
    data = out.tobytes(garbage=4, deflate=True, deflate_fonts=True, use_objstms=1)
    out.close()
    return data


COMMAND = re.compile(rb"\((?:\\.|[^\\()]|\((?:\\.|[^\\()])*\))*\)|<<|>>|<[0-9A-Fa-f\s]*>|%[^\r\n]*|/[^\s/<>\[\]()]*|[-+]?[\d.]+|[A-Za-z'\"]"
                     rb"[A-Za-z0-9*'\"]*|[\[\]]", re.S)


def pin_pens(doc, page) -> None:
    """Letters drawn with a pen (stroked: the pieces of tall brackets in formulas) keep their pen width. Removing text from a page
    rewrites its drawing commands, and the PDF library then forgets the width set for such letters: they come out as black
    blobs. Written as a graphics state ("/PwPen0 gs") it survives."""
    streams = [(page.xref, page.read_contents(), 1.0)]
    streams += [(x[0], doc.xref_stream(x[0]) or b"", None) for x in page.get_xobjects() if doc.xref_get_key(x[0], "Subtype")[1] == "/Form"]
    done = set()
    for owner, s, pen in streams:
        if owner in done or not re.search(rb"[12]\s+Tr\b", s) or re.search(rb"\bBI\b.*\bID\b", s, re.S):
            continue
        done.add(owner)
        pens, stack, out, last, num = [], [], [], 0, None
        for m in COMMAND.finditer(s):
            t = m.group(0)
            if t[:1] in b"-+.0123456789":
                num = (m.start(), t)
            elif t == b"w" and num:
                pen = float(num[1])
            elif t == b"q":
                stack.append(pen)
            elif t == b"Q" and stack:
                pen = stack.pop()
            elif t == b"Tr" and num and num[1] in (b"1", b"2") and pen is not None:
                if pen not in pens:
                    pens.append(pen)
                out += [s[last:num[0]], b"/PwPen%d gs " % pens.index(pen)]
                last = num[0]
        if not pens:
            continue
        new = b"".join(out) + s[last:]
        if owner == page.xref:
            first = page.get_contents()[0]
            doc.update_stream(first, new)
            page.set_contents(first)
        else:
            doc.update_stream(owner, new)
        for i, v in enumerate(pens):
            x, path = owner, "Resources/"
            k = doc.xref_get_key(x, "Resources")
            if k[0] == "xref":
                x, path = int(k[1].split()[0]), ""
            g = doc.xref_get_key(x, path + "ExtGState")
            if g[0] == "xref":
                x, path = int(g[1].split()[0]), ""
            else:
                path += "ExtGState/"
            doc.xref_set_key(x, f"{path}PwPen{i}", f"<</LW {v:g}>>")


SAME_LOOK = 2.0             # mean difference per pixel (0..255) that nobody can see
PICTURE_DPI = 220           # a picture printed finer than this is brought down to it (screens and printers show no more)


def slim_images(doc) -> None:
    """Stores the pictures of a crop the way they are instead of the way they came: a black and white drawing as grey or as a
    palette instead of three colour bytes per point, a photo that the cutting turned into raw points as a JPEG again. A
    picture is only replaced when the new one is at least 15% smaller and looks the same (SAME_LOOK). Needs numpy; without it
    the pictures stay as they are."""
    try:
        import numpy as np
    except ImportError:
        return
    shown: dict = {}
    for page in doc:
        for it in page.get_image_info(xrefs=True):
            x, bb = it.get("xref", 0), it["bbox"]
            if x and bb[2] > bb[0]:
                shown[x] = max(shown.get(x, 0.0), bb[2] - bb[0])
    for x, wide in shown.items():
        try:
            _slim_image(doc, x, wide, np)
        except Exception:  # noqa: BLE001  (a picture we cannot rewrite stays as it is)
            continue


def _slim_image(doc, x: int, wide: float, np) -> None:
    import zlib
    size = len(doc.xref_stream_raw(x))
    if size < 2500 or doc.xref_get_key(x, "ImageMask")[1] == "true" or doc.xref_get_key(x, "Mask")[0] != "null" \
            or doc.xref_get_key(x, "Decode")[0] != "null":
        return
    pm = pymupdf.Pixmap(doc, x)
    if pm.colorspace is None or pm.alpha:
        return
    if pm.n not in (1, 3):
        pm = pymupdf.Pixmap(pymupdf.csRGB, pm)
    masked = doc.xref_get_key(x, "SMask")[0] == "xref"
    if not masked and pm.width / (wide / 72) > PICTURE_DPI * 1.2:          # a soft mask has its own points: leave those alone
        k = PICTURE_DPI / (pm.width / (wide / 72))
        pm = pymupdf.Pixmap(pm, max(1, round(pm.width * k)), max(1, round(pm.height * k)), None)
    w, h = pm.width, pm.height
    a = np.frombuffer(pm.samples, dtype=np.uint8).reshape(h, pm.stride)[:, :w * pm.n].reshape(h, w, pm.n).astype(np.int16)
    if pm.n == 3 and int((a.max(2) - a.min(2)).max()) <= 14:               # no colour in it
        a = a.mean(2, keepdims=True).round().astype(np.int16)
    n = a.shape[2]
    best = None                                       # (bytes, colour space, bits, filter, parms, height, width)

    def offer(data: bytes, space: str, bits: int, flt: str, parms: str) -> None:
        nonlocal best
        if best is None or len(data) < len(best[0]):
            best = (data, space, bits, flt, parms)

    def packed(idx, bits: int) -> bytes:
        if bits == 8:
            return zlib.compress(idx.astype(np.uint8).tobytes(), 9)
        per = 8 // bits
        pad = np.zeros((h, -w % per), dtype=np.uint8)
        row = np.concatenate([idx.astype(np.uint8), pad], axis=1).reshape(h, -1, per)
        out = np.zeros(row.shape[:2], dtype=np.uint8)
        for i in range(per):
            out |= row[:, :, i] << (8 - bits * (i + 1))
        return zlib.compress(out.tobytes(), 9)

    def predicted() -> bytes:                          # PNG rows: every row with the filter that leaves the least
        rows = a.reshape(h, w * n)
        left = np.concatenate([np.zeros((h, n), np.int16), rows[:, :-n]], axis=1)
        up = np.concatenate([np.zeros((1, w * n), np.int16), rows[:-1]], axis=0)
        cands = [rows, rows - left, rows - up, rows - (left + up) // 2]
        cost = np.stack([np.minimum(c % 256, 256 - c % 256).sum(1) for c in cands])
        pick = cost.argmin(0)
        out = np.empty((h, 1 + w * n), np.uint8)
        out[:, 0] = pick
        for i, c in enumerate(cands):
            out[pick == i, 1:] = (c[pick == i] % 256).astype(np.uint8)
        return zlib.compress(out.tobytes(), 9)

    flat = a.reshape(-1, n)
    key = flat[:, 0].astype(np.int32) if n == 1 else (flat[:, 0].astype(np.int32) << 16) | (flat[:, 1].astype(np.int32) << 8) | flat[:, 2]
    colours, idx = np.unique(key, return_inverse=True)
    base = "/DeviceGray" if n == 1 else "/DeviceRGB"
    if len(colours) > 16:                              # a drawing with soft edges needs no more than 16 greys / 5 bits a colour
        q = (np.round(flat / 255 * (15 if n == 1 else 31)) * 255 / (15 if n == 1 else 31)).round().astype(np.int32)
        k2 = q[:, 0] if n == 1 else (q[:, 0] << 16) | (q[:, 1] << 8) | q[:, 2]
        c2, i2 = np.unique(k2, return_inverse=True)
        far = float(np.abs(q - flat).mean())
        if len(c2) <= 256 and far <= SAME_LOOK and float((np.abs(flat - np.round(flat / 255) * 255) < 24).mean()) > 0.6:
            colours, idx = c2, i2                      # mostly flat areas: a drawing, no photo
    if len(colours) <= 256:
        bits = 1 if len(colours) <= 2 else 2 if len(colours) <= 4 else 4 if len(colours) <= 16 else 8
        table = "".join(f"{int(c):02x}" if n == 1 else f"{int(c):06x}" for c in colours)
        offer(packed(idx.reshape(h, w), bits), f"[/Indexed {base} {len(colours) - 1} <{table}>]", bits, "/FlateDecode", "null")
    offer(predicted(), base, 8, "/FlateDecode", f"<</Predictor 15/Colors {n}/BitsPerComponent 8/Columns {w}>>")
    if len(best[0]) > 6000:                            # still big: a photo or a scan
        src = pymupdf.Pixmap(pymupdf.csGRAY if n == 1 else pymupdf.csRGB, w, h, a.astype(np.uint8).tobytes(), False)
        jpg = src.tobytes("jpeg", jpg_quality=82)
        if len(jpg) < 0.7 * len(best[0]):
            back = pymupdf.Pixmap(jpg)
            b = np.frombuffer(back.samples, dtype=np.uint8).reshape(h, back.stride)[:, :w * back.n].reshape(h, w, back.n).astype(np.int16)
            if b.shape == a.shape and float(np.abs(b - a).mean()) <= 2 * SAME_LOOK:
                offer(jpg, base, 8, "/DCTDecode", "null")
    data, space, bits, flt, parms = best
    if len(data) > 0.85 * size:
        return
    doc.update_stream(x, data, compress=False)
    for k, v in (("Width", str(w)), ("Height", str(h)), ("ColorSpace", space), ("BitsPerComponent", str(bits)), ("Filter", flt),
                 ("DecodeParms", parms), ("Interpolate", "null"), ("Intent", "null"), ("Metadata", "null")):
        doc.xref_set_key(x, k, v)


def _font_programs(doc) -> dict:
    """{xref of an embedded TrueType program: name of its font}. Found from the descriptors, wherever they are written: as objects of
    their own, or inline in the resources of a drawing inside the page."""
    out: dict = {}
    for x in range(1, doc.xref_length()):
        o = doc.xref_object(x, compressed=True)
        if "/FontFile2" not in o:
            continue
        for part in re.split(r"(?=/FontDescriptor\b)", o):
            m = re.search(r"/FontFile2 (\d+) 0 R", part)
            name = re.search(r"/FontName\s*/([^\s/<>\[\]()]+)", part)
            if m:
                out[int(m.group(1))] = name.group(1) if name else ""
    return out


def _used_glyphs(doc) -> dict:
    """{font name without its subset prefix: glyph numbers that are drawn}"""
    used: dict = collections.defaultdict(set)
    for page in doc:
        for span in page.get_texttrace():
            used[span["font"].split("+")[-1]].update(c[1] for c in span["chars"])
    return used


def dehint_fonts(doc) -> None:
    """Shrinks embedded TrueType programs: glyph instructions, the hinting/name tables and glyphs that are never drawn go (the
    outlines, widths and character map of what is shown stay as they are, so the PDF still points to the right shapes)."""
    import logging
    from fontTools.ttLib import TTFont
    from fontTools.ttLib.tables import ttProgram
    from fontTools.ttLib.tables._g_l_y_f import Glyph
    logging.getLogger("fontTools").setLevel(logging.ERROR)          # odd dates in old fonts are not our business
    used = _used_glyphs(doc)
    for ff, font_name in _font_programs(doc).items():
        try:
            raw = doc.xref_stream(ff)
            font = TTFont(io.BytesIO(raw))
            if "glyf" not in font:
                continue
            glyf, order = font["glyf"], font.getGlyphOrder()
            drawn = used.get(font_name.split("+")[-1])
            keep = None
            if drawn:
                keep = {order[i] for i in drawn if i < len(order)} | {order[0]}
                for name in list(keep):                  # letters put together from others need their pieces
                    keep |= set(glyf[name].getComponentNames(glyf))
            for name in order:
                if keep is not None and name not in keep:
                    glyf[name] = Glyph()
                    if "hmtx" in font:
                        font["hmtx"][name] = (0, 0)
                elif hasattr(glyf[name], "program"):
                    glyf[name].program = ttProgram.Program()
                    glyf[name].program.fromBytecode(b"")
            for tag in ("cvt ", "fpgm", "prep", "name", "gasp", "hdmx", "LTSH", "VDMX", "DSIG", "kern", "GDEF",
                        "GPOS", "GSUB"):
                if tag in font:
                    del font[tag]
            if "post" in font:
                font["post"].formatType = 3.0
            out = io.BytesIO()
            font.save(out)
            nb = out.getvalue()
            if len(nb) < len(raw):
                doc.update_stream(ff, nb)
                doc.xref_set_key(ff, "Length1", str(len(nb)))
        except Exception:  # noqa: BLE001  (a font we cannot rewrite stays as it is)
            continue


DRAWING_TOKEN = re.compile(rb"\((?:\\.|[^\\()]|\((?:\\.|[^\\()])*\))*\)|<[0-9A-Fa-f\s]*>|\[|\]|-?\d*\.\d+|%[^\r\n]*", re.S)
EMPTY_CLIP = re.compile(rb"(?<![^\s])q\s+(?:-?[\d.]+\s+){4}re\s+W\*?\s+n\s+Q(?=\s)")


def tidy_drawing(s: bytes) -> bytes:
    """The drawing commands of a page without float noise: cutting a page rewrites a letter distance of 4 as 3.9999037. Distances
    between letters (inside [...]) are thousandths of the letter size, whole numbers are plenty; positions keep a thousandth
    of a point. Clips with nothing drawn in them go."""
    depth = 0

    def one(m) -> bytes:
        nonlocal depth
        t = m.group(0)
        c = t[:1]
        if c in b"(<%":
            return t
        if c == b"[":
            depth += 1
            return t
        if c == b"]":
            depth = max(0, depth - 1)
            return t
        v = float(t)
        if depth:
            return b"%d" % round(v) if abs(v) >= 0.5 else b"0"
        if abs(v) >= 1:
            out = b"%.3f" % v
        else:
            out = b"%.6f" % v                          # scales and colours are small numbers that matter
        return out.rstrip(b"0").rstrip(b".") or b"0"

    return EMPTY_CLIP.sub(b"", DRAWING_TOKEN.sub(one, s))


def tidy_drawings(doc) -> None:
    for x in range(1, doc.xref_length()):
        if doc.xref_get_key(x, "Subtype")[1] != "/Form" or not doc.xref_is_stream(x):
            continue
        s = doc.xref_stream(x)
        if s is None or re.search(rb"\bBI\b.*\bID\b", s, re.S):                   # a picture inside the commands: bytes, not numbers
            continue
        t = tidy_drawing(s)
        if len(t) < len(s):
            doc.update_stream(x, t)


# ================================================================= 5. does the scheme belong to the question?

TOP_RE = re.compile(r"^(\([a-z]{1,5}\))")


def _top(label: str) -> str:
    m = TOP_RE.match(label or "")
    return m.group(1) if m else ""


def db_parts(question: dict) -> dict:
    """{label: marks} of the question's parts that carry marks; label without the question number."""
    out: dict = {}
    for p in question.get("question_parts") or []:
        if p.get("marks") is None:
            continue
        lab = re.sub(r"^\s*\d+", "", p.get("display_label") or "").replace(" ", "").lower()
        out[lab] = out.get(lab, 0) + int(p["marks"])
    return out


def verify(q: MSQ, db_q: dict) -> tuple:
    """-> (ok, reason). Accept only when the scheme's part labels and marks agree with the database. The marks column is
    read two ways (part totals, or every row's own marks added up); either way every part must agree."""
    ok, why = _verify(q, db_q, False)
    if ok:
        return ok, why
    if why.startswith("marks") or why.startswith("part labels"):
        for rowwise, count_c, how in ((True, False, "row marks"), (False, True, "with C marks"), (True, True, "row marks with C marks")):
            ok2, why2 = _verify(q, db_q, rowwise, count_c)
            if ok2:
                return True, f"{why2} ({how})"
    return ok, why


def _verify(q: MSQ, db_q: dict, rowwise: bool, count_c: bool = False) -> tuple:
    if q.flags:
        return False, "; ".join(sorted(q.flags))
    total = db_q.get("total_marks")
    if not total:
        return False, "question has no total marks in the database"
    groups = q.groups(rowwise, count_c)
    ms: dict = {}
    for part, m in groups:
        ms[part] = ms.get(part, 0) + m
    if len(ms) > 1 and ms.get("") == 0:
        ms.pop("")
    ms_total = sum(ms.values())
    if ms_total == 0:
        return False, "no marks found in the mark scheme rows"
    declared = q.declared_total()
    if declared is not None and declared != total:
        return False, f"marks differ (scheme total {declared}, question {total})"
    if ms_total != total:
        return False, f"marks differ (scheme {ms_total}, question {total})"
    d = db_parts(db_q)
    if not d:
        d = {"": total}
    if sum(d.values()) != total:
        return False, "question parts do not add up to the question total"
    d_top, m_top = collections.Counter(), collections.Counter()
    for k, v in d.items():
        d_top[_top(k)] += v
    for k, v in ms.items():
        m_top[_top(k)] += v
    if set(d_top) != set(m_top):
        return False, f"part labels differ (scheme {sorted(m_top)}, question {sorted(d_top)})"
    for k in d_top:
        if d_top[k] != m_top[k]:
            return False, f"marks of part {k or 'whole'} differ (scheme {m_top[k]}, question {d_top[k]})"
    shared = set(d) & set(ms)
    if any(d[k] != ms[k] for k in shared):
        return False, "marks of a sub-part differ"
    return True, "ok" if set(d) == set(ms) else "ok (sub-part labels grouped differently)"


HEADER_TAIL = re.compile(r"(indicative content|answer|answers|marks?|guidance|additional guidance|notes|partial marks?|"
                         r"mark scheme|scheme|working|comments?|accept|reject|ignore)\s*$", re.I)


def header_name(t: str) -> str:
    """Name of a column from its header cell. Some schemes print the question's own text in the header row
    ("Which one of the following ... Answer"): only the printed column name at the end is kept."""
    t = re.sub(r"\s+", " ", t or "").strip()
    m = HEADER_TAIL.search(t)
    if m and len(t) > len(m.group(1)) + 2:
        return m.group(1)[:1].upper() + m.group(1)[1:]
    return t


def _norm_header(t: str) -> str:
    n = re.sub(r"[^a-z]", "", header_name(t).lower())
    return "answer" if n in ("answers", "indicativecontent", "scheme", "markscheme", "workings") else n


def columns_problem(q: MSQ) -> str | None:
    """The pages of one question may use different column positions (each page's picture carries its own rules, the
    meta records them), but they must still be the same columns: same count, same names."""
    first = q.segs[0].block
    names = [_norm_header(h[2]) for h in first.headers]
    for sg in q.segs[1:]:
        b = sg.block
        if len(b.cols) != len(first.cols):
            return "columns differ between pages (number of columns)"
        if [_norm_header(h[2]) for h in b.headers] != names:
            return "columns differ between pages (names)"
    return None


def check_geometry(q: MSQ, rects: list) -> str | None:
    if not q.segs or len(q.segs) > 12:
        return "no rows" if not q.segs else "more than 12 pages"
    for rc in rects:
        if rc[3] - rc[1] < 12 or rc[2] - rc[0] < 80:
            return "crop too small"
        if rc[3] - rc[1] > 840:
            return "crop taller than a page"
    return None


# ================================================================= 6. one paper

def process_paper(ms_path: str | None, db_questions: list, board: str, types: dict,
                  max_bytes: int = MAX_CROP_BYTES, paper: list | None = None) -> dict:
    """-> {"accepted": [{db, q, pdf, meta, rects, bbox}], "skipped": [(db_question, reason)], "info": {...}}.
    paper: every question of the paper in the database (not only the ones to cut), for the check whether this file is the scheme
    of this paper at all."""
    accepted, skipped = [], []
    todo = [d for d in db_questions if types.get(d.get("primary_type_id")) != "multiple_choice"]
    n_mcq = len(db_questions) - len(todo)
    if not ms_path:
        return {"accepted": [], "skipped": [(d, "no mark scheme file for this paper") for d in todo], "info": {}, "n_mcq": n_mcq}
    try:
        qs, info = parse_doc(ms_path)
    except Exception as e:  # noqa: BLE001
        return {"accepted": [], "skipped": [(d, f"mark scheme unreadable ({type(e).__name__})") for d in todo], "info": {}, "n_mcq": n_mcq}
    if info.get("garbled"):
        return {"accepted": [], "skipped": [(d, "mark scheme text layer unreadable") for d in todo], "info": info, "n_mcq": n_mcq}
    src = pymupdf.open(ms_path)
    layout = "cambridge" if board == "Cambridge" else "edexcel"
    second = None                                       # the region reader, started for the first question this reader turns down
    try:
        for d in todo:
            acc, why = _cut_rows(src, qs, info, d, layout, max_bytes)
            if acc is None:
                if second is None:
                    from ms_regions import Reader
                    second = Reader(ms_path, paper or db_questions)
                acc, why = second.cut(src, d, layout, max_bytes, why)
            if acc is None:
                skipped.append((d, why))
            else:
                accepted.append(acc)
    finally:
        src.close()
    return {"accepted": accepted, "skipped": skipped, "info": info, "n_mcq": n_mcq}


def question_no(d: dict) -> int:
    return int(re.sub(r"\D", "", d.get("question_number") or "") or 0)


def _cut_rows(src, qs: dict, info: dict, d: dict, layout: str, max_bytes: int) -> tuple:
    """The first reader: one question as the rows of equal tables. -> (accepted entry, "") or (None, reason)."""
    q = qs.get(question_no(d))
    if q is None:
        return None, "question not found in a ruled mark-scheme table" if info["blocks"] else "no ruled table in the mark scheme"
    ok, why = verify(q, d)
    if not ok:
        return None, why
    rects = [seg_rect(s) for s in q.segs]
    problem = check_geometry(q, rects) or columns_problem(q)
    if problem:
        return None, problem
    try:
        pdf = make_pdf(src, q, rects)
    except Exception as e:  # noqa: BLE001
        return None, f"could not cut the pages ({type(e).__name__})"
    if len(pdf) > max_bytes:
        return None, f"crop too large ({len(pdf) // 1000} KB)"
    font = detect_font(src[q.segs[0].block.page], rects[0])
    return {"db": d, "q": q, "pdf": pdf, "meta": build_meta(q, layout, font, rects), "rects": rects, "why": why,
            "page": q.segs[0].block.page + 1}, ""


# ================================================================= 7. database, state, the run

DEFAULTS = {
    "manifest": f"{SCRATCH}/corpus/manifest_all.json",
    "env": f"{SCRATCH}/sb/env.sh",
    "secrets": f"{SCRATCH}/sb/secrets.env",
    "ingest_state": f"{SCRATCH}/ingest/state.jsonl",           # read only: which papers are in the bank
    "state": f"{SCRATCH}/ingest/ms_crops/state.jsonl",         # our own
    "pdf_dir": f"{SCRATCH}/ingest/ms_crops/pdf",
}


def now() -> str:
    import datetime as dt
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def reason_class(r: str) -> str:
    r = re.sub(r"\(.*?\)", "", r)
    r = re.sub(r"\d+", "#", r)
    return re.sub(r"\s+", " ", r).strip()


def read_jsonl(path: str) -> dict:
    out: dict = {}
    if os.path.exists(path):
        with open(path) as f:
            for ln in f:
                try:
                    r = json.loads(ln)
                    out[r["key"]] = r
                except (ValueError, KeyError):
                    pass
    return out


class Db:
    def __init__(self, env: str, secrets: str):
        from sbclient import Supabase
        self.sb = Supabase(env, secrets)

    def get(self, path: str, extra: dict | None = None):
        r = self.sb._request_simple("GET", f"{self.sb.url}/rest/v1/{path}", "get " + path.split("?")[0], extra=extra or {})
        return r

    def get_json(self, path: str):
        r = self.get(path)
        if r.status_code >= 300:
            raise RuntimeError(f"{path.split('?')[0]}: HTTP {r.status_code} {r.text[:200]}")
        return r.json()

    def types(self) -> dict:
        return {r["id"]: r["slug"] for r in self.get_json("question_types?select=id,slug")}

    def paper_questions(self, pid: str) -> list:
        return self.get_json(
            f"questions?exam_paper_id=eq.{pid}&select=id,question_number,sort_order,total_marks,status,primary_type_id,"
            f"question_parts(display_label,marks,sort_order),question_assets(id,kind,storage_path)&order=sort_order&limit=500")

    def papers_missing_crops(self, types: dict) -> set:
        """exam_paper_id of every paper with an approved, non multiple choice question that has no crop yet."""
        out: set = set()
        offset = 0
        while True:
            rows = self.get_json("questions?status=eq.approved&select=exam_paper_id,primary_type_id,question_assets(id)"
                                 f"&question_assets.kind=eq.{KIND}&order=id&limit=1000&offset={offset}")
            out |= {r["exam_paper_id"] for r in rows
                    if not r["question_assets"] and types.get(r["primary_type_id"]) != "multiple_choice"}
            if len(rows) < 1000:
                return out
            offset += 1000

    def ms_document(self, pid: str):
        rows = self.get_json(f"source_documents?exam_paper_id=eq.{pid}&kind=eq.mark_scheme&select=id&limit=1")
        return rows[0]["id"] if rows else None

    def enum_ready(self) -> bool:
        r = self.get(f"question_assets?kind=eq.{KIND}&select=id&limit=1")
        if r.status_code == 200:
            return True
        if r.status_code == 400 and "22P02" in r.text:
            return False
        raise RuntimeError(f"cannot tell whether the {KIND} asset kind exists: HTTP {r.status_code} {r.text[:200]}")

    def storage_bytes(self) -> int:
        o = self.sb.rpc("admin_overview", {})
        if isinstance(o, list):
            o = o[0] if o else {}

        def find(d, k):
            if isinstance(d, dict):
                if k in d:
                    return d[k]
                for v in d.values():
                    r = find(v, k)
                    if r is not None:
                        return r
            return None
        return int(find(o, "storage_bytes") or 0)

    def attach(self, rows: list) -> None:
        r = self.sb._request_simple("POST", f"{self.sb.url}/rest/v1/question_assets", "insert question_assets",
                                    data=json.dumps(rows), ctype="application/json", extra={"Prefer": "return=minimal"})
        if r.status_code >= 300:
            raise RuntimeError(f"insert question_assets: HTTP {r.status_code} {r.text[:300]}")

    def delete_assets(self, ids: list) -> None:
        for i in range(0, len(ids), 50):
            chunk = ids[i:i + 50]
            r = self.sb._request_simple("DELETE", f"{self.sb.url}/rest/v1/question_assets?id=in.({','.join(chunk)})",
                                        "delete question_assets", extra={"Prefer": "return=minimal"})
            if r.status_code >= 300:
                raise RuntimeError(f"delete question_assets: HTTP {r.status_code} {r.text[:200]}")


def asset_row(acc: dict, path: str, doc_id: str | None) -> dict:
    meta, pdf = acc["meta"], acc["pdf"]
    x0, y0, x1, y1 = acc["rects"][0]
    row = {"question_id": acc["db"]["id"], "kind": KIND, "storage_provider": "supabase", "storage_path": path,
           "mime_type": "application/pdf", "width": max(1, int(round(max(s["w"] for s in meta["segments"])))),
           "height": max(1, int(round(sum(s["h"] for s in meta["segments"])))),
           "alt_text": f"Mark scheme for question {acc['db']['question_number']} as printed",
           "page_number": acc["page"], "bbox": [round(x0, 2), round(y0, 2), round(x1, 2), round(y1, 2)],
           "sha256": hashlib.sha256(pdf).hexdigest(), "meta": meta}
    if doc_id:
        row["source_document_id"] = doc_id
    return row


def upload_accepted(db, acc: list, doc_id: str | None) -> list:
    """Uploads the crops, then swaps the question_assets rows (old mark-scheme crops of these questions out, new in).
    Anything uploaded is removed again when a later step fails. -> [{question_id, path, bytes}]."""
    uploaded, rows, assets = [], [], []
    try:
        for x in acc:
            p = f"qa/{uuid.uuid4()}/ms.pdf"
            db.sb.upload(BUCKET, p, x["pdf"], "application/pdf")
            uploaded.append(p)
            rows.append(asset_row(x, p, doc_id))
            assets.append({"question_id": x["db"]["id"], "path": p, "bytes": len(x["pdf"])})
        old = [a_["id"] for x in acc for a_ in (x["db"].get("question_assets") or []) if a_["kind"] == KIND]
        old_paths = [a_["storage_path"] for x in acc for a_ in (x["db"].get("question_assets") or []) if a_["kind"] == KIND]
        db.attach(rows)                 # new rows first: a failure leaves the old crops in place
        if old:
            db.delete_assets(old)
        if old_paths:
            db.sb.delete_objects(BUCKET, old_paths)
    except Exception:
        try:
            if uploaded:
                db.sb.delete_objects(BUCKET, uploaded)
        except Exception:  # noqa: BLE001
            pass
        raise
    return assets


def wanted(dbq: list, have: set, redo: bool, confirmed: frozenset = frozenset()) -> list:
    """The questions a run may cut: approved ones (needs_review rows are often merged or misnumbered, so their number
    cannot be trusted to point at the right scheme rows) and those whose number and marks were confirmed in the question
    paper itself (--confirmed), without a crop unless redo."""
    return [d for d in dbq if (d.get("status") == "approved" or d["id"] in confirmed) and (redo or d["id"] not in have)]


def paper_todo(jobs: list, state: dict, redo: bool, missing: bool) -> list:
    """missing: every paper again, except those where an earlier run of this kind already tried everything."""
    if redo:
        return list(jobs)
    if missing:
        return [j for j in jobs if state.get(j["key"], {}).get("pass") != CUT_PASS
                or state[j["key"]].get("status") != "done"]
    return [j for j in jobs if state.get(j["key"], {}).get("status") not in ("done", "dry")]


def pick_sample(jobs: list, n: int) -> list:
    """About n papers spread over every board/level/subject (round robin, newest first inside a group)."""
    groups: dict = collections.defaultdict(list)
    for j in sorted(jobs, key=lambda j: (-j["year"], j["key"])):
        groups[(j["board"], j["level"], j["subject"])].append(j)
    keys = sorted(groups)
    import random
    random.Random(7).shuffle(keys)
    out, i = [], 0
    while len(out) < n and any(groups[k] for k in keys):
        k = keys[i % len(keys)]
        if groups[k]:
            # alternate newest and older papers inside a group
            out.append(groups[k].pop(0 if (i // len(keys)) % 2 == 0 else -1))
        i += 1
    return out


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Cut mark-scheme rows out of the real mark schemes and attach them to questions.")
    ap.add_argument("cmd", choices=["plan", "run", "status"])
    ap.add_argument("--papers", nargs="*", help="job keys or key prefixes, e.g. 0580/2023 4PH1/ 9709/2024/May/Jun/1/2")
    ap.add_argument("--syllabus", nargs="*", help="syllabus codes")
    ap.add_argument("--sample", type=int, default=0, help="take about N papers spread over all boards, levels and subjects")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--dry-run", action="store_true", help="no upload, no insert: write crops, meta and results under --out")
    ap.add_argument("--out", default=None, help="folder for dry-run files (default <scratch>/ingest/ms_crops/dry)")
    ap.add_argument("--budget-mb", type=float, default=0, help="stop once this much crop data has been produced (all runs counted)")
    ap.add_argument("--reserve-mb", type=float, default=0, help="upload mode: also stop when storage would pass 850 MB minus this reserve")
    ap.add_argument("--max-kb", type=float, default=0, help="leave out crops bigger than this (long level tables), so the budget "
                    "covers more questions")
    ap.add_argument("--redo", action="store_true", help="redo papers already done; existing mark-scheme crops are replaced")
    ap.add_argument("--missing", action="store_true", help="go over every paper again for questions that still have no crop "
                    "(after the cutting rules improve); --budget-mb then counts this pass only")
    ap.add_argument("--confirmed", default=None, metavar="FILE",
                    help="JSON list of [question id, exam paper id]: also cut for these unchecked questions, and only do their papers "
                         "(tools/quality/confirm_numbers.py writes it). Use a --state of its own")
    ap.add_argument("--keep-pdfs", action="store_true", help="keep the downloaded mark schemes (default: kept in dry runs only)")
    ap.add_argument("--workers", type=int, default=2, help="downloads in flight (never more than 2)")
    ap.add_argument("--log-file", default=None)
    for k, v in DEFAULTS.items():
        ap.add_argument("--" + k.replace("_", "-"), default=v)
    a = ap.parse_args(argv)
    a.workers = max(1, min(2, a.workers))

    import manifest
    jobs, _ = manifest.build_jobs(a.manifest)
    ing = read_jsonl(a.ingest_state)
    drive = {k: r["job"] for k, r in ing.items() if r.get("job")}      # imported from the owner's Drive
    jobs = [j for j in jobs if j["key"] not in drive] + list(drive.values())
    jobs = [j for j in jobs if ing.get(j["key"], {}).get("status") == "ingested" and ing[j["key"]].get("exam_paper_id")]
    for j in jobs:
        j["exam_paper_id"] = ing[j["key"]]["exam_paper_id"]
    if a.syllabus:
        jobs = [j for j in jobs if j["syllabus"] in set(a.syllabus)]
    if a.papers:
        jobs = [j for j in jobs if any(j["key"] == o or j["key"].startswith(o) for o in a.papers)]
    confirmed: frozenset = frozenset()
    if a.confirmed:
        with open(a.confirmed) as f:
            pairs = json.load(f)
        confirmed = frozenset(q for q, _ in pairs)
        papers = {p for _, p in pairs}
        jobs = [j for j in jobs if j["exam_paper_id"] in papers]
    if a.sample:
        jobs = pick_sample(jobs, a.sample)

    out_dir = a.out or os.path.join(SCRATCH, "ingest", "ms_crops", "dry")
    state_path = os.path.join(out_dir, "state.jsonl") if a.dry_run else a.state
    state = read_jsonl(state_path)
    if a.cmd == "plan":
        c = collections.Counter((j["board"], j["level"], j["subject"]) for j in jobs)
        for k, v in sorted(c.items()):
            print(k, v)
        done = sum(1 for j in jobs if state.get(j["key"], {}).get("status") in ("done", "dry"))
        print(f"{len(jobs)} ingested papers in scope, {sum(1 for j in jobs if not j['ms'])} without a mark scheme file, {done} already done")
        return 0
    if a.cmd == "status":
        return print_summary(jobs, state)

    os.makedirs(os.path.dirname(state_path), exist_ok=True)
    os.makedirs(a.pdf_dir, exist_ok=True)
    logf = open(a.log_file, "a", buffering=1) if a.log_file else None

    def log(*x):
        line = time.strftime("%H:%M:%S ") + " ".join(str(i) for i in x)
        print(line, flush=True)
        if logf:
            logf.write(line + "\n")

    db = Db(a.env, a.secrets)
    if not a.dry_run:
        if not db.enum_ready():
            log(f"REFUSING TO RUN: the asset kind '{KIND}' does not exist in the database yet. "
                "Apply supabase/migrations/20261222000038_mark_scheme_crops.sql first (a dry run works without it).")
            return 3
    types = db.types()
    todo = paper_todo(jobs, state, a.redo, a.missing)
    if a.missing and not a.redo:
        lacking = db.papers_missing_crops(types)        # no download for a paper that has nothing left to cut
        todo = [j for j in todo if j["exam_paper_id"] in lacking]
    if a.limit:
        todo = todo[: a.limit]
    spent = sum(r.get("bytes", 0) for r in state.values() if not a.missing or r.get("pass") == CUT_PASS)
    budget = a.budget_mb * 1e6
    log(f"{len(todo)} papers to do of {len(jobs)} in scope; dry_run={a.dry_run}; crop bytes so far {spent / 1e6:.1f} MB"
        + (f"; budget {a.budget_mb} MB" if budget else ""))
    if not a.dry_run:
        sto = db.storage_bytes()
        log(f"storage now {sto / 1e6:.1f} MB (limit {STORAGE_LIMIT / 1e6:.0f}, reserve {a.reserve_mb} MB)")
        if sto >= STORAGE_LIMIT - a.reserve_mb * 1e6:
            log("storage budget already reached; nothing done")
            return 2

    from fetch import Fetcher, FetchError
    import concurrent.futures as cf
    fetcher = Fetcher(a.pdf_dir, log=lambda *x: None)

    def fetch(j):
        if not j["ms"]:
            return None, None
        try:
            if j["ms"].get("local"):
                return shutil.copyfile(j["ms"]["local"], os.path.join(a.pdf_dir, f"local-{uuid.uuid4().hex}.pdf")), None
            return fetcher.get(j["ms"]["url"]), None
        except (FetchError, OSError) as e:
            return None, f"download failed: {e}"

    totals = collections.Counter()
    pool = cf.ThreadPoolExecutor(max_workers=a.workers)
    window = a.workers * 3
    pending: collections.deque = collections.deque()
    it = iter(todo)
    last_check = 0
    stopped = False
    t0 = time.time()

    def fill():
        while len(pending) < window:
            j = next(it, None)
            if j is None:
                return
            pending.append((j, pool.submit(fetch, j)))
    fill()
    while pending:
        j, fut = pending.popleft()
        fill()
        path, err = fut.result()
        key = j["key"]
        rec = {"key": key, "exam_paper_id": j["exam_paper_id"], "board": j["board"], "level": j["level"],
               "subject": j["subject"], "syllabus": j["syllabus"], "ts": now()}
        try:
            cache = os.path.join(out_dir, "db", j["exam_paper_id"] + ".json")
            if a.dry_run and os.path.exists(cache):
                dbq = json.load(open(cache))
            else:
                dbq = db.paper_questions(j["exam_paper_id"])
                if a.dry_run:
                    os.makedirs(os.path.dirname(cache), exist_ok=True)
                    json.dump(dbq, open(cache, "w"))
            have = {d["id"] for d in dbq if any(x["kind"] == KIND for x in d.get("question_assets") or [])}
            res = process_paper(path, wanted(dbq, have, a.redo, confirmed), j["board"], types,
                                int(a.max_kb * 1000) if a.max_kb else MAX_CROP_BYTES, paper=dbq)
            if err:
                res["skipped"] = [(d, err) for d, _ in res["skipped"]]
            acc, sk = res["accepted"], res["skipped"]
            rec.update(questions=len(dbq), mcq=res["n_mcq"], already=len(have) if not a.redo else 0, accepted=len(acc),
                       skips=dict(collections.Counter(reason_class(r) for _, r in sk)),
                       bytes=sum(len(x["pdf"]) for x in acc), status="dry" if a.dry_run else "done")
            if a.missing:
                rec["pass"] = CUT_PASS
            assets = []
            safe = key.replace("/", "_")
            if a.dry_run:
                d_out = os.path.join(out_dir, "crops", safe)
                os.makedirs(d_out, exist_ok=True)
                for x in acc:
                    n = x["db"]["question_number"]
                    with open(os.path.join(d_out, f"q{n}.pdf"), "wb") as f:
                        f.write(x["pdf"])
                    with open(os.path.join(d_out, f"q{n}.json"), "w") as f:
                        json.dump(asset_row(x, f"qa/<uuid>/ms.pdf", None), f)
                rec["questions_detail"] = [{"n": x["db"]["question_number"], "bytes": len(x["pdf"]), "why": x["why"]} for x in acc] + \
                                          [{"n": d["question_number"], "skip": r} for d, r in sk]
            elif acc:
                assets = upload_accepted(db, acc, db.ms_document(j["exam_paper_id"]))
                rec["assets"] = assets
        except Exception as e:  # noqa: BLE001
            rec.update(status="failed", reason=f"{type(e).__name__}: {e}"[:300], bytes=0, accepted=0)
        finally:
            if path and not (a.dry_run or a.keep_pdfs):
                try:
                    os.remove(path)
                except OSError:
                    pass
        with open(state_path, "a") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        state[key] = rec
        totals[rec["status"]] += 1
        totals["accepted"] += rec.get("accepted", 0)
        totals["bytes"] += rec.get("bytes", 0)
        spent += rec.get("bytes", 0)
        log(f"[{sum(totals[s] for s in ('done', 'dry', 'failed'))}/{len(todo)}] {key} {rec['status']} "
            f"accepted {rec.get('accepted', 0)} of {rec.get('questions', 0) - rec.get('mcq', 0)} "
            f"{rec.get('bytes', 0) / 1000:.0f} KB {rec.get('reason', '')}")
        if budget and spent >= budget:
            log(f"budget of {a.budget_mb} MB reached: stopping")
            stopped = True
        if not a.dry_run and sum(totals[s] for s in ("done",)) - last_check >= 20:
            last_check = totals["done"]
            sto = db.storage_bytes()
            if sto >= STORAGE_LIMIT - a.reserve_mb * 1e6:
                log(f"storage {sto / 1e6:.1f} MB reached the limit: stopping")
                stopped = True
        if stopped:
            break
    pool.shutdown(wait=False, cancel_futures=True)
    log(f"finished in {(time.time() - t0) / 60:.1f} min: {dict(totals)}")
    print_summary(jobs, state)
    return 0


def print_summary(jobs: list, state: dict) -> int:
    by: dict = collections.defaultdict(collections.Counter)
    reasons: dict = collections.defaultdict(collections.Counter)
    sizes = []
    for j in jobs:
        r = state.get(j["key"])
        if not r or r.get("status") not in ("done", "dry"):
            continue
        g = (j["board"], j["level"], j["subject"])
        c = by[g]
        c["papers"] += 1
        c["accepted"] += r.get("accepted", 0)
        c["skipped"] += sum(r.get("skips", {}).values())
        c["mcq"] += r.get("mcq", 0)
        c["bytes"] += r.get("bytes", 0)
        for k, v in (r.get("skips") or {}).items():
            reasons[g][k] += v
        for d in r.get("questions_detail") or []:
            if "bytes" in d:
                sizes.append(d["bytes"])
    tot = collections.Counter()
    print(f"{'board':9} {'level':8} {'subject':26} papers  accepted skipped  rate  avg KB")
    for g, c in sorted(by.items()):
        n = c["accepted"] + c["skipped"]
        print(f"{g[0]:9} {g[1]:8} {g[2]:26} {c['papers']:5} {c['accepted']:9} {c['skipped']:7} {c['accepted'] / n * 100 if n else 0:4.0f}% "
              f"{c['bytes'] / c['accepted'] / 1000 if c['accepted'] else 0:6.1f}")
        tot.update(c)
    n = tot["accepted"] + tot["skipped"]
    if n:
        print(f"TOTAL {tot['papers']} papers: accepted {tot['accepted']} of {n} non-MCQ questions ({tot['accepted'] / n * 100:.0f}%), "
              f"{tot['bytes'] / 1e6:.1f} MB, average {tot['bytes'] / max(1, tot['accepted']) / 1000:.1f} KB")
    allr: collections.Counter = collections.Counter()
    for c in reasons.values():
        allr.update(c)
    for k, v in allr.most_common(25):
        print(f"   {v:5}  {k}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
