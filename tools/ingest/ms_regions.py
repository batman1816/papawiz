"""Second reader for mark schemes: the REGION of a question, for the layouts ms_crops.parse_doc cannot follow.

The first reader wants one table with the same columns from the first to the last row of a question, and the marks of its
rows must add up. Many real schemes are not like that: alternatives are listed (so the rows add up to more), notes that run
over the whole width follow in the same ruled table, every sub-part has a small table of its own with other columns, the
part letter stands in a second column, a table has no header row, an essay has a levels table instead of marks. This reader
only runs for questions the first one turned down, so nothing it accepts changes.

How it reads a page
  1. Each ruled table becomes BANDS: the strips between the rules that start at the table's left border. Which vertical
     rules run through a strip is decided per strip, so a strip across the whole width (notes, "N.B.", totals) is told apart
     from a row with a label cell, whatever the rest of the table looks like.
  2. Bands and the loose lines between the tables are put in reading order, over all pages.
  3. The question's region starts at the band whose label cell holds its number and ends at the printed total of the question
     (or, where the board prints none, before the next question's number). Nothing in between is left out, so a crop can
     never miss a page in the middle.

What makes it safe (`judge`)
  The printed question number says WHERE; the database must then agree with what is printed there: the question's total, the
  part letters in their order, and the marks of every part that can be read. One contradiction and the question is skipped.
  `paper_agrees` also looks at the paper as a whole: when the printed totals of the other questions don't fit this paper, the
  file is probably the scheme of another paper, and then nothing is accepted.
"""
from __future__ import annotations

import collections
import dataclasses
import re

import pymupdf

import ms_crops as C

# ================================================================= 1. bands

SAME_X = 4.0               # two vertical rules closer than this are the same column border
COVER = 0.75               # a vertical rule belongs to a band when it runs through this share of its height
MIN_LABEL = 12.0           # narrowest label column
PART_COL = 50.0            # widest extra column that holds only the part letters


@dataclasses.dataclass
class Item:
    """One printed label: a question number, a part letter or both ("2(b)(i)", "(ii)", "Alt (b)")."""
    y0: float
    y1: float
    q: int | None
    part: str              # as printed, with brackets: "(b)(i)"; the full path is filled in while reading ("(ii)" -> "(b)(ii)")
    alt: bool              # another method ("Alt", "Way 2", "OR"): its marks are not on top of the part's
    text: str


@dataclasses.dataclass
class Tok:
    """One entry of the marks column."""
    y: float
    kind: str              # credit ("M1", "A1ft") | num ("3", "(3)")
    value: int
    bracket: bool


@dataclasses.dataclass
class Head:
    """A table's header row (or, without one, what its columns look like)."""
    kind: str              # question | levels | notes | none
    cols: list             # borders left to right, cols[0] = the table's left border, cols[1] = right border of the label column
    names: list            # [(x0, x1, text)] of the columns after the label column
    marks: tuple | None    # (x0, x1) of the marks column
    band: "Band | None" = None


@dataclasses.dataclass
class Band:
    page: int
    table: int             # running number of the ruled table it belongs to
    x0: float
    y0: float
    x1: float
    y1: float
    cols: list             # the vertical rules that run through it
    words: list
    kind: str = "row"      # row | wide (no label cell: it runs across the label column) | head | levels | notes
    head: Head | None = None
    lx: float = 0.0        # right border of the label column
    items: list = dataclasses.field(default_factory=list)
    toks: list = dataclasses.field(default_factory=list)
    total: int | None = None          # "Total 5", "(5 marks)"
    total_q: int | None = None        # the question number inside "Total for Question 5 = 9 marks"
    sure: bool = True                 # False: "Total for question 7" (question 7 or 7 marks?)
    total_y: float = 0.0
    odd: str = ""                     # text in the label cell that is no label


@dataclasses.dataclass
class Loose:
    """A line of text outside every table."""
    page: int
    y0: float
    y1: float
    text: str
    total: int | None = None
    total_q: int | None = None
    sure: bool = True


def _lines(words: list, tol: float = 3.0) -> list:
    """Words grouped into printed lines (top to bottom), each from left to right."""
    out: list = []
    for w in sorted(words, key=lambda w: (w.cy, w.x0)):
        if out and abs(out[-1][0].cy - w.cy) <= tol:
            out[-1].append(w)
        else:
            out.append([w])
    return [sorted(ln, key=lambda w: w.x0) for ln in out]


def _text(words: list) -> str:
    return " ".join(w.text for ln in _lines(words) for w in ln)


def _tables(geo) -> list:
    """-> [(x0, y0, x1, y1, [(ya, yb, cols)])] top to bottom. Tables drawn inside a cell of another one are left out."""
    found = []
    for comp in C._components(geo):
        vs = [r for k, r in comp if k == "v"]
        hs = [r for k, r in comp if k == "h"]
        if len(vs) < 2 or not hs:
            continue
        x0, x1 = min(r.pos for r in vs), max(r.pos for r in vs)
        y0 = min([r.a for r in vs] + [r.pos for r in hs])
        y1 = max([r.b for r in vs] + [r.pos for r in hs])
        if x1 - x0 < 120 or y1 - y0 < 10:
            continue
        found.append((x0, y0, x1, y1, vs, hs))
    out = []
    for t in found:
        x0, y0, x1, y1, vs, hs = t
        if any(o is not t and o[0] - 2 <= x0 and x1 <= o[2] + 2 and o[1] - 2 <= y0 and y1 <= o[3] + 2
               and (o[2] - o[0]) * (o[3] - o[1]) > (x1 - x0) * (y1 - y0) for o in found):
            continue
        ys = C._cluster([r.pos for r in hs if r.a <= x0 + 3 and r.b - r.a >= MIN_LABEL] + [y0, y1])
        xs = C._cluster([r.pos for r in vs], 2.5)
        bands = []
        for a, b in zip(ys, ys[1:]):
            if b - a < 4:
                continue
            cols = [x for x in xs if sum(max(0.0, min(r.b, b) - max(r.a, a)) for r in vs if abs(r.pos - x) <= 2.5) >= COVER * (b - a)]
            bands.append((a, b, cols))
        out.append((x0, y0, x1, y1, bands))
    out.sort(key=lambda t: (t[1], t[0]))
    return out


# ================================================================= 2. what is printed: labels, totals, marks

ALT = r"(?:or|alt(?:ernatives?|ernate|s)?|aliter|ways?|methods?|either|special\s*case|sc)"
COUNT = r"(?:one|two|three|four|five|[1-9][a-d]?|i{1,3}|iv|v)"
ALT_ONLY = re.compile(rf"^\(?(?:further|last|final|other)?(?:\d(?:st|nd|rd|th))?\(?{ALT}[.:]*{COUNT}?[.:)]*$", re.I)
ALT_BEFORE = re.compile(rf"^(?:{ALT}[.:]*(?:[1-9]|i{{1,3}})?|OR)[.:]*(?=\([a-z]+\))", re.I)                  # "Alt(b)", "OR(ii)", "Alt2(a)"
ALT_AFTER = re.compile(rf"(?<=[a-z\d)])(?:alt(?:ernative)?|way)[.:]*{COUNT}?[.:)]*$", re.I)                          # "5c alt", "(b)Way2"
ALT_FIRST = re.compile(r"^\(?(?:way|method)[.:]*(?:1|one|i|a|1a)[.:)]*$|^either$", re.I)      # the first way is the scheme itself
CONT = re.compile(r"\(?cont(?:inued|inues|inuation|\.|d|')*\.?\)?$", re.I)
QNUM = re.compile(r"^(?:question|ques|qu|q)?[.:]?(\d{1,2})(?!\d)[.:,)]?", re.I)
ROMAN = r"(?:i{1,3}|iv|vi{0,3}|ix|x)"
PART = re.compile(rf"^[.,:&+]?\(?({ROMAN}|[a-z])\)[.,:]?", re.I)
BARE = re.compile(rf"^\(?([a-hj-uwyz])\)?\(?({ROMAN})?\)?[.,:]?$", re.I)                       # "2ai", "b", "c(ii)"
BARE_ROMAN = re.compile(rf"^({ROMAN})[.,:]?$", re.I)


def parse_label(text: str):
    """One line of a label cell -> (number or None, part, alt, rest). rest is what was not understood ("" = all of it was)."""
    t = re.sub(r"[\s\u00a0*]+", "", text or "")
    t = CONT.sub("", t)
    if not t:
        return None, "", False, ""
    if ALT_ONLY.match(t):                                       # "Way 2", "ALT", "OR": never a question number
        return None, "", not ALT_FIRST.match(t), ""
    alt = ahead = False
    m = ALT_BEFORE.match(t) or ALT_AFTER.search(t)
    if m:
        alt, ahead = True, m.start() == 0
        t = t[m.end():] if ahead else t[:m.start()]
    q = None
    m = QNUM.match(t)
    if m and not ahead:                                         # "Alt 2(a)": the second way, not question 2
        q, t = int(m.group(1)), t[m.end():]
    part = ""
    m = BARE.match(t)
    if m:
        part, t = f"({m.group(1)})" + (f"({m.group(2)})" if m.group(2) else ""), ""
    elif BARE_ROMAN.match(t):
        part, t = f"({BARE_ROMAN.match(t).group(1)})", ""
    while t:
        m = PART.match(t)
        if not m:
            break
        part, t = part + f"({m.group(1)})", t[m.end():]
    if t and ALT_ONLY.match(t):
        alt, t = alt or not ALT_FIRST.match(t), ""
    return q, part.lower(), alt, t


def label_items(words: list) -> tuple:
    """Words of a label cell -> (items, odd text). Lines that are no label ("To Kill a Mockingbird" under "4") are kept as odd text."""
    items, odd = [], []
    for ln in _lines(words):
        text = " ".join(w.text for w in ln)
        y0, y1 = min(w.y0 for w in ln), max(w.y1 for w in ln)
        q, part, alt, rest = parse_label(text)
        if rest and q is None and not part:
            odd.append(text)
            continue
        if rest and (q is None or re.match(r"^[A-Z]{1,2}\d|^\d", rest)):       # "a1M1", "1M1": a note's credit label, no question
            odd.append(text)
            continue
        if q is None and not part and not alt:
            continue
        last = items[-1] if items else None
        if last is not None and y0 - last.y0 <= 1.9 * (last.y1 - last.y0) and q is None:
            if alt and not part:                                              # "(b)" over "Way 2": one label on two lines
                last.alt, last.y1 = True, y1
                continue
            if part and last.part and not last.part.endswith(part) and _is_roman(part) and not _has_roman(last.part) and \
                    y0 - last.y1 <= 2:
                last.part, last.y1 = last.part + part, y1                     # "(b)" over "(ii)"
                continue
        items.append(Item(y0, y1, q, part, alt, text))
    return items, " ".join(odd)


def _is_roman(part: str) -> bool:
    return re.fullmatch(rf"\({ROMAN}\)", part) is not None


def _has_roman(part: str) -> bool:
    return any(_is_roman(p) for p in re.findall(r"\([a-z]+\)", part)[1:]) or _is_roman(part)


TOTAL_Q = re.compile(r"total\s*(?:marks?|score)?\s*(?:for|of|in)?\s*(?:question|qu|q)\.?\s*(\d{1,2})(?!\d)\s*(?:[.:)=\-\u2013]|is|are|\s)+\s*[\[(]?\s*(\d{1,3})\s*[\])]?"
                     r"\s*(?:marks?)?\s*[\])]?\.?$", re.I)
TOTAL_ANY_Q = re.compile(r"total\s*(?:marks?)?\s*(?:for|of)?\s*(?:the\s*)?(?:question|qu|q)\s*[.:=]?\s*[\[(]?\s*(\d{1,3})\s*[\])]?\s*(?:marks?)?\s*[\])]?\.?$", re.I)
TOTAL_N = re.compile(r"(?:^|[\s(\[])total\s*(?:marks?)?\s*(?:is|=|:|-|\u2013)?\s*[\[(]?\s*(\d{1,3})\s*[\])]?\s*(?:marks?)?\s*[\])]?\.?$", re.I)
N_MARKS = re.compile(r"^[\[(]?\s*(\d{1,3})\s*marks?\s*[\])]?\.?$", re.I)
NOT_A_TOTAL = re.compile(r"paper|section|time|number of|written", re.I)


def read_total(text: str, in_marks: bool) -> tuple:
    """-> (number, question number in the same line, sure). "Total for question 7" can be question 7 or 7 marks: not sure, it only
    counts when it says what the database says. "(5 marks)" alone counts only in the marks column or alone on a line; inside
    the scheme's own text it can mean anything."""
    t = re.sub(r"\s+", " ", text).strip()
    if NOT_A_TOTAL.search(t):
        return None, None, False
    m = TOTAL_Q.search(t)
    if m:
        return int(m.group(2)), int(m.group(1)), True
    m = TOTAL_ANY_Q.search(t)
    if m:
        return int(m.group(1)), None, False
    if re.search(r"question|\bq\d", t, re.I):
        return None, None, False
    m = TOTAL_N.search(t) or (N_MARKS.match(t) if in_marks else None)
    return (int(m.group(1)), None, True) if m else (None, None, False)


CREDIT = re.compile(r"(?:d{0,3}M|DM|A|B|E|P)(\d)(?!\d)")
NUM = re.compile(r"^[\[({]?(\d{1,2})[\])}]?[.,;]?$")


def read_marks(words: list) -> list:
    """Entries of the marks column. Credits in round or curly brackets belong to an alternative and are left out."""
    out = []
    for ln in _lines(words):
        for w in ln:
            m = NUM.match(w.text)
            if m:
                out.append(Tok(w.cy, "num", int(m.group(1)), w.text[0] in "([{"))
                continue
            if w.text[0] in "({[":
                continue
            for v in CREDIT.findall(w.text):
                out.append(Tok(w.cy, "credit", int(v), False))
    return out


LEVEL_ROW = re.compile(r"^level\s*\d\b", re.I)


def _marks_in_text(words: list) -> list:
    """An essay's answer cell without a marks column: "(6)" alone on its last line, or its levels written as lines ("Level 3 ...
    8 points for 6 marks")."""
    lines = _lines(words)
    if lines and len(lines[-1]) == 1 and re.match(r"^[(\[]\d{1,2}[)\]]$", lines[-1][0].text):
        return [Tok(lines[-1][0].cy, "num", int(re.sub(r"\D", "", lines[-1][0].text)), True)]
    top = []
    for ln in lines:
        t = " ".join(w.text for w in ln)
        if LEVEL_ROW.match(t):
            top += [int(v) for v in re.findall(r"(\d{1,2})\s*marks?\b", t, re.I)]
    return [Tok(lines[-1][0].cy, "num", max(top), False)] if top else []


# ================================================================= 3. the document in reading order

HEAD_Q = re.compile(r"^(?:question|questio|questions|qu|qn|q)(?:n)?(?:number|numbers|num|no|nos)?$")
HEAD_LEVEL = re.compile(r"^(?:levels?|bands?)(?:ofresponse)?$")
HEAD_NOTES = re.compile(r"^(?:parts?|marks?|notes?)$")
NAMES = re.compile(r"scheme|answer|marks?\b|working|notes?\b|guidance|content|accept|comment|descriptor|examples?\b", re.I)


def _head_of(b: Band) -> Head | None:
    """The header a band is, or None. The first cell says which kind of table follows."""
    if len(b.cols) < 3:
        return None
    lx = b.cols[1]
    first = _text([w for w in b.words if w.cx < lx]).lower()
    if re.search(r"\d", first):                                 # "Level 1" is a row of the table, not its header
        return None
    first = re.sub(r"[^a-z]", "", first)
    rest = [w for w in b.words if w.cx >= lx]
    names = []
    for x0, x1 in zip(b.cols[1:], b.cols[2:]):
        names.append((x0, x1, _text([w for w in rest if x0 <= w.cx < x1])))
    known = [n for n in names if NAMES.search(n[2])]
    kind = None
    if HEAD_Q.match(first) and known:
        kind = "question"
    elif HEAD_LEVEL.match(first) and known:
        kind = "levels"
    elif HEAD_NOTES.match(first) and known and len(rest) <= 12:
        kind = "notes"
    if kind is None:
        return None
    marks = None
    for x0, x1, t in names:
        if re.fullmatch(r"(?:max(?:imum)?\.?|total)?\s*marks?", t.strip(), re.I) or t.lower().startswith("mark") and len(t) < 16:
            marks = (x0, x1)
    if marks is None and kind == "question" and len(names) > 1 and not names[-1][2] and names[-1][1] - names[-1][0] <= 75:
        marks = names[-1][:2]                                   # the narrow last column without a name
    return Head(kind, list(b.cols), names, marks, b)


RANGE = re.compile(r"^\d{1,2}(?:\s*[-\u2013\u2014]\s*\d{1,2})?(?:\s*marks?)?$", re.I)


def _levels_head(cols: list, bands: list) -> Head | None:
    """A table of levels without a header row: at least two of its rows are called "Level 1", "Level 2" ..."""
    rows = [b for b in bands if len(b.cols) >= 3 and LEVEL_ROW.match(_text([w for w in b.words if w.cx < b.cols[1]]))]
    if len(rows) < 2 or len(cols) < 3:
        return None
    for x0, x1 in zip(cols[1:], cols[2:]):
        if sum(bool(RANGE.match(_text([w for w in b.words if x0 <= w.cx < x1]))) for b in rows) == len(rows):
            return Head("levels", cols, [], (x0, x1), None)
    return Head("levels", cols, [], None, None)


def _main_cols(bands: list) -> list:
    """The column borders most of the table's height is drawn with."""
    c: collections.Counter = collections.Counter()
    for b in bands:
        if len(b.cols) >= 3:
            c[tuple(round(x) for x in b.cols)] += b.y1 - b.y0
    return [float(x) for x in c.most_common(1)[0][0]] if c else []


def _adopt(head: Head, bands: list) -> Head | None:
    """A table without a header of its own continues the last one when it has the same columns (positions may move from page
    to page), not counting a narrow extra column with nothing but part letters behind the number."""
    cols = _main_cols(bands)
    if not cols or abs(cols[0] - head.cols[0]) > 12 and abs((cols[-1] - cols[0]) - (head.cols[-1] - head.cols[0])) > 25:
        return None
    if _part_column(cols, bands):
        cols = [cols[0]] + cols[2:]
    if len(cols) != len(head.cols):
        return None
    moved = [b - a for a, b in zip(head.cols, cols)]
    if abs(moved[1] - moved[0]) > 25:
        return None
    if head.kind == "none":
        return Head("none", cols, [], _guess_marks(cols, bands), None)
    names = [(cols[i + 1], cols[i + 2], n[2]) for i, n in enumerate(head.names)]
    marks = None
    if head.marks is not None:
        for i, n in enumerate(head.names):
            if (n[0], n[1]) == head.marks:
                marks = (cols[i + 1], cols[i + 2])
    return Head(head.kind, cols, names, marks, None)


def _part_column(cols: list, bands: list) -> bool:
    """True when the second column is narrow and holds nothing but part letters ("4 | (a) | ...")."""
    if len(cols) < 5 or cols[2] - cols[1] > PART_COL:
        return False
    found = 0
    for b in bands:
        ws = [w for w in b.words if cols[1] <= w.cx < cols[2]]
        if not ws or len(b.cols) < 3:
            continue
        items, odd = label_items(ws)
        if odd or any(i.q is not None for i in items):
            return False
        found += len(items)
    return True if found else not any(cols[1] <= w.cx < cols[2] for b in bands if len(b.cols) >= 3 for w in b.words)


def _guess_marks(cols: list, bands: list) -> tuple | None:
    """The marks column of a table without a header row: the column with (almost) nothing but credits and numbers in it. Of two
    such columns (answers can be numbers too) the one with credits counts, else the last one."""
    fit = []
    for x0, x1 in zip(cols[1:], cols[2:]):
        ws = [w for b in bands if len(b.cols) >= 3 for w in b.words if x0 <= w.cx < x1]
        toks = read_marks(ws)
        plain = [w for w in ws if not NUM.match(w.text) and not CREDIT.search(w.text) and not re.match(r"^(?:cao|cso|oe|ft|dep|marks?|total|\W+)$", w.text, re.I)]
        if toks and len(plain) <= 0.3 * len(ws):
            fit.append((any(t.kind == "credit" for t in toks), x1 - x0 <= 75, x0, x1))
    if not fit:
        return None
    best = max(fit)
    return best[2], best[3]


def read_doc(path: str, max_pages: int = 120) -> list:
    """Everything in reading order: [Band | Loose]."""
    doc = pymupdf.open(path)
    out: list = []
    head: Head | None = None
    n_table = 0
    for pno in range(min(len(doc), max_pages)):
        page = doc[pno]
        if page.rotation:
            page.remove_rotation()
        geo = C.page_geometry(page)
        words = [w for w in geo.words if not C.STAMP.search(w.text)]
        tables = _tables(geo)
        on_page: list = []
        for x0, y0, x1, y1, strips in tables:
            n_table += 1
            bands = []
            for a, b, cols in strips:
                ws = [w for w in words if x0 - 1 <= w.cx <= x1 + 1 and a <= w.cy <= b]
                bands.append(Band(pno, n_table, x0, a, x1, b, cols, ws))
            head = _read_table(bands, head)
            on_page += bands
        inside = {id(w) for b in on_page for w in b.words}
        for ln in _lines([w for w in words if id(w) not in inside]):
            t = " ".join(w.text for w in ln)
            on_page.append(Loose(pno, min(w.y0 for w in ln), max(w.y1 for w in ln), t, *read_total(t, True)))
        on_page.sort(key=lambda e: (e.y0, 0 if isinstance(e, Band) else 1))
        out += on_page
    doc.close()
    return out


def _read_table(bands: list, head: Head | None) -> Head | None:
    """Fills in kind, labels, marks and totals of one table's bands. -> the header in force after it."""
    first = next((h for h in (_head_of(b) for b in bands) if h is not None), None)
    own = None
    if bands and (first is None or first.band is not next((b for b in bands if b.words), None)):     # rows before any header
        own = _continues(head, bands) if first is None or first.kind != "levels" else Head("levels", first.cols, first.names, None, None)
    cur = own
    for b in bands:
        h = _head_of(b)
        if h is not None:
            cur, b.kind, b.head, b.lx = h, "head", h, h.cols[1]
            continue
        b.head = cur
        if cur is None:
            b.kind = "wide"
            b.lx = b.x0
        else:
            b.lx = cur.cols[1]
            if cur.kind in ("levels", "notes"):
                b.kind = cur.kind
            elif not any(abs(x - b.lx) <= SAME_X + 2 for x in b.cols[1:-1]):
                b.kind = "wide"
        _read_band(b)
    return cur if cur is not None else head


def _continues(head: Head | None, bands: list) -> Head | None:
    """What a table without a header row is: more of the table before it, a table of levels, or a table of its own."""
    own = _adopt(head, bands) if head is not None else None
    cols = own.cols if own is not None else _main_cols(bands)
    if own is None and _part_column(cols, bands):
        cols = [cols[0]] + cols[2:]
    if len(cols) < 3:
        return None
    levels = _levels_head(cols, bands)
    if levels is not None:
        return levels if own is None or own.kind != "levels" else own
    numbered = [b for b in bands if any(i.q is not None for i in label_items([w for w in b.words if w.cx < cols[1]])[0])]
    if own is not None and own.kind == "levels" and own.marks is not None and all(
            RANGE.match(_text([w for w in b.words if own.marks[0] <= w.cx <= own.marks[1]])) for b in numbered):
        return own                                     # "3 | 6-8 | ...": level 3, not question 3
    if own is None or own.kind == "none" or own.kind != "question" and numbered:
        return Head("none", cols, [], _guess_marks(cols, bands), None)
    return own


def _read_band(b: Band) -> None:
    if b.kind == "row":
        b.items, b.odd = label_items([w for w in b.words if w.cx < b.lx])
    right = [w for w in b.words if b.kind == "wide" or w.cx >= b.lx]
    marks = b.head.marks if b.head is not None else None
    if b.kind in ("row", "wide"):
        for ln in _lines(right):
            t = " ".join(w.text for w in ln)
            total, q, sure = read_total(t, False)
            if total is None and (marks is not None and ln[-1].cx >= marks[0] or len(b.words) <= 4):
                total, q, sure = read_total(" ".join(w.text for w in ln if marks is None or w.cx >= marks[0]), True)
            if total is not None:
                b.total, b.total_q, b.sure, b.total_y = total, q, sure, ln[0].cy
                break
    if b.kind == "row" and marks is None and b.head.kind == "question":
        b.toks = _marks_in_text(right)
    if b.kind == "row" and marks is not None:
        skip = b.total_y if b.total is not None else None
        b.toks = [t for t in read_marks([w for w in b.words if marks[0] <= w.cx <= marks[1] + 1]) if skip is None or abs(t.y - skip) > 4]


# ================================================================= 4. the region of one question

@dataclasses.dataclass
class Group:
    """The marks printed for one part (between its label and the next one)."""
    part: str
    alt: bool
    toks: list


@dataclasses.dataclass
class Region:
    n: int
    bands: list            # what the crop shows, in reading order (rows, wide strips, tables of levels)
    groups: list
    total: int | None      # the question's total when it is printed (always equal to the database's, see others)
    letters: list          # the top-level part letters in the order they are printed
    others: list           # printed totals that are not the question's total in the database


def _is_notes(text: str) -> bool:
    return re.match(r"^(?:general\s+|additional\s+)?notes?\b(?:\s*(?:for|on|to)?\s*(?:question|q|part)?\s*\d*\s*(?:\([a-z]+\))*)?\s*[:.]?(?:\s|$)", text, re.I) is not None


def _row_text(b: Band) -> str:
    return _text([w for w in b.words if w.cx >= b.lx]) if b.kind == "row" else _text(b.words)


def resolve(part: str, prev: str) -> str:
    """The full path of a printed part label. prev = the full path of the label before it in the same question ("" at its start).
    "(ii)" after "(d)(i)" is "(d)(ii)"; "(b)" after "(i)(a)" is "(i)(b)"; in a question whose parts are (i), (ii) "(ii)" stays."""
    toks, before = re.findall(r"\([a-z]+\)", part), re.findall(r"\([a-z]+\)", prev)
    if len(toks) != 1 or not before:
        return part
    t, top = toks[0], before[0]
    if _is_roman(t) and not _is_roman(top) and not (t == "(i)" and top == "(h)" and len(before) == 1):
        return top + t
    if not _is_roman(t) and _is_roman(top) and len(before) > 1 and not _is_roman(before[1]):
        return top + t
    return part


def _rising(events: list) -> list:
    """The longest chain of question numbers that only goes up (the same number may repeat); of two as long ones the one with
    the smaller jumps. events: [(index, number)]."""
    best: list = []                                    # per event: (length, -sum of jumps, previous event)
    for i, (_, q) in enumerate(events):
        top = (1, -abs(q - 1), None)
        for j in range(i):
            if events[j][1] <= q:
                jump = max(0, q - events[j][1] - 1)
                cand = (best[j][0] + 1, best[j][1] - jump, j)
                if cand[:2] > top[:2]:
                    top = cand
        best.append(top)
    if not best:
        return []
    k = max(range(len(best)), key=lambda i: best[i][:2])
    out = []
    while k is not None:
        out.append(events[k])
        k = best[k][2]
    return out[::-1]


def numbers_of(doc: list) -> list:
    """[(index, question number)] of every band whose label cell starts (or repeats) a question.

    The numbers of a paper only go up. A number that breaks the chain stands in the scheme's own text ("2x", "4k - 3", a table
    of values, the list of changes in front) and is no question; its label is forgotten. Tables with a header row ("Question |
    Scheme | Marks") are believed first; a table without one may only repeat the question it follows or supply a number that
    no proper table has, in its right place."""
    strong, weak = [], []
    for i, e in enumerate(doc):
        if isinstance(e, Band) and e.kind == "row":
            for it in e.items:
                if it.q is not None:
                    (strong if e.head.kind == "question" else weak).append((i, it.q))
    chain = _rising(list(dict.fromkeys(strong)))
    have = {q for _, q in chain}
    kept = set(chain)
    spare = [(i, q) for i, q in dict.fromkeys(weak) if q not in have]
    if chain:
        fits = []
        for i, q in spare:
            before = max((k for k, v in chain if v < q), default=-1)
            after = min((k for k, v in chain if v > q), default=len(doc))
            if before < i < after and q - 1 in have | {v for _, v in spare}:
                fits.append((i, q))
        spare = fits
    kept |= set(_rising(spare))
    for i, q in weak:                                  # "1(b)" on top of the next page repeats question 1
        last = max((k for k in kept if k[0] <= i), default=None)
        if last is not None and last[1] == q:
            kept.add((i, q))
    for i, e in enumerate(doc):
        if isinstance(e, Band) and e.kind == "row" and any(it.q is not None and (i, it.q) not in kept for it in e.items):
            e.items = [it for it in e.items if it.q is None or (i, it.q) in kept]
    return sorted(kept)


def find_region(doc: list, numbers: list, n: int, total: int) -> tuple:
    """-> (Region, "") or (None, reason). `total` (the question's total in the database) only says which printed number closes
    the question when the board writes a bare "(6)" under the part totals; it never replaces printed evidence."""
    at = [k for k, (_, q) in enumerate(numbers) if q == n]
    if not at:
        return None, "question number not found in the mark scheme"
    if at[-1] - at[0] + 1 != len(at):
        return None, "question number appears twice"
    first = numbers[at[0]][0]
    after = numbers[at[-1] + 1][0] if at[-1] + 1 < len(numbers) else len(doc)
    if after == first or any(q != n for i, q in numbers if i == first):
        return None, "two questions in one table row"
    bands: list = []
    groups: list = [Group("", False, [])]
    letters: list = []
    declared = None
    others: list = []
    seen: set = set()                                  # tables of levels already looked at
    closed_at = None
    for k in range(first, after):
        e = doc[k]
        if e.total is not None and e.total_q in (None, n) and e.total != total:
            if e.sure:
                others.append(e.total)                 # a part's total, or the scheme's question is another one: judge() decides
        closing = e.total == total and e.total_q in (None, n) and (e.sure or total != n)
        if isinstance(e, Loose):
            if closing:
                declared = total
                break
            continue
        if e.kind == "levels":
            _read_levels(e, doc[k:after], bands, groups, seen)
            continue
        if e.kind in ("head", "notes"):
            continue
        text = _row_text(e)
        if not closing and _is_notes(text) and not any(i.q is not None for i in e.items):
            if _bare_total(groups, total) or e.kind == "wide":
                break                                  # the notes under the scheme
        if e.kind == "row":
            _read_groups(e, groups, letters)
        if closing:
            declared = total
            if not _is_notes(text):                    # "Notes | Total 11": the strip that opens the notes is not shown
                bands.append(e)
            closed_at = e
            break
        if e.total is not None and e.sure and e.kind == "row":
            groups[-1].toks.append(Tok(e.total_y, "num", e.total, False))          # "Total 10" under one part
        bands.append(e)
        if _bare_total(groups, total):
            closed_at = e
            break
    while bands and bands[-1].kind == "wide" and bands[-1] is not closed_at and not bands[-1].words:
        bands.pop()
    return Region(n, bands, groups, declared, letters, others), ""


def levels_top(bands: list) -> int | None:
    """The highest mark of a table of levels ("Level 5 | 17-20" -> 20), read from its marks column."""
    top = None
    for b in bands:
        if b.head.marks is None:
            continue
        nums = [int(v) for v in re.findall(r"\d{1,2}", _text([w for w in b.words if b.head.marks[0] <= w.cx <= b.head.marks[1]]))]
        if nums:
            top = max(top or 0, nums[-1])
    return top


def _read_levels(e: Band, rest: list, bands: list, groups: list, seen: set) -> None:
    """A table of levels belongs to the part above it when its highest mark is that part's mark. Is no mark printed there (an
    essay: "Indicative content" only), the highest level gives it. Any other table of levels (one for several questions, in
    front of them) is left out of the crop."""
    if e.table in seen:
        if bands and bands[-1].table in seen:
            bands.append(e)
        return
    table, grids = [], [[]]
    for x in rest:                                     # it can run over several pages
        if isinstance(x, Loose):
            continue
        if x.kind == "head" and x.head.kind == "levels":
            if levels_top(grids[-1]):                  # a second header row: another grid ("AO1 12 marks", then "AO2 18 marks")
                grids.append([])
            continue
        if x.kind != "levels":
            break
        table.append(x)
        grids[-1].append(x)
    tops = [levels_top(g) for g in grids if g]
    top = sum(tops) if tops and all(tops) else None
    last = groups[-1]
    nums = [t.value for t in last.toks if t.kind == "num"]
    if bands and top and (not last.toks or nums and nums[-1] == top):
        if not last.toks:
            last.toks.append(Tok(e.y0, "num", top, False))
        seen |= {x.table for x in table}
        bands.append(e)


def _read_groups(b: Band, groups: list, letters: list) -> None:
    """Hands the marks of a row to the labels they stand next to (a tall cell can hold several labels)."""
    items = sorted(b.items, key=lambda i: i.y0)
    k = 0
    for t in sorted(b.toks, key=lambda t: t.y):
        while k < len(items) and items[k].y0 - 6 <= t.y:
            _open_group(items[k], groups, letters)
            k += 1
        groups[-1].toks.append(t)
    for it in items[k:]:
        _open_group(it, groups, letters)


def _open_group(it: Item, groups: list, letters: list) -> None:
    prev = groups[-1]
    if it.part:
        part = resolve(it.part, "" if it.q is not None else prev.part)
        letter = _letter(part)
        if not it.alt and (not letters or letters[-1] != letter):
            letters.append(letter)                     # (a) (b) (a): kept as it is, judge() turns it down
        groups.append(Group(part, it.alt, []))
    elif it.alt:
        groups.append(Group(prev.part, True, []))
    else:                                              # the number alone: the question's start, or "3" again on the next page
        groups.append(Group(prev.part, prev.alt, []))


def _bare_total(groups: list, total: int) -> bool:
    """True when the last entry of the marks column is the question's total written as a bare number: it equals the database's
    total and the part totals before it add up to it."""
    nums = [t.value for g in groups if not g.alt for t in g.toks if t.kind == "num"]
    last = next((g for g in reversed(groups) if g.toks), None)
    return len(nums) >= 3 and nums[-1] == total and sum(nums[:-1]) == total and last is not None and last.toks[-1].kind == "num"


# ================================================================= 5. does it belong to the question?

def db_marks(question: dict) -> dict:
    """{part label: marks} of the question in the database, in the order of the paper; {"": total} when it has no parts."""
    parts = sorted(question.get("question_parts") or [], key=lambda p: p.get("sort_order") or 0)
    return C.db_parts(dict(question, question_parts=parts)) or {"": question.get("total_marks") or 0}


def _letter(part: str) -> str:
    m = re.match(r"\([a-z]+\)", part or "")
    return m.group(0) if m else ""


def _part_fits(nums: list, open_sum: int, credits: int, want: int, total: int, last: bool) -> bool | None:
    """Do the marks printed for one part say what the database says? True / False / None (nothing printed that could tell).
    Printed numbers decide; credits alone can only confirm, because rows of an alternative method count twice."""
    if nums:
        if nums[-1] == want or sum(nums) == want:
            return True
        if nums[0] == want and sum(nums[1:]) == want:              # "10", then "AO1 2", "AO2 8": the same marks split up
            return True
        if credits and open_sum + credits == want:                 # "M1", "2", "A1": some rows give credits, some plain marks
            return True
        if last and len(nums) > 1 and nums[-1] == total and (nums[-2] == want or sum(nums[:-1]) == want):
            return True                                            # the question's own total stands under the last part's
        return False
    return True if credits == want else None


def compare_parts(r: Region, d: dict, total: int) -> dict:
    """{top-level letter: True | False | None}, see _part_fits."""
    want: dict = {}
    for k, v in d.items():
        want[_letter(k)] = want.get(_letter(k), 0) + v
    nums: dict = collections.defaultdict(list)
    free: dict = collections.defaultdict(int)          # numbers without brackets
    cred: dict = collections.defaultdict(int)
    for g in r.groups:
        if g.alt:
            continue
        for t in g.toks:
            if t.kind == "num":
                nums[_letter(g.part)].append(t.value)
                free[_letter(g.part)] += 0 if t.bracket else t.value
            else:
                cred[_letter(g.part)] += t.value
    if set(want) == {""}:                                          # the database knows no parts: compare the whole question
        every = [v for k in nums for v in nums[k]]
        return {"": _part_fits(every, sum(free.values()), sum(cred.values()), total, total, False)}
    out = {}
    keys = list(want)
    for k in keys:
        out[k] = _part_fits(nums.get(k, []), free.get(k, 0), cred.get(k, 0), want[k], total, k == keys[-1])
    return out


def _joined(r: Region, d: dict) -> bool:
    """The question paper's last parts can have been read as one ("(b)" and the starred "*(c)"): then the database's (b) has the
    marks of (b) and (c) together. Fine when every printed part has its mark, the database's labels all appear among the
    printed ones in the same order, and each of them equals the sum of the printed marks up to the next one."""
    printed: list = []
    for g in r.groups:
        if g.alt or not (g.toks or g.part):
            continue
        nums = [t.value for t in g.toks if t.kind == "num"]
        if printed and printed[-1][0] == g.part:
            printed[-1][1].extend(nums)
        elif g.part:
            printed.append((g.part, nums))
        elif nums:
            return False
    if not printed or any(len(n) != 1 for _, n in printed) or len({p for p, _ in printed}) != len(printed):
        return False
    labels = [p for p, _ in printed]
    at = []
    for k in d:
        if k not in labels:
            return False
        at.append(labels.index(k))
    if at != sorted(at) or at[0] != 0:
        return False
    return all(sum(n[0] for _, n in printed[a:b]) == want for (a, b), want in zip(zip(at, at[1:] + [len(printed)]), d.values()))


def judge(r: Region, question: dict) -> tuple:
    """-> (ok, reason). See the top of this file for the idea; the rules, strongest first:
    printed total   the question's total is printed at the end of its region and equals the database's; the part letters are the
                    same in the same order (or one side has none), and no printed mark of a part says otherwise. The marks of
                    the rows may add up to more: that is what alternatives do.
    part marks      no total is printed: then every single part must have its marks printed and equal to the database's.
                    (An essay's mark is the top of its table of levels, see _read_levels.)"""
    total = question.get("total_marks")
    if not total:
        return False, "question has no total marks in the database"
    d = db_marks(question)
    if sum(d.values()) != total:
        return False, "question parts do not add up to the question total"
    letters = [k for k in dict.fromkeys(_letter(k) for k in d) if k]
    if len(set(r.letters)) != len(r.letters):
        return False, "part letters start again"
    if letters and r.letters and letters != r.letters:
        if _joined(r, d) and r.total in (None, total) and not r.others:
            return True, "part marks, parts joined in the database"
        return False, f"part labels differ (scheme {r.letters}, question {letters})"
    if r.letters and not letters and r.letters[0] not in ("(a)", "(i)"):
        return False, f"part labels differ (scheme {r.letters}, question without parts)"      # the region misses its beginning
    fits = compare_parts(r, d, total)
    wrong = [k for k, v in fits.items() if v is False]
    if r.total is None and len(r.others) == 1 and len(letters) != 1:
        return False, f"marks differ (scheme total {r.others[0]}, question {total})"
    if r.total == total:
        if wrong and letters:
            return False, f"marks of part {wrong[0]} differ"
        if r.others and not all(fits.values()):
            return False, f"marks differ (scheme total {r.others[0]} inside the question, question {total})"
        return True, "printed total" + ("" if all(fits.values()) else ", parts not all readable")
    if all(fits.values()):
        return True, "part marks"
    if wrong:
        return False, f"marks differ (scheme {sum(t.value for g in r.groups if not g.alt for t in g.toks if t.kind == 'num')}, question {total}, no total printed)"
    return False, "no marks found in the mark scheme rows"


# ================================================================= 6. the crop

ONE_HEAD = "Mark scheme"   # the heading PapaWiz prints over a crop whose tables have different columns (each strip then
                           # brings the board's own header row along)


@dataclasses.dataclass
class Strip:
    """One rectangle of a page that goes into the crop."""
    page: int
    rect: list             # [x0, y0, x1, y1]
    rows: list             # [(label, y)] in page coordinates
    table: int


def _safe_y(b: Band, it: Item) -> float:
    """Where a label inside a tall cell starts: PapaWiz may cut the picture there when a page is full, so the line must not run
    through a word. The nearest clear height above the label, at most 16 points up; else just above the label."""
    spans = sorted((w.y0 + 1, w.y1 - 1) for w in b.words)
    y = it.y0 - 0.5
    while y > max(b.y0, it.y0 - 16):
        hit = [a for a, c in spans if a < y < c]
        if not hit:
            return y
        y = min(hit) - 0.25
    return it.y0 - 1.5


def _names(h: Head | None) -> tuple:
    return tuple(C._norm_header(n[2]) for n in h.names) if h is not None else ()


def strips_of(r: Region) -> tuple:
    """-> (strips, head): head = the header row that holds for every strip, or None when the tables differ."""
    rows = [b for b in r.bands if b.kind == "row"]
    heads = {(_names(b.head), len(b.head.cols)) for b in rows}
    same = len(heads) == 1 and all(b.kind != "levels" for b in r.bands) and rows[0].head.names
    out: list = []
    shown = None
    prev = ""
    done: set = set()
    for b in r.bands:
        if b.kind == "wide" and b.total is not None and len(_lines(b.words)) == 1 and len(b.words) <= 6:
            continue                                                   # "(9 marks)" on its own: PapaWiz prints the marks itself
        wide = b.kind == "wide" and any(w.x0 < b.lx - 1 for w in b.words)
        x0 = b.x0 if wide or b.kind == "levels" else b.lx
        labels = []
        if b.kind == "row":
            for k, it in enumerate(sorted(b.items, key=lambda i: i.y0)):
                if it.part:
                    prev = resolve(it.part, "" if it.q is not None else prev)
                    text = prev + ("(alt)" if it.alt else "")
                else:
                    text = "(alt)" if it.alt else ""
                if text:
                    labels.append((text, b.y0 if not labels and k == 0 or it.y0 - b.y0 < 8 else _safe_y(b, it)))
        if not labels or labels[0][1] > b.y0 + 0.5:
            labels.insert(0, ("", b.y0))
        y0 = b.y0
        if not same and b.head is not None and b.head.band is not None and b.kind in ("row", "levels"):
            sig = (b.kind, _names(b.head), len(b.head.cols), tuple(round(x - b.head.cols[0]) for x in b.head.cols) if b.kind == "row" else b.table)
            if sig != shown and id(b.head) not in done and b.head.band.page == b.page and b.head.band.y1 <= b.y0 + 2:
                hb = b.head.band                                       # the board's own header row comes along
                done.add(id(b.head))
                out.append(Strip(b.page, [hb.x0 if b.kind == "levels" else hb.lx, hb.y0, hb.x1, hb.y1], [(labels[0][0], hb.y0)], b.table))
                if labels[0][1] <= b.y0 + 0.5:
                    labels[0] = ("", b.y0)
            shown = sig
        last = out[-1] if out else None
        if last is not None and last.page == b.page and last.table == b.table and abs(last.rect[3] - y0) <= 1.5 and \
                abs(last.rect[0] - x0) <= 1.5 and abs(last.rect[2] - b.x1) <= 1.5:
            last.rect[3] = b.y1
            last.rows += [x for x in labels if x[0]]
        else:
            out.append(Strip(b.page, [x0, y0, b.x1, b.y1], labels, b.table))
    return out, (rows[0].head if same else None)


def layout(r: Region) -> tuple:
    """-> (pages for ms_crops.build_pdf, meta segments, headers, cols). Every strip is set to the width of the first row, so the
    frame PapaWiz draws around the crop fits all of them; a level table or a note across the whole width gets a little smaller."""
    strips, head = strips_of(r)
    first = next((s for s in strips if s.rows), strips[0])
    P = C.PAD
    width = first.rect[2] - first.rect[0] + 2 * P
    pages, segments = [], []
    for page in dict.fromkeys(s.page for s in strips):
        mine = [s for s in strips if s.page == page]
        parts, rows, y = [], [], 0.0
        for s in mine:
            rc = (s.rect[0] - P, s.rect[1] - P, s.rect[2] + P, s.rect[3] + P)
            k = width / (rc[2] - rc[0])
            if abs(k - 1) < 0.004:
                k = 1.0
            parts.append((page, rc, k))
            for label, at in s.rows:
                rows.append([label, y + max(0.0, at - rc[1] if at - rc[1] > P + 0.1 else 0.0) * k])
            y += (rc[3] - rc[1]) * k
        rows = [x for i, x in enumerate(rows) if x[0] or i == 0]
        pages.append(parts)
        segments.append({"w": round(width, 1), "h": round(y, 1), "rows": [
            {"label": a[0], "y0": round(a[1], 1), "y1": round(b[1], 1)} for a, b in zip(rows, rows[1:] + [["", y]])]})
    if head is not None:
        headers = [C.header_name(n[2]) for n in head.names]
        headers = [h if 0 < len(h) <= 28 else ("Answer" if i == 0 else h[:28]) for i, h in enumerate(headers)]
        cols = [round(c - head.cols[1] + P, 1) for c in head.cols[1:]]
    else:
        headers, cols = [ONE_HEAD], [P, round(width - P, 1)]
    return pages, segments, headers, cols


# ================================================================= 7. one paper

class Reader:
    """The second reader for one mark scheme. paper: every question of the paper in the database."""

    def __init__(self, path: str, paper: list):
        self.doc = read_doc(path)
        self.numbers = numbers_of(self.doc)
        self.paper = paper
        self._agrees: tuple | None = None

    def region(self, d: dict) -> tuple:
        return find_region(self.doc, self.numbers, C.question_no(d), d.get("total_marks") or 0)

    def paper_agrees(self) -> bool:
        """False when the scheme does not look like the scheme of this paper: fewer than two thirds of the questions whose
        total is printed (or whose part marks are all printed) have the marks the database has."""
        if self._agrees is None:
            yes = no = 0
            for d in self.paper:
                r, _ = self.region(d)
                if r is None or not d.get("total_marks"):
                    continue
                if r.total is not None or judge(r, d)[0]:
                    yes += 1
                elif len(r.others) == 1:
                    no += 1
            self._agrees = (yes, no)
        yes, no = self._agrees
        return yes >= 2 * no

    def _clean_start(self, r: Region) -> bool:
        """For a question without parts only its number says where it starts, and a stray number in the label column of the question
        before could look the same. So the question before must have ended: its own total stands in front of this number, or
        its marks are all there."""
        k = next(i for i, (_, q) in enumerate(self.numbers) if q == r.n)
        if k == 0:
            return True
        before, start = self.numbers[k - 1][1], self.numbers[k][0]
        if any(e.total is not None and e.sure for e in self.doc[max(0, self.numbers[k - 1][0]):start]):
            return True
        d = next((x for x in self.paper if C.question_no(x) == before), None)
        if d is None:                                  # not in the database: the row above must at least close with a number
            rows = [e for e in self.doc[self.numbers[k - 1][0]:start] if isinstance(e, Band) and e.toks]
            return bool(rows) and rows[-1].toks[-1].kind == "num"
        r0, _ = self.region(d)
        return r0 is not None and judge(r0, d)[0]

    def cut(self, src, d: dict, layout_name: str, max_bytes: int, first_reason: str) -> tuple:
        """-> (accepted entry, "") or (None, reason)."""
        r, why = self.region(d)
        if r is None:
            return None, why
        ok, why = judge(r, d)
        if not ok:
            return None, why
        if len(r.letters) < 2 and not self._clean_start(r):
            return None, "cannot tell where the question before ends"
        if not self.paper_agrees():
            return None, f"scheme looks like another paper's ({self._agrees[0]} totals agree, {self._agrees[1]} differ)"
        pages, segments, headers, cols = layout(r)
        if len(pages) > 12:
            return None, "more than 12 pages"
        if any(s["h"] < 12 or s["w"] < 80 for s in segments[:1]):
            return None, "crop too small"
        try:
            pdf = C.build_pdf(src, pages)
        except Exception as e:  # noqa: BLE001
            return None, f"could not cut the pages ({type(e).__name__})"
        if len(pdf) > max_bytes:
            return None, f"crop too large ({len(pdf) // 1000} KB)"
        rects = [rc for strips in pages for _, rc, _ in strips]
        font = C.detect_font(src[pages[0][0][0]], rects[0])
        meta = {"v": 1, "layout": layout_name, "font": font, "headers": headers, "cols": cols, "segments": segments}
        return {"db": d, "q": None, "pages": [p for strips in pages for p, _, _ in strips], "pdf": pdf, "meta": meta, "rects": rects,
                "why": f"region: {why}", "page": pages[0][0][0] + 1}, ""
