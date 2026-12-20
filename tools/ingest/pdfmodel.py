"""Page model built from pdfplumber: words with font data grouped into text lines, graphic
object boxes, and the page geometry. Coordinates are PDF points with a top-left origin, as
pdfplumber reports them (relative to the MediaBox)."""
from __future__ import annotations

import re
from dataclasses import dataclass, field

import pdfplumber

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


def load(path: str, max_pages: int = 80) -> list:
    pages = []
    with pdfplumber.open(path) as pdf:
        for i, p in enumerate(pdf.pages[:max_pages]):
            try:
                raw = p.extract_words(extra_attrs=["fontname", "size", "upright", "non_stroking_color"],
                                      keep_blank_chars=False, x_tolerance=1.5, y_tolerance=2)
            except Exception:
                raw = []
            words, side = [], []
            for w in raw:
                t = w["text"]
                if not t.strip():
                    continue
                ww = Word(t, w["x0"], w["x1"], w["top"], w["bottom"], w.get("fontname", ""),
                          float(w.get("size") or 0), bool(BOLD_RE.search(w.get("fontname", "") or "")),
                          _is_gray(w.get("non_stroking_color")))
                (words if w.get("upright", True) else side).append(ww)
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
