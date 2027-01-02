"""Page model built from pdfplumber: words with font data grouped into text lines, graphic
object boxes, and the page geometry. Coordinates are PDF points with a top-left origin, as
pdfplumber reports them (relative to the MediaBox)."""
from __future__ import annotations

import re
from dataclasses import dataclass, field

import pdfplumber

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ocr  # noqa: E402

BOLD_RE = re.compile(r"bold|black|heavy|semibold|demi|-b$|,b$|-bd|\.b$", re.I)


@dataclass
class Word:
    text: str
    x0: float
    x1: float
    top: float
    bottom: float
    font: str
    size: float
    bold: bool
    gray: bool          # drawn in a light/grey colour (e.g. Edexcel marks)

    @property
    def cy(self):
        return (self.top + self.bottom) / 2


@dataclass
class Line:
    words: list
    top: float
    bottom: float
    x0: float
    x1: float

    @property
    def text(self) -> str:
        return " ".join(w.text for w in self.words)


@dataclass
class Page:
    index: int            # 0-based
    width: float
    height: float
    words: list           # upright words
    lines: list
    side_words: list      # non-upright words (margin text)
    graphics: list        # (x0, top, x1, bottom, kind)
    crop_offset: tuple    # (dx, dy): pdfplumber coords -> rendered CropBox coords
    crop_size: tuple      # (w, h) of the CropBox in points
    rotation: int = 0
    tags: set = field(default_factory=set)

    @property
    def text(self) -> str:
        return "\n".join(l.text for l in self.lines)


def _is_gray(color) -> bool:
    if color is None:
        return False
    try:
        vals = list(color) if isinstance(color, (list, tuple)) else [color]
    except TypeError:
        return False
    vals = [v for v in vals if isinstance(v, (int, float))]
    if len(vals) == 1:          # DeviceGray: 0 black .. 1 white
        return 0.25 < vals[0] < 0.95
    if len(vals) == 3:          # RGB
        return min(vals) > 0.25 and max(vals) - min(vals) < 0.15
    if len(vals) == 4:          # CMYK: K channel
        c, m, y, k = vals
        return max(c, m, y) < 0.15 and 0.05 < k < 0.75
    return False


def group_lines(words: list, ytol: float = 2.5) -> list:
    ws = sorted(words, key=lambda w: (round(w.cy), w.x0))
    lines: list = []
    for w in ws:
        placed = False
        for ln in reversed(lines[-4:]):
            if abs(((ln.top + ln.bottom) / 2) - w.cy) <= max(ytol, 0.35 * (w.bottom - w.top)):
                ln.words.append(w)
                ln.top = min(ln.top, w.top)
                ln.bottom = max(ln.bottom, w.bottom)
                ln.x0 = min(ln.x0, w.x0)
                ln.x1 = max(ln.x1, w.x1)
                placed = True
                break
        if not placed:
            lines.append(Line([w], w.top, w.bottom, w.x0, w.x1))
    for ln in lines:
        ln.words.sort(key=lambda w: w.x0)
    lines.sort(key=lambda l: (l.top, l.x0))
    return lines


def _ocr_words(rows: list) -> list:
    """OCR rows -> Words with uniform font data (size/bold are unknown, so keep them constant)."""
    return [Word(t, x0, x1, top, bottom, "ocr", 11.0, False, False) for t, x0, top, x1, bottom in rows]


def _code(c: dict) -> tuple:
    return (c.get("fontname", ""), c["text"])


def _level(c: dict) -> dict:
    """The character's box set around its baseline: these fonts state heights that put the box as much as 7 pt
    below the ink, which would cut the top off a question."""
    if not c.get("upright", True) or "matrix" not in c:
        return dict(c)
    base = c["top"] + c["y1"] - c["matrix"][5]
    size = float(c.get("size") or 10)
    top = base - 0.72 * size
    return {**c, "top": top, "bottom": base + 0.22 * size, "doctop": c["doctop"] + top - c["top"]}


def _words_of(raw: list, side_ok: bool = True) -> tuple[list, list]:
    words, side = [], []
    for w in raw:
        t = w["text"]
        if not t.strip():
            continue
        ww = Word(t, w["x0"], w["x1"], w["top"], w["bottom"], w.get("fontname", ""),
                  float(w.get("size") or 0), bool(BOLD_RE.search(w.get("fontname", "") or "")),
                  _is_gray(w.get("non_stroking_color")))
        (words if w.get("upright", True) else side).append(ww)
    return words, side


def _extract(page_or_chars) -> list:
    kw = dict(extra_attrs=["fontname", "size", "upright", "non_stroking_color"],
              keep_blank_chars=False, x_tolerance=1.5, y_tolerance=2)
    if isinstance(page_or_chars, list):
        return pdfplumber.utils.extract_words(page_or_chars, **kw)
    return page_or_chars.extract_words(**kw)


def load(path: str, max_pages: int = 80, only: set | None = None) -> list:
    """only: 0-based page numbers to read (the others are left out of the list)."""
    pages = []
    garbled = {}
    coded, inner = {}, {}
    with pdfplumber.open(path) as pdf:
        for i, p in enumerate(pdf.pages[:max_pages]):
            if only is not None and i not in only:
                continue
            try:
                raw = _extract(p)
            except Exception:
                raw = []
            words, side = _words_of(raw)
            if words and ocr.is_garbled([w.text for w in words + side]) and not getattr(p, "rotation", 0):
                words, side = [], []
                mb0, cb0 = p.mediabox, getattr(p, "cropbox", None) or p.mediabox
                garbled[i] = (float(cb0[0]) - float(mb0[0]), float(mb0[3]) - float(cb0[3]))
                coded[i] = [_level(c) for c in p.chars]
                # what OCR also leaves out: edge bars and the barcode band at the top
                inner[i] = [(_code(c), c["x0"], c["top"], c["x1"], c["bottom"]) for c in coded[i]
                            if c.get("upright", True) and c["top"] >= 34 and c["x1"] >= 22 and c["x0"] <= float(p.width) - 24
                            and c["top"] <= float(p.height) - 8]
            gfx = []
            for kind, objs in (("rect", p.rects), ("line", p.lines), ("curve", p.curves), ("image", p.images)):
                for o in objs:
                    try:
                        gfx.append((float(o["x0"]), float(o["top"]), float(o["x1"]), float(o["bottom"]), kind))
                    except (KeyError, TypeError, ValueError):
                        pass
            mb = p.mediabox
            cb = getattr(p, "cropbox", None) or mb
            # pdfplumber: x relative to MediaBox x0, top relative to MediaBox top.
            dx = float(cb[0]) - float(mb[0])
            dy = float(mb[3]) - float(cb[3])
            pages.append(Page(i, float(p.width), float(p.height), words, group_lines(words), side, gfx,
                              (dx, dy), (float(cb[2]) - float(cb[0]), float(cb[3]) - float(cb[1])),
                              int(getattr(p, "rotation", 0) or 0)))
    if garbled:
        if not ocr.available():
            raise RuntimeError("text layer is scrambled and tesseract is not installed (apt install tesseract-ocr)")
        by_index = {pg.index: pg for pg in pages}
        found = ocr.decode(path, {i: (garbled[i], inner[i]) for i in garbled})
        if found is not None:
            mapping, bold = found
            for i in garbled:
                pg = by_index[i]
                # the same characters with the right letters; one that was never learnt is left out
                chars = [{**c, "text": mapping.get(_code(c), " ")} for c in coded[i]]
                heavy = {(c["x0"], c["top"]) for c in coded[i] if _code(c) in bold}
                pg.words, pg.side_words = _words_of(_extract(chars))
                for w in pg.words:                  # a word that begins with a bold digit: a question number
                    w.bold = w.bold or (w.x0, w.top) in heavy
                pg.lines = group_lines(pg.words)
                pg.tags.add("decoded")
        else:
            for i, rows in ocr.ocr_pages(path, garbled).items():
                pg = by_index[i]
                pg.words = _ocr_words(rows)
                pg.lines = group_lines(pg.words)
                pg.tags.add("ocr")
    return pages


def dump(path: str, pages_wanted=None, width: int = 90) -> None:
    for pg in load(path):
        if pages_wanted and pg.index + 1 not in pages_wanted:
            continue
        print(f"=== page {pg.index + 1} {pg.width:.0f}x{pg.height:.0f} crop_off={pg.crop_offset} "
              f"side={len(pg.side_words)} gfx={len(pg.graphics)}")
        for ln in pg.lines:
            w0 = ln.words[0]
            flag = ("B" if w0.bold else "-") + ("g" if w0.gray else "-")
            print(f"{ln.x0:6.1f} {ln.x1:6.1f} {ln.top:6.1f} {w0.size:4.1f}{flag} {ln.text[:width]}")


if __name__ == "__main__":
    import sys
    want = {int(x) for x in sys.argv[2].split(",")} if len(sys.argv) > 2 else None
    dump(sys.argv[1], want)
