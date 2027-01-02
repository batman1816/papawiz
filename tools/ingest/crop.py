"""Renders question regions and writes the crop asset: one small PDF per question, page i =
segment i, page size = segment size in points (image fills the page at 100% scale).
Text and line art: 1-bit CCITT G4 at 250 dpi (gray fills keep a fine ordered-dither pattern).
Mostly photographic segments: grayscale JPEG (quality 60) at 200 dpi."""
from __future__ import annotations

import io

import img2pdf
import numpy as np
import pypdfium2 as pdfium
from PIL import Image

G4_DPI = 250
JPEG_DPI = 200
JPEG_QUALITY = 60
INK = 232          # any visible mark counts when trimming (gray dotted answer lines too)
PAD_PT = 3.0

# 8x8 Bayer matrix, scaled to thresholds in 1..254
_B8 = np.array([
    [0, 32, 8, 40, 2, 34, 10, 42], [48, 16, 56, 24, 50, 18, 58, 26],
    [12, 44, 4, 36, 14, 46, 6, 38], [60, 28, 52, 20, 62, 30, 54, 22],
    [3, 35, 11, 43, 1, 33, 9, 41], [51, 19, 59, 27, 49, 17, 57, 25],
    [15, 47, 7, 39, 13, 45, 5, 37], [63, 31, 55, 23, 61, 29, 53, 21]], dtype=np.float32)
_BAYER = ((_B8 + 0.5) / 64.0 * 254 + 1).astype(np.uint8)
_LINE_SCREEN = np.array([255 * (1 - t) for t in (0.125, 0.625, 0.375, 0.875)], dtype=np.int16)


class Renderer:
    def __init__(self, path: str):
        self.doc = pdfium.PdfDocument(path)
        self._cache: dict = {}

    def close(self):
        self._cache.clear()
        self.doc.close()

    def page(self, index: int, dpi: int, crisp: bool) -> np.ndarray:
        key = (index, dpi, crisp)
        if key not in self._cache:
            if len(self._cache) > 6:
                self._cache.pop(next(iter(self._cache)))
            pg = self.doc[index]

            def draw(sharp: bool) -> np.ndarray:
                bm = pg.render(scale=dpi / 72.0, grayscale=True, no_smoothtext=sharp, no_smoothpath=sharp,
                               no_smoothimage=False, may_draw_forms=True)
                return np.array(bm.to_pil().convert("L"))
            arr = keep_hairlines(draw(True), draw(False)) if crisp else draw(False)
            pg.close()
            self._cache[key] = arr
        return self._cache[key]


def keep_hairlines(sharp: np.ndarray, soft: np.ndarray) -> np.ndarray:
    """A rule thinner than a pixel can fall between two pixel rows and vanish from the sharp drawing (a line of a
    diagram, the side of a table). The soft drawing shows it in gray: what has no sharp ink near it is taken from there."""
    lost = soft < 200
    if lost.any():
        lost &= ~_box_any(sharp < 215, 5)
    return np.where(lost, soft, sharp) if lost.any() else sharp


def _box_px(box, off, s, shape):
    x0, top, x1, bottom = box
    dx, dy = off
    c0 = max(0, int(round((x0 - dx) * s)))
    c1 = min(shape[1], int(round((x1 - dx) * s)))
    r0 = max(0, int(round((top - dy) * s)))
    r1 = min(shape[0], int(round((bottom - dy) * s)))
    return r0, r1, c0, c1


def cut_region(rend: Renderer, page, x0, top, x1, bottom, dpi, crisp, noise_boxes):
    """Returns the grayscale array of the region with noise boxes painted white."""
    arr = rend.page(page.index, dpi, crisp)
    s = dpi / 72.0
    r0, r1, c0, c1 = _box_px((x0, top, x1, bottom), page.crop_offset, s, arr.shape)
    out = arr[r0:r1, c0:c1].copy()
    for nb in noise_boxes:
        if nb[2] < x0 or nb[0] > x1 or nb[3] < top or nb[1] > bottom:
            continue
        a0, a1, b0, b1 = _box_px((max(nb[0], x0), max(nb[1], top), min(nb[2], x1), min(nb[3], bottom)),
                                 page.crop_offset, s, arr.shape)
        out[max(0, a0 - r0):max(0, a1 - r0), max(0, b0 - c0):max(0, b1 - c0)] = 255
    return out


def ink_rows(gray: np.ndarray) -> np.ndarray:
    return np.where((gray < INK).sum(axis=1) >= 2)[0]


def trim_vertical(page, x0, top, x1, bottom, rend, noise_boxes, keep_bottom=False):
    """Shrinks [top, bottom] to the ink inside the column (plus padding). None if empty."""
    dpi = 100
    g = cut_region(rend, page, x0, top, x1, bottom, dpi, False, noise_boxes)
    rows = ink_rows(g)
    if rows.size == 0:
        return None
    s = dpi / 72.0
    first = rows[0]
    ink = g < INK
    thin = ink[:, ink.mean(axis=0) < 0.97].any(axis=1)          # but not a page rule running through
    while first > 0 and thin[first - 1]:
        first -= 1
    if rows[0] - first < 4:            # only for a lone upright hairline (axis, wall), one pixel wide
        first = rows[0]
    t = top + first / s - PAD_PT
    b = top + (rows[-1] + 1) / s + PAD_PT
    return max(top, t), (bottom if keep_bottom else min(bottom, b))


# ---------------------------------------------------------------- how far a first line reaches up

RISE_DPI = 150
RISE_NEAR = 2.5        # points above the usual top edge where ink means the edge may cut something
RISE_LINK = 3.0        # points of white between two pieces of one formula (numerator, bar, power)
RISE_RULE = 60.0       # an upright line reaching this far below the top edge is a border
RISE_CLEAR = 2.0       # points of white there must be above the whole formula
RISE_SIDE = 3.0        # the same, sideways
RISE_MAX = 60.0        # taller than this is a figure or the question before, not a formula


def ink_near_top(rend: Renderer, page, x0, x1, top, noise_boxes=()) -> bool:
    """The cheap test: is there ink at or just above the top edge?"""
    g = cut_region(rend, page, x0, top - RISE_NEAR, x1, top, 100, False, noise_boxes)
    return bool((g < INK).any())


def page_rules(rend: Renderer, page, x0, x1, top, dpi, noise_boxes=()) -> np.ndarray:
    """Pixel columns with an upright line that runs on far below `top`: a border or rule of the page,
    not a bracket of a formula."""
    g = cut_region(rend, page, x0, top, x1, top + RISE_RULE, dpi, False, noise_boxes)
    if g.shape[0] < RISE_RULE * dpi / 72.0 - 2:
        return np.zeros(g.shape[1], dtype=bool)
    return _spread((g < INK).mean(axis=0) > 0.97, 1)


def _spread(row: np.ndarray, n: int) -> np.ndarray:
    """Every True in a row widened by n pixels to both sides."""
    c = np.concatenate(([0], np.cumsum(row)))
    i = np.arange(row.size)
    return c[np.minimum(row.size, i + n + 1)] - c[np.maximum(0, i - n)] > 0


def _joined(row: np.ndarray, seeds: np.ndarray, n: int) -> np.ndarray:
    """The parts of a row of ink that hold a seed, taking gaps of up to 2n pixels as joined."""
    wide = _spread(row, n)
    run = np.cumsum(np.diff(np.concatenate(([0], wide.astype(np.int8)))) == 1)
    return row & np.isin(run, np.unique(run[seeds]))


def rise_above(rend: Renderer, page, x0, x1, top, line_bottom, floor, noise_boxes=()) -> tuple[float, str | None]:
    """Where the top edge of a question must be so that its first line (from `top` to
    `line_bottom`) is whole. Fractions, matrices, roots and powers reach above the line that carries
    the question number: their ink is followed upwards from that line, piece by piece, never above
    `floor` (the page header). Returns (new top, None), or (top, reason) when it is not certain what
    the ink above belongs to. Without such ink the top comes back unchanged."""
    if not ink_near_top(rend, page, x0, x1, top, noise_boxes):
        return top, None
    s = RISE_DPI / 72.0
    lo = max(floor, top - RISE_MAX)
    if top - lo < 1:
        return top, "ink at the page header"
    ink = cut_region(rend, page, x0, lo, x1, line_bottom, RISE_DPI, False, noise_boxes) < INK
    k = min(int(round((top - lo) * s)), ink.shape[0] - 1)
    ink[:, page_rules(rend, page, x0, x1, top, RISE_DPI, noise_boxes)] = False
    if not ink[max(0, k - int(RISE_NEAR * s)):k].any():
        return top, None
    link, side = max(1, int(RISE_LINK * s)), max(1, int(RISE_SIDE * s))
    linked = np.zeros_like(ink)
    linked[k:] = ink[k:]
    first = k
    while True:
        for r in range(k - 1, -1, -1):
            seeds = ink[r] & _spread(linked[r + 1:r + 1 + link].any(axis=0), side)
            if seeds.any():
                linked[r] |= _joined(ink[r], seeds, side // 2)
        rows = np.where(linked[:k].any(axis=1))[0]
        if not rows.size:
            return top, "ink above the line is not joined to it"
        cols = np.where(linked[:k].any(axis=0))[0]
        a, b = max(0, cols[0] - side), cols[-1] + side + 1
        linked[rows[0]:k, a:b] |= ink[rows[0]:k, a:b]   # what stands between brackets belongs to them
        if rows[0] == first:
            break
        first = rows[0]
    if first <= 1:
        return top, "ink runs into the page header" if lo == floor else "ink above the line is too tall"
    if (ink[first:k] & ~linked[first:k]).any():
        return top, "other ink beside the formula"
    above = np.where(ink[:first].any(axis=1))[0]
    room = (first - 1 - above[-1]) / s if above.size else first / s
    if room < RISE_CLEAR:
        return top, "other ink right above the formula"
    return lo + first / s - min(PAD_PT, room - 0.5), None


def photo_fraction(page, x0, top, x1, bottom) -> float:
    """Share of the region covered by embedded raster images."""
    area = max(1.0, (x1 - x0) * (bottom - top))
    cov = 0.0
    for (gx0, gt, gx1, gb, kind) in page.graphics:
        if kind != "image":
            continue
        ix0, it, ix1, ib = max(gx0, x0), max(gt, top), min(gx1, x1), min(gb, bottom)
        if ix1 > ix0 and ib > it:
            cov += (ix1 - ix0) * (ib - it)
    return min(1.0, cov / area)


def _box_any(mask: np.ndarray, k: int) -> np.ndarray:
    """True where a k x k window (centred) contains any True pixel (binary dilation)."""
    pad = k // 2
    m = np.pad(mask.astype(np.int32), pad)
    ii = m.cumsum(0).cumsum(1)
    ii = np.pad(ii, ((1, 0), (1, 0)))
    h, w = mask.shape
    s = ii[k:k + h, k:k + w] - ii[0:h, k:k + w] - ii[k:k + h, 0:w] + ii[0:h, 0:w]
    return s > 0


def _opening(mask: np.ndarray, k: int) -> np.ndarray:
    """Binary opening: keeps only parts of the mask at least k pixels thick."""
    eroded = ~_box_any(~mask, k)
    return _box_any(eroded, k)


def photo_boxes_px(page, x0, top, x1, bottom, dpi) -> list:
    """Embedded raster images inside the region, as pixel boxes of the cut region."""
    sc = dpi / 72.0
    out = []
    for (gx0, gt, gx1, gb, kind) in page.graphics:
        if kind != "image":
            continue
        ix0, it, ix1, ib = max(gx0, x0), max(gt, top), min(gx1, x1), min(gb, bottom)
        if ix1 - ix0 > 20 and ib - it > 20:
            out.append((int((ix0 - x0) * sc), int((it - top) * sc), int((ix1 - x0) * sc) + 1, int((ib - top) * sc) + 1))
    return out


def binarize(gray: np.ndarray, photo_boxes=()) -> Image.Image:
    """Crisp black/white. Gray *areas* (shading, photos in vector papers) get an ordered dither;
    thin gray strokes (graph-paper grids, gray mark labels, dotted lines) become solid black
    lines instead, because dithered hairlines look ragged and compress badly in G4."""
    h, w = gray.shape
    g = gray.astype(np.int16)
    mid = (g >= 110) & (g < 235)
    thick = _opening(mid, 7) if mid.any() else mid
    near = _box_any(thick, 9) if thick.any() else thick
    # Horizontal line screen (1-D ordered dither down the rows): rows inside a fill are uniform,
    # which CCITT G4 codes almost for free, unlike a 2-D dot pattern.
    th = _LINE_SCREEN[np.arange(h) % 4][:, None]
    thin = mid & ~near & (g < 215)
    # Light hairlines (grids) are thinned to 1 px so they stay lighter than the black content.
    up = np.zeros_like(thin); up[1:] = thin[:-1]
    left = np.zeros_like(thin); left[:, 1:] = thin[:, :-1]
    thin_keep = thin & ((g < 150) | ~up | ~left)
    black = (g < 110) | thin_keep | (near & mid & (g < th))
    for (bx0, bt, bx1, bb) in photo_boxes:      # photographs: error-diffusion dither
        sub = gray[bt:bb, bx0:bx1]
        if sub.size:
            # dither at half resolution and repeat each dot 2x2: G4 codes repeated rows cheaply
            sh, sw = sub.shape
            small = Image.fromarray(sub, mode="L").resize((max(1, sw // 2), max(1, sh // 2)), Image.Resampling.BOX)
            dots = np.asarray(small.convert("1")) == 0
            big = np.repeat(np.repeat(dots, 2, axis=0), 2, axis=1)
            fill = np.zeros((sh, sw), dtype=bool)
            fill[:big.shape[0], :big.shape[1]] = big[:sh, :sw]
            black[bt:bb, bx0:bx1] = fill
    img = Image.fromarray(np.where(black, 0, 255).astype(np.uint8), mode="L").convert("1", dither=Image.Dither.NONE)
    return img


def encode_segments(rend: Renderer, segs: list, noise: dict) -> tuple[bytes, list, str]:
    """segs: [{page: Page, x0, top, x1, bottom}] -> (pdf bytes, meta segments, encoding)."""
    images, meta, kinds = [], [], []
    for sg in segs:
        pg = sg["page"]
        rend_ = sg.get("rend") or rend
        noise_ = sg["noise"] if "noise" in sg else noise.get(pg.index, [])
        photo = photo_fraction(pg, sg["x0"], sg["top"], sg["x1"], sg["bottom"]) > 0.30
        if photo:
            gray = cut_region(rend_, pg, sg["x0"], sg["top"], sg["x1"], sg["bottom"], JPEG_DPI, False, noise_)
            im = Image.fromarray(gray, mode="L")
            buf = io.BytesIO()
            im.save(buf, format="JPEG", quality=JPEG_QUALITY, optimize=True, dpi=(JPEG_DPI, JPEG_DPI))
            dpi, kind = JPEG_DPI, "jpeg"
        else:
            gray = cut_region(rend_, pg, sg["x0"], sg["top"], sg["x1"], sg["bottom"], G4_DPI, True, noise_)
            im = binarize(gray, photo_boxes_px(pg, sg["x0"], sg["top"], sg["x1"], sg["bottom"], G4_DPI))
            buf = io.BytesIO()
            im.save(buf, format="TIFF", compression="group4", dpi=(G4_DPI, G4_DPI))
            dpi, kind = G4_DPI, "g4"
        images.append(buf.getvalue())
        kinds.append(kind)
        w_pt = round(im.size[0] * 72.0 / dpi, 2)
        h_pt = round(im.size[1] * 72.0 / dpi, 2)
        meta.append({"page": pg.index + 1,
                     "bbox": [round(sg["x0"], 2), round(sg["top"], 2), round(sg["x1"], 2), round(sg["bottom"], 2)],
                     "w_pt": w_pt, "h_pt": h_pt, "dpi": dpi, "encoding": kind,
                     **({"doc": sg["doc"]} if sg.get("doc") else {})})
    pdf = img2pdf.convert(images)      # page size from each image's own dpi
    enc = kinds[0] if len(set(kinds)) == 1 else "mixed"
    return pdf, meta, enc
