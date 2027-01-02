"""Question segmentation for Cambridge and Edexcel question papers.

Finds the question-number column (a run 1..N of numbers in one consistent style at the left
margin), the body area of every page (inside headers, footers, borders and margin text), each
question's segments (page regions), its marks, part labels and text. Rendering and trimming of
the crops happens in crop.py; this module only works on the text/graphics model."""
from __future__ import annotations

import re
import statistics
from dataclasses import dataclass, field, replace

import crop
from pdfmodel import Line, Page, Word

# ---------------------------------------------------------------------------------------------
# patterns

NOISE_LINE = [
    re.compile(p, re.I) for p in (
        r"©|\bUCLES\b|Cambridge University Press|Pearson Education",
        r"\bturn over\b",
        r"\b\d{4}/\d{1,2}/[A-Z]/[A-Z]/\d{2}\b",          # 0580/42/M/J/23
        r"^\*[\w\s]{6,}\*$",                                # barcode text
        r"do not write in this (area|margin)",
        r"^\s*blank page\s*$",
        r"^P\d{4,6}[A-Z]{0,2}(\s*\d+/\d+)*\s*$",            # Edexcel paper code P72066A
        r"^[A-Z]{1,3}\d{2} \d{2}_\d{4}_\d{2}",              # Cambridge print code IB23 06_0620_22
        r"^\d{1,2}/\d{1,2}/\d{1,2}(/\d+)*/?$",              # J:1/1/1 style print marks
        r"^(leave\s*)?blank$",
        r"^\s*PMT\s*$",
        r"xtremepape|papers\.xtreme",
    )
]
CONTINUED_LINE = re.compile(r"^\(?\s*question\s+\d+\s+continued\s*\)?\.?$|^continued\b|^\(?continued( on| from)?", re.I)
BARCODE_FONT = re.compile(r"barcode|code39|code-39|c39|idautomation|3of9|ean|upc|code128", re.I)
END_MARKERS = [
    re.compile(p, re.I) for p in (
        r"^\s*total for paper\b",
        r"^\s*end of (the )?(question )?paper\b",
        r"permission to reproduce items",
        r"cambridge (assessment )?international education is part of",
        r"every reasonable effort has been made to trace",
        r"to avoid the issue of disclosure of answer",
        r"copyright acknowledgements",
        r"^\s*additional (page|space|answer space)\b",
        r"if you use the following (lined )?page",
        r"^the periodic table of (the )?elements",
    )
]
SECTION_HEADER = re.compile(
    r"^(section\s+[a-z1-9]\b|answer\s+(all|any|one|two|three|four|both|either|the)\b.*\bquestions?\b|"
    r"you must answer (one|two|all)\b)", re.I)
QNUM = re.compile(r"^(\d{1,2})\.?$")
QNUM_GLUED = re.compile(r"^(\d{1,2})\.?\(([a-z]{1,2}|[ivx]{1,4})\)$")
LABEL = re.compile(r"^\(([a-z]{1,2}|[ivx]{1,5})\)$")
ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii"]
CAM_MARK = re.compile(r"\[(\d{1,2})\]$")
CAM_TOTAL = re.compile(r"\[\s*total\s*:?\s*(\d{1,3})\s*\]", re.I)
EDX_MARK = re.compile(r"^\((\d{1,2})\)$")
EDX_TOTAL = re.compile(r"\(?\s*total\s+for\s+question\s+(\d{1,2})\s*(?:=|is|:)?\s*(\d{1,3})\s*marks?\s*\)?", re.I)
DOTS = re.compile(r"[.\u2026_]{4,}")
ANSWER_LINE = re.compile(r"^[\s.\u2026_]+$")
QHEADING = re.compile(r"^Question\s+(\d{1,2})$")          # Cambridge English: the number is a heading
SUBSET_TAG = re.compile(r"^[A-Z]{6}\+")
# marks told in words above the questions they belong to (composition papers)
SECTION_MARKS = re.compile(r"(?:total\s*marks\s*for\s*this\s*section|language\s*and\s*(?:relevant\s*)?content)\s*:\s*(\d{1,3})\b", re.I)
NUMWORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8}


def is_noise_line(ln: Line) -> bool:
    t = ln.text.strip()
    if any(BARCODE_FONT.search(w.font or "") for w in ln.words):
        return True
    return any(p.search(t) for p in NOISE_LINE)


# ---------------------------------------------------------------------------------------------
# data


@dataclass
class QStart:
    page: int
    value: int
    word: Word
    line: Line
    head: tuple = (0, 0.0)          # "Question N" papers: where the heading itself is (line may be above it)
    lift: float = 0.0               # height of a fraction, matrix, root or power reaching above the number's line


@dataclass
class Region:
    page: int
    top: float
    bottom: float


@dataclass
class Question:
    number: int
    start: QStart
    regions: list = field(default_factory=list)          # vertical bands per page (pre-trim)
    lines: list = field(default_factory=list)            # (page, Line) in reading order
    marks: list = field(default_factory=list)            # (page, top, value)
    explicit_total: int | None = None
    labels: list = field(default_factory=list)           # (page, top, x0, text)
    flags: list = field(default_factory=list)
    text: str = ""
    end: tuple = (0, 0.0)
    section_mark: int | None = None


@dataclass
class Layout:
    board: str
    pages: list
    body: dict                     # page -> [x0, top, x1, bottom]
    excluded: set                  # pages never used in a question
    noise: dict                    # page -> [(x0, top, x1, bottom)] boxes to white out
    cover: dict
    questions: list
    crop_x0: float = 0.0
    crop_x1: float = 0.0
    warnings: list = field(default_factory=list)
    gaps: list = field(default_factory=list)
    end_of_content: tuple | None = None   # (page, y)


# ---------------------------------------------------------------------------------------------
# cover


def parse_cover(pages: list, board: str) -> dict:
    t0 = pages[0].text if pages else ""
    flat = re.sub(r"\s+", " ", t0)
    out: dict = {}
    m = re.search(r"total mark(?:s)? for this paper (?:is|=)\s*(\d{1,3})", flat, re.I)
    if m:
        out["total_marks"] = int(m.group(1))
    else:
        for pg in pages[-4:]:
            m2 = re.search(r"total for paper (?:is|=)\s*(\d{1,3})\s*marks", re.sub(r"\s+", " ", pg.text), re.I)
            if m2:
                out["total_marks"] = int(m2.group(1))
    m = re.search(r"\b(\d)\s*hours?(?:\s*(?:and\s*)?(\d{1,2})\s*minutes?)?", flat, re.I)
    if m:
        out["duration_minutes"] = int(m.group(1)) * 60 + int(m.group(2) or 0)
    else:
        m = re.search(r"\b(\d{2,3})\s*minutes\b", flat, re.I)
        if m:
            out["duration_minutes"] = int(m.group(1))
    out["mcq"] = bool(re.search(r"multiple[\s-]*choice", flat, re.I)) and not re.search(
        r"structured|theory", flat, re.I)
    m = re.search(r"\banswer\s+(one|two|three|four|five|six|seven|eight|\d)\s+questions?\b", flat, re.I)
    out["answer_n"] = None
    if m:
        g = m.group(1).lower()
        out["answer_n"] = int(g) if g.isdigit() else NUMWORDS[g]
    out["choice"] = bool(out["answer_n"]) or bool(re.search(
        r"answer\s+(one|two|three|any|either)\b[^.]{0,40}\b(question|section)|\bchoose\b|\banswer either\b", flat, re.I))
    out["needs_insert"] = bool(re.search(r"\binsert\b", flat, re.I))
    # "the copy of the pre-release material on page 2": it is printed inside the paper, nothing else is needed
    own = re.sub(r"copy of the pre-?release material on page", "", flat, flags=re.I)
    out["needs_booklet"] = bool(re.search(
        r"(source|extracts?|resource|text|reading|case[\s-]?study|pre-?release)\s*(booklet|material)", own, re.I))
    out["listening"] = bool(re.search(r"\blistening\b|\baudio\b|\brecording\b", flat, re.I))
    out["computer_practical"] = bool(re.search(
        r"evidence document|source files|files? (?:are|is) (?:provided|supplied)|candidate files", flat, re.I))
    # title
    title = None
    if board == "Cambridge":
        for ln in pages[0].lines[:20] if pages else []:
            tx = ln.text.strip()
            mm = re.match(r"^(Paper\s+\d.*?)(?:\s+(?:February/March|May/June|October/November|March|June|November)\s+\d{4})?$", tx)
            if mm:
                title = mm.group(1).strip()
                break
    else:
        lines = [ln.text.strip() for ln in (pages[0].lines if pages else [])]
        for i, tx in enumerate(lines):
            if re.search(r"^(unit|paper)\s*\d", tx, re.I) and len(tx) < 90:
                title = tx
                break
        if title is None:
            for i, tx in enumerate(lines):
                if re.search(r"International Advanced (Subsidiary|Level)", tx) and i + 1 < len(lines):
                    nxt = lines[i + 1]
                    if 3 < len(nxt) < 80 and not re.search(r"paper reference|you must|time", nxt, re.I):
                        title = nxt
                        break
    if title:
        title = re.sub(r"\s+", " ", title)[:120]
    out["title"] = title
    tier = None
    if re.search(r"\(\s*core\s*\)|\bcore\b", title or "", re.I):
        tier = "core"
    elif re.search(r"\(\s*extended\s*\)|\bextended\b", title or "", re.I):
        tier = "extended"
    elif re.search(r"foundation tier", flat, re.I):
        tier = "foundation"
    elif re.search(r"higher tier", flat, re.I):
        tier = "higher"
    out["tier"] = tier
    return out


# ---------------------------------------------------------------------------------------------
# page body


def _border_box(pg: Page):
    best = None
    for (x0, top, x1, bottom, kind) in pg.graphics:
        if kind in ("rect", "curve") and (x1 - x0) > 0.75 * pg.crop_size[0] and (bottom - top) > 0.7 * pg.crop_size[1]:
            if best is None or (x1 - x0) * (bottom - top) < (best[2] - best[0]) * (best[3] - best[1]):
                best = (x0, top, x1, bottom)
    return best


def page_frame(pg: Page) -> list:
    """[x0, top, x1, bottom]: the page inside its margins or printed border, headers included."""
    dx, dy = pg.crop_offset
    cw, ch = pg.crop_size
    border = _border_box(pg)
    if border:
        return [border[0] + 2.5, border[1] + 2.5, border[2] - 2.5, border[3] - 2.5]
    return [dx + 18, dy + 18, dx + cw - 18, dy + ch - 18]


def _central(pg: Page, w: Word) -> bool:
    dx, dy = pg.crop_offset
    cw, ch = pg.crop_size
    return 0.12 * cw < (w.x0 + w.x1) / 2 - dx < 0.88 * cw and 0.06 * ch < (w.top + w.bottom) / 2 - dy < 0.94 * ch


MARGIN_WORDS = {"DO", "NOT", "WRITE", "IN", "THIS", "AREA", "MARGIN"}


def _margin_warning(pg: Page, w: Word) -> bool:
    """A word of "DO NOT WRITE IN THIS AREA / MARGIN" next to the side of the page (rotated text may read backwards)."""
    cx = (w.x0 + w.x1) / 2 - pg.crop_offset[0]
    return min(cx, pg.crop_size[0] - cx) < 0.18 * pg.crop_size[0] and bool({w.text.upper(), w.text[::-1].upper()} & MARGIN_WORDS)


def is_sideways(pg: Page) -> bool:
    """An answer page printed on its side (an accounting table): its text is rotated text in the middle of the
    page, with next to nothing upright."""
    turned = [w for w in pg.side_words if _central(pg, w)]
    upright = [ln for ln in pg.lines if not is_noise_line(ln) and not re.fullmatch(r"\d{1,3}", ln.text.strip())]
    return len(turned) >= 8 and len(upright) <= 2


def page_body(pg: Page) -> tuple[list, list]:
    """Returns ([x0, top, x1, bottom] body box, noise boxes)."""
    dx, dy = pg.crop_offset
    cw, ch = pg.crop_size
    x0, top, x1, bottom = page_frame(pg)
    noise = []
    H = ch
    for ln in pg.lines:
        rel_top = ln.top - dy
        if is_noise_line(ln):
            noise.append((ln.x0 - 1, ln.top - 1, ln.x1 + 1, ln.bottom + 1))
            if rel_top < 0.12 * H:
                top = max(top, ln.bottom + 2)
            elif rel_top > 0.84 * H:
                bottom = min(bottom, ln.top - 2)
        elif CONTINUED_LINE.match(ln.text.strip()):
            noise.append((ln.x0 - 1, ln.top - 1, ln.x1 + 1, ln.bottom + 1))
        elif re.fullmatch(r"\d{1,3}", ln.text.strip()) and len(ln.words) == 1:
            cx = (ln.x0 + ln.x1) / 2 - dx
            # a digit beside or right above other text is a power, index or numerator, not a page number
            inline = any(o is not ln and o.top < ln.bottom + 3 and o.bottom > ln.top for o in pg.lines)
            if rel_top < 0.08 * H and abs(cx - cw / 2) < 0.12 * cw and not inline:     # centred page number at the top
                top = max(top, ln.bottom + 2)
                noise.append((ln.x0 - 1, ln.top - 1, ln.x1 + 1, ln.bottom + 1))
            elif rel_top > 0.93 * H:
                bottom = min(bottom, ln.top - 2)
                noise.append((ln.x0 - 1, ln.top - 1, ln.x1 + 1, ln.bottom + 1))
    for w in pg.side_words:                               # rotated margin text; rotated labels inside stay
        if not _central(pg, w) or _margin_warning(pg, w):
            noise.append((w.x0 - 1, w.top - 1, w.x1 + 1, w.bottom + 1))
    return [x0, top, x1, bottom], noise


def is_table_page(pg: Page) -> bool:
    """A page of statistical tables (given with the formulae): its first column, 1 to 30 in bold, is not a list of
    questions."""
    low = pg.text.lower()
    if "critical values" not in low or "level of significance" not in low:
        return False
    rows = sum(bool(re.fullmatch(r"\d{1,3}", ln.words[0].text)) for ln in pg.lines if len(ln.words) >= 3)
    return rows >= 15 and not any(EDX_MARK.match(w.text) or CAM_MARK.search(w.text) for w in pg.words)


def is_blank_page(pg: Page, body) -> bool:
    if is_sideways(pg):
        return False
    content = [ln for ln in pg.lines if not is_noise_line(ln)
               and body[1] - 2 <= ln.top and ln.bottom <= body[3] + 2]
    if not content:
        gfx = [g for g in pg.graphics if g[1] >= body[1] and g[3] <= body[3] and (g[2] - g[0]) * (g[3] - g[1]) > 50
               and (g[2] - g[0]) < 0.9 * (body[2] - body[0])]
        return len(gfx) == 0
    return False


# ---------------------------------------------------------------------------------------------
# question numbers


def _candidates(layout: Layout) -> list:
    cands = []
    for pg in layout.pages:
        if pg.index == 0 or pg.index in layout.excluded:
            continue
        b = layout.body[pg.index]
        for ln in pg.lines:
            if ln.top < b[1] - 1 or ln.bottom > b[3] + 1 or is_noise_line(ln):
                continue
            w = ln.words[0]
            m = QNUM.match(w.text) or QNUM_GLUED.match(w.text)
            if not m:
                continue
            v = int(m.group(1))
            if v < 1 or v > 60:
                continue
            if w.x0 > b[0] + 0.35 * (b[2] - b[0]):
                continue
            cands.append(QStart(pg.index, v, w, ln))
    return cands


def _best_chain(cands: list) -> tuple[list, list]:
    """Longest run 1..N (consecutive values, increasing document order) in one style group.
    Returns (chain, leftovers_after_chain_in_same_group)."""
    groups: dict = {}
    for c in cands:
        key = (round(c.word.x0 / 4.0), c.word.bold, round(c.word.size))
        groups.setdefault(key, []).append(c)
    # merge groups whose x0 differ by one bin (rounding edges)
    results = []
    for key, grp in groups.items():
        near = [c for k2, g2 in groups.items() if k2[1:] == key[1:] and abs(k2[0] - key[0]) <= 1 for c in g2]
        grp = sorted(near, key=lambda c: (c.page, c.line.top))
        ok = [False] * len(grp)
        for i, c in enumerate(grp):
            if c.value == 1:
                ok[i] = True
            else:
                ok[i] = any(ok[j] and grp[j].value == c.value - 1 for j in range(i))
        vals = [c.value for i, c in enumerate(grp) if ok[i]]
        if not vals:
            continue
        top = max(vals)
        chain = []
        # earliest valid candidate with the top value, then latest predecessor for each value
        idx = min(i for i, c in enumerate(grp) if ok[i] and c.value == top)
        chain.append(grp[idx])
        for v in range(top - 1, 0, -1):
            js = [j for j in range(idx) if ok[j] and grp[j].value == v]
            idx = max(js)
            chain.append(grp[idx])
        chain.reverse()
        rest = [c for c in grp if (c.page, c.line.top) > (chain[-1].page, chain[-1].line.top)]
        results.append((key, chain, rest))
    if not results:
        return [], []
    # Question numbers are bold in both boards' layouts and sit in the left-most column; a longer
    # run further right is usually numbering inside a table or list.
    best_len = {b: max((len(c) for k, c, _ in results if k[1] == b), default=0) for b in (True, False)}

    def score(item):
        key, chain, _ = item
        bold = key[1]
        long_enough = len(chain) >= max(1, 0.4 * best_len[bold])
        return (int(bold) if best_len[True] else 0, int(long_enough), -key[0] if long_enough else 0, len(chain))
    key, chain, rest = max(results, key=score)
    return chain, rest


def _extend_over_gaps(chain: list, rest: list, warnings: list, gaps: list) -> list:
    """If numbers continue after a missing one (e.g. 1..6, 8, 9), append them and record the gap."""
    while rest:
        nxt = [c for c in rest if c.value > chain[-1].value]
        if not nxt:
            break
        v0 = min(c.value for c in nxt)
        if v0 - chain[-1].value > 3:
            break
        start = [c for c in nxt if c.value == v0][0]
        seq = [start]
        for c in rest:
            if (c.page, c.line.top) > (seq[-1].page, seq[-1].line.top) and c.value == seq[-1].value + 1:
                seq.append(c)
        gaps.append((chain[-1].value, v0))
        warnings.append(f"numbering gap between {chain[-1].value} and {v0}")
        chain = chain + seq
        rest = [c for c in rest if (c.page, c.line.top) > (seq[-1].page, seq[-1].line.top)]
    return chain


# ---------------------------------------------------------------------------------------------
# main analysis


def _fill_gaps(chain: list, cands: list, gaps: list, warnings: list) -> list:
    """A number that is missing from the run, standing in the same column between its two neighbours, is that
    question even when its type looks different (not bold, or a size off)."""
    out = chain[:1]
    for nxt in chain[1:]:
        prev = out[-1]
        between = []
        for v in range(prev.value + 1, nxt.value):
            last = between[-1] if between else prev
            fit = [c for c in cands if c.value == v and abs(c.word.x0 - prev.word.x0) < 3
                   and abs(c.word.size - prev.word.size) < 1.5
                   and (last.page, last.line.top) < (c.page, c.line.top) < (nxt.page, nxt.line.top)]
            if len(fit) != 1:
                break
            between.append(fit[0])
        if len(between) == nxt.value - prev.value - 1 and between:
            if (prev.value, nxt.value) in gaps:
                gaps.remove((prev.value, nxt.value))
                warnings.remove(f"numbering gap between {prev.value} and {nxt.value}")
            out += between
        out.append(nxt)
    return out


def _headings(layout: Layout) -> list:
    """Question starts printed as "Question N" headings. A "Read ... answer Question N" instruction
    above the heading (same page or the one before, with the texts to read after it) belongs to that
    question, so the question starts at the instruction."""
    lines = []
    for pg in layout.pages:
        if pg.index == 0 or pg.index in layout.excluded:
            continue
        b = layout.body[pg.index]
        lines += [(pg.index, ln) for ln in sorted(pg.lines, key=lambda ln: ln.top)
                  if b[1] - 1 <= ln.top and ln.bottom <= b[3] + 1 and not is_noise_line(ln)]
    out = []
    for i, (p, ln) in enumerate(lines):
        m = QHEADING.match(ln.text.strip())
        b = layout.body[p]
        if not m or not ln.words[0].bold or ln.x0 > b[0] + 0.2 * (b[2] - b[0]):
            continue
        n = int(m.group(1))
        first = (p, ln)
        for j in range(i - 1, -1, -1):
            pj, other = lines[j]
            if pj < p - 1 or QHEADING.match(other.text.strip()):
                break
            two = other.text + " " + lines[j + 1][1].text      # the sentence may wrap onto a second line
            if other.text.startswith("Read ") and re.search(rf"\bQuestions?\s+{n}(?!\d)", two):
                first = (pj, other)
                break
        layout.noise.setdefault(p, []).append((ln.x0 - 1, ln.top - 1, ln.x1 + 1, ln.bottom + 1))
        # a stand-in for the number: at the left margin, so nothing of the question is cut off
        word = replace(ln.words[0], x0=ln.x0, x1=ln.x0 - 4.0)
        out.append(QStart(first[0], n, word, first[1], (p, ln.top)))
    return out


SENTENCE_WORD = re.compile(r"^[A-Za-z]{4,}[,.;:?]?$")


def foreign_text(pg: Page, x0: float, x1: float, new_top: float, top: float) -> str | None:
    """Text between new_top and top that cannot be the upper part of a question's first line: marks,
    totals, answer lines, headers and whole sentences."""
    for ln in pg.lines:
        if not new_top < (ln.top + ln.bottom) / 2 < top or ln.x1 < x0 or ln.x0 > x1:
            continue
        t = ln.text.strip()
        if (is_noise_line(ln) or ANSWER_LINE.match(t) or SECTION_HEADER.match(t) or EDX_TOTAL.search(t)
                or CAM_TOTAL.search(t) or CAM_MARK.search(t)
                or sum(bool(SENTENCE_WORD.match(w.text)) for w in ln.words) >= 3):
            return t[:60]
    return None


def _lift(pg: Page, body: list, start: QStart, noise: list, rend) -> tuple[float, str | None]:
    """How far a fraction, matrix, root or power printed beside the number reaches above it, so that
    it is cut with its own question, not with the one before. (height, None) or (0, why unsure)."""
    if rend is None:
        return _lift_by_text(pg, body, start), None
    x0, x1, top = start.word.x1 + 1.0, body[2], start.line.top - 1.5
    new, why = crop.rise_above(rend, pg, x0, x1, top, start.line.bottom, page_frame(pg)[1], noise)
    if why is None and new < top:
        t = foreign_text(pg, x0, x1, new, top)
        why = f"other text above the first line: {t}" if t else None
    return (0.0, why) if why else (top - new, None)


def _lift_by_text(pg: Page, body: list, start: QStart) -> float:
    """The same from the text boxes alone (never past 16 pt), when the page cannot be drawn."""
    top = start.line.top
    for ln in sorted(pg.lines, key=lambda ln: -ln.top):
        if (ln.top < top and ln.bottom > top - 2.5 and top - ln.top <= 16 and start.line.top - ln.top <= 16
                and ln.top >= body[1] - 1 and ln.x0 > start.word.x1 and not is_noise_line(ln)):
            top = ln.top
    return start.line.top - top


def analyse(pages: list, board: str, rend=None) -> Layout:
    """rend: crop.Renderer of the same file, to see how far first lines reach up.
    The second, more forgiving pass only runs for papers where the first finds no questions,
    so it cannot change how any other paper is read."""
    layout = _analyse(pages, board, False, rend)
    if layout.questions:
        return layout
    # font subset tags are random letters: "EANIBY+Arial" must not count as an EAN barcode font
    for pg in pages:
        for ln in pg.lines:
            for w in ln.words:
                w.font = SUBSET_TAG.sub("", w.font or "")
    second = _analyse(pages, board, True, rend)
    return second if len(second.questions) > 1 else layout


def _analyse(pages: list, board: str, relaxed: bool, rend=None) -> Layout:
    body, noise = {}, {}
    for pg in pages:
        body[pg.index], noise[pg.index] = page_body(pg)
    layout = Layout(board, pages, body, set(), noise, parse_cover(pages, board), [])
    for pg in pages:
        if pg.rotation % 360:
            layout.excluded.add(pg.index)
            layout.warnings.append(f"page {pg.index + 1} rotated")
        elif is_blank_page(pg, body[pg.index]) or is_table_page(pg):
            layout.excluded.add(pg.index)
    layout.excluded.add(0)

    cands = _candidates(layout)
    chain, rest = _best_chain(cands)
    if relaxed and not chain and board == "Cambridge":
        heads = _headings(layout)
        if any(h.value == 1 for h in heads):
            # later questions may be plain numbers (composition choices): keep those after question 1
            one = next(h for h in heads if h.value == 1)
            key = lambda c: (c.page, c.line.top)  # noqa: E731
            numbers = [c for c in cands if c.value > 1 and c.word.bold and key(c) > key(one)
                       and abs(c.word.x0 - one.word.x0) < 4]
            merged = sorted(heads + numbers, key=key)
            chain = [one]
            for c in merged:
                if c.value == chain[-1].value + 1 and key(c) > key(chain[-1]):
                    chain.append(c)
            rest = []
    chain = _extend_over_gaps(chain, rest, layout.warnings, layout.gaps)
    chain = _fill_gaps(chain, cands, layout.gaps, layout.warnings)
    unsure_tops = {}
    for c in chain:
        if c.head == (0, 0.0) and (relaxed or rend is not None):
            c.lift, why = _lift(pages[c.page], body[c.page], c, noise[c.page], rend)
            if why:
                unsure_tops[c.value] = why
    if not chain:
        layout.warnings.append("no question numbers found")
        return layout

    # end of content: first end marker after the last question start
    last = chain[-1]
    eoc = None
    for pg in pages[last.page:]:
        if pg.index in layout.excluded and pg.index != last.page:
            continue
        for ln in pg.lines:
            if pg.index == last.page and ln.top <= last.line.top:
                continue
            if any(p.search(ln.text) for p in END_MARKERS):
                eoc = (pg.index, ln.top)
                break
        if eoc:
            break
    if eoc is None:
        lastpg = max(i for i in range(len(pages)) if i not in layout.excluded or i == last.page)
        eoc = (lastpg, body[lastpg][3])
    layout.end_of_content = eoc
    for i in range(eoc[0] + 1, len(pages)):
        layout.excluded.add(i)

    # section headers between questions
    headers = []
    for pg in pages:
        if pg.index in layout.excluded:
            continue
        for ln in pg.lines:
            if SECTION_HEADER.match(ln.text.strip()) and ln.x0 < body[pg.index][0] + 0.6 * (body[pg.index][2] - body[pg.index][0]):
                headers.append((pg.index, ln.top))

    questions = []
    for k, qs in enumerate(chain):
        if k + 1 < len(chain):
            end = (chain[k + 1].page, chain[k + 1].line.top - chain[k + 1].lift)
        else:
            end = eoc
        hs = [h for h in headers if max((qs.page, qs.line.top), qs.head) < h < end]
        if hs:
            end = min(hs)
        q = Question(qs.value, qs)
        q.end = end
        for p in range(qs.page, end[0] + 1):
            if p in layout.excluded and p != qs.page:
                continue
            b = body[p]
            top = qs.line.top - qs.lift - 1.5 if p == qs.page else b[1]
            bottom = end[1] - 1.5 if p == end[0] else b[3]
            bottom = min(bottom, b[3])
            top = max(top, b[1] if p != qs.page else b[1] - 1) if not (p == qs.page and qs.lift) else top
            if bottom - top > 4:
                q.regions.append(Region(p, top, bottom))
        if qs.value in unsure_tops:
            q.flags.append("top edge unsure: " + unsure_tops[qs.value])
        questions.append(q)
    layout.questions = questions
    _collect_content(layout)
    _section_marks(layout)
    _crop_columns(layout)
    return layout


def _section_marks(layout: Layout) -> None:
    """Marks printed once for a whole section (e.g. '[30]' under 'Section A' in composition
    papers) apply to each question of that section that shows no marks of its own."""
    edx = layout.board == "Edexcel"
    prev_end = (0, 0.0)
    current = None
    for q in layout.questions:
        found = None
        for pg in layout.pages:
            if pg.index < prev_end[0] or pg.index > q.start.page or pg.index in layout.excluded and pg.index != q.start.page:
                continue
            b = layout.body[pg.index]
            for ln in pg.lines:
                pos = (pg.index, ln.top)
                if not (prev_end <= pos < (q.start.page, q.start.line.top)):
                    continue
                said = None if edx else SECTION_MARKS.search(ln.text)
                if said:
                    found = int(said.group(1))
                for w in ln.words:
                    mm = (EDX_MARK.match(w.text) if edx else CAM_MARK.search(w.text))
                    if mm and w.x1 > b[0] + 0.7 * (b[2] - b[0]):
                        found = int(mm.group(1))
        if found:
            current = found
        if current and not q.marks and not q.explicit_total:
            q.section_mark = current
            q.flags.append("section_marks")
        prev_end = q.end
    _choice_marks(layout)


def _choice_marks(layout: Layout) -> None:
    """A list of choices with the marks printed once after the last one ("answer two questions", then
    questions 2 to 5 and "[40]"): every question of the list is worth that much."""
    total, n = layout.cover.get("total_marks"), layout.cover.get("answer_n")
    if not total or not n:
        return
    bare = []
    for q in layout.questions:
        if not q.marks and not q.explicit_total and not q.section_mark:
            bare.append(q)
            continue
        if bare and len(q.marks) == 1 and q.marks[0][2] * n == total and not q.labels \
                and all(b.start.page == q.start.page and not b.labels for b in bare):
            for b in bare:
                b.section_mark = q.marks[0][2]
                b.flags.append("section_marks")
        bare = []


def _in_region(q: Question, page: int, top: float, bottom: float) -> bool:
    for r in q.regions:
        if r.page == page and top >= r.top - 1 and bottom <= r.bottom + 1.5:
            return True
    return False


def _collect_content(layout: Layout) -> None:
    edx = layout.board == "Edexcel"
    for q in layout.questions:
        for r in q.regions:
            pg = layout.pages[r.page]
            b = layout.body[r.page]
            for ln in pg.lines:
                if not _in_region(q, r.page, ln.top, ln.bottom):
                    continue
                if is_noise_line(ln) or CONTINUED_LINE.match(ln.text.strip()):
                    continue
                if ln.x1 < b[0] - 2 or ln.x0 > b[2] + 2:
                    continue
                q.lines.append((r.page, ln))
        # marks, totals, labels
        right_zone = None
        for p, ln in q.lines:
            b = layout.body[p]
            width = b[2] - b[0]
            txt = ln.text
            m = CAM_TOTAL.search(txt)
            if m and not edx:
                q.explicit_total = int(m.group(1))
                continue
            m = EDX_TOTAL.search(txt)
            if m:
                if int(m.group(1)) == q.number:
                    q.explicit_total = int(m.group(2))
                else:
                    q.flags.append(f"total line for question {m.group(1)}")
                continue
            for w in ln.words:
                if edx:
                    mm = EDX_MARK.match(w.text)
                    if mm and w.x0 > b[0] + 0.72 * width:
                        q.marks.append((p, w.top, int(mm.group(1))))
                else:
                    mm = CAM_MARK.search(w.text)
                    if mm and w.x1 > b[0] + 0.7 * width:
                        q.marks.append((p, w.top, int(mm.group(1))))
        # part labels: first tokens of a line (after the question number / other labels)
        for p, ln in q.lines:
            toks = ln.words
            i = 0
            if ln is q.start.line:
                i = 1
                g = QNUM_GLUED.match(toks[0].text)
                if g:
                    q.labels.append((p, toks[0].top, toks[0].x1 - 8, f"({g.group(2)})"))
            while i < len(toks) and LABEL.match(toks[i].text):
                q.labels.append((p, toks[i].top, toks[i].x0, toks[i].text))
                i += 1
        # text
        parts = []
        for p, ln in q.lines:
            words = []
            for w in ln.words:
                if w is q.start.word:
                    continue
                if (CAM_MARK.search(w.text) and not edx) or (edx and EDX_MARK.match(w.text) and w.gray):
                    continue
                t = DOTS.sub(" ", w.text).strip()
                if t:
                    words.append(t)
            if words:
                parts.append(" ".join(words))
        q.text = re.sub(r"\s+", " ", " ".join(parts)).strip()


def _crop_columns(layout: Layout) -> None:
    """Common left crop edge (right of the widest question number) and right content edge."""
    xs = [q.start.word.x1 for q in layout.questions]
    left = max(xs) + 2.0
    right_vals = []
    for q in layout.questions:
        for p, ln in q.lines:
            b = layout.body[p]
            if ln.x1 <= b[2] + 2:
                right_vals.append(ln.x1)
        for r in q.regions:
            b = layout.body[r.page]
            for (x0, top, x1, bottom, kind) in layout.pages[r.page].graphics:
                if top >= r.top - 1 and bottom <= r.bottom + 1 and x1 <= b[2] + 1 and x0 >= b[0] - 1:
                    if (x1 - x0) < 0.98 * (b[2] - b[0]):
                        right_vals.append(x1)
    right = max(right_vals) + 2.5 if right_vals else max(layout.body[q.start.page][2] for q in layout.questions)
    right = min(right, max(b[2] for b in layout.body.values()) + 1)
    # content left of the common edge (other than the numbers): fall back per question
    for q in layout.questions:
        own_left = q.start.word.x1 + 2.0
        lefts = [ln.x0 for p, ln in q.lines if ln is not q.start.line and not ANSWER_LINE.match(ln.text)]
        lefts += [w.x0 for w in q.start.line.words[1:]]
        mn = min(lefts) if lefts else left
        if mn < left - 0.5:
            q.flags.append("tight_left_edge")
        if mn < own_left - 0.5:
            q.flags.append("content_left_of_number")
    layout.crop_x0 = left
    layout.crop_x1 = right


# ---------------------------------------------------------------------------------------------
# parts


@dataclass
class Part:
    key: str
    parent_key: str | None
    label: str
    display_label: str
    sort_order: int
    marks: int | None
    page: int
    text: str = ""


def build_parts(q: Question, mcq: bool) -> tuple[list, str | None]:
    """Returns (parts, problem). One part per leaf when labels and marks line up, else a single
    part for the whole question (problem says why)."""
    total = sum(v for _, _, v in q.marks) or (q.section_mark or 0)
    if mcq:
        return [Part("q", None, str(q.number), str(q.number), 1, 1, q.start.page, q.text)], None
    if total and (q.explicit_total or 0) > total:
        # "[Total: 20]" and only 10 marks found: some are printed where they cannot be read (a sideways page)
        return [Part("q", None, str(q.number), str(q.number), 1, q.explicit_total, q.start.page, q.text)], \
            "marks of a part were not read (the printed total is used)"
    if not q.labels:
        if total <= 0 and q.explicit_total:
            total = q.explicit_total
        return [Part("q", None, str(q.number), str(q.number), 1, total, q.start.page, q.text)], None
    # assign levels
    seq = []           # (page, top, kind, name)
    letter, letter_x = None, None
    for (p, top, x0, txt) in sorted(q.labels, key=lambda t: (t[0], t[1], t[2])):
        name = txt[1:-1]
        is_roman = name in ROMAN
        if is_roman and letter is not None and name == "i" and letter == "h" and letter_x is not None and abs(x0 - letter_x) < 4:
            is_roman = False
        if is_roman and name in ("v", "x") and letter in ("u", "w") and letter_x is not None and abs(x0 - letter_x) < 4:
            is_roman = False
        if is_roman and letter is None:
            seq.append((p, top, "letter_roman", name))
        elif is_roman:
            seq.append((p, top, "roman", name))
        else:
            letter, letter_x = name, x0
            seq.append((p, top, "letter", name))
    # order checks
    letters = [n for (_, _, k, n) in seq if k == "letter"]
    expect = [chr(ord("a") + i) for i in range(len(letters))]
    if letters != expect:
        return [Part("q", None, str(q.number), str(q.number), 1, total or q.explicit_total or 0, q.start.page, q.text)], "part labels out of order"
    # build nodes
    nodes = []          # dicts: key, parent, label, page, top, marks
    cur_letter = None
    romans_seen: dict = {}
    for (p, top, kind, name) in seq:
        if kind == "letter":
            cur_letter = name
            nodes.append(dict(key=name, parent=None, label=name, page=p, top=top, marks=0, kids=0))
        else:
            parent = cur_letter
            k = f"{parent}.{name}" if parent else name
            exp = romans_seen.get(parent, 0)
            if name != ROMAN[exp] if exp < len(ROMAN) else True:
                return [Part("q", None, str(q.number), str(q.number), 1, total or q.explicit_total or 0, q.start.page, q.text)], "sub-part labels out of order"
            romans_seen[parent] = exp + 1
            nodes.append(dict(key=k, parent=parent, label=name, page=p, top=top, marks=0, kids=0))
            if parent:
                for n in nodes:
                    if n["key"] == parent:
                        n["kids"] += 1
    # marks to the latest label before them
    order = [(n["page"], n["top"]) for n in nodes]
    stem_marks = 0
    for (p, top, v) in q.marks:
        idx = None
        for i, pos in enumerate(order):
            if pos <= (p, top + 2):
                idx = i
        if idx is None:
            stem_marks += v
        else:
            nodes[idx]["marks"] += v
    problem = None
    if stem_marks:
        problem = "marks before the first part label"
    for n in nodes:
        if n["kids"] == 0 and n["marks"] == 0:
            problem = problem or f"part ({n['label']}) has no marks"
        if n["kids"] > 0 and n["marks"] > 0:
            problem = problem or f"part ({n['label']}) has marks and sub-parts"
    if problem:
        return [Part("q", None, str(q.number), str(q.number), 1, total or q.explicit_total or 0, q.start.page, q.text)], problem
    # texts per part: slice the question text by label positions
    parts = []
    texts = _texts_by_label(q, nodes)
    for i, n in enumerate(nodes):
        if n["parent"]:
            disp = f"{q.number}({n['parent']})({n['label']})"
        else:
            disp = f"{q.number}({n['label']})"
        parts.append(Part(n["key"], n["parent"], n["label"], disp, i + 1,
                          None if n["kids"] else n["marks"], n["page"], texts.get(n["key"], "")))
    return parts, None


def _texts_by_label(q: Question, nodes: list) -> dict:
    marks = [(n["page"], n["top"], n["key"]) for n in nodes]
    out: dict = {n["key"]: [] for n in nodes}
    stem = []
    for p, ln in q.lines:
        key = None
        for (mp, mt, mk) in marks:
            if (mp, mt) <= (p, ln.top + 2):
                key = mk
        ws = []
        for w in ln.words:
            if w is q.start.word or LABEL.match(w.text):
                continue
            if CAM_MARK.search(w.text) or EDX_MARK.match(w.text):
                continue
            t = DOTS.sub(" ", w.text).strip()
            if t:
                ws.append(t)
        if not ws:
            continue
        (out[key] if key else stem).append(" ".join(ws))
    res = {k: re.sub(r"\s+", " ", " ".join(v)).strip() for k, v in out.items()}
    res["_stem"] = re.sub(r"\s+", " ", " ".join(stem)).strip()
    return res
