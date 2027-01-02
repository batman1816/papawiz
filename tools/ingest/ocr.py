"""OCR fallback for pages whose text layer is scrambled (custom font encodings, e.g. the 2025 Cambridge
papers). Free and local: tesseract CLI (apt `tesseract-ocr`) + pypdfium2 for rendering. Only words and
their boxes are replaced; the crops are still cut from the PDF's own vector/raster drawing."""
from __future__ import annotations

import os
import re
import shutil
import subprocess
import tempfile
import threading
from concurrent.futures import ThreadPoolExecutor

DPI = 300
PARALLEL = int(os.environ.get("PAPAWIZ_OCR_PARALLEL", "2"))     # tesseract processes per paper
PSMS = ("4", "6", "11")
_BAD = re.compile("[\uff00-\uffef\ue000-\uf8ff\ufffd\u0080-\u009f]")
_PUNCT = set("[]()+-=%\u00b0\u00d7\u00f7\u00a3$\u00b1<>/,.:;?!\u2212\u2013")
_STOP = {"the", "of", "and", "is", "a", "to", "in", "for", "that", "on", "are", "with", "as", "by", "from", "this", "marks", "answer"}


def available() -> bool:
    return shutil.which("tesseract") is not None


def is_garbled(texts: list) -> bool:
    """texts: the page's word strings. True when the text layer is unusable."""
    joined = "".join(texts)
    if len(joined) < 30:
        return False
    if joined.count("(cid:") * 6 > len(joined) * 0.5:
        return True
    bad = len(_BAD.findall(joined))
    if bad > 0.25 * len(joined):
        return True
    # substituted-letter fonts: plain ASCII but no ordinary English words on a text-heavy page
    if len(texts) >= 60:
        low = [t.lower().strip(".,;:()") for t in texts]
        if sum(1 for t in low if t in _STOP) == 0:
            return True
    return False


def _tsv(png: str, psm: str = "4") -> list:
    env = dict(os.environ, OMP_THREAD_LIMIT="1")
    r = subprocess.run(["tesseract", png, "stdout", "--psm", psm, "-l", "eng", "tsv"],
                       capture_output=True, text=True, timeout=180, env=env)
    out = []
    for ln in r.stdout.splitlines()[1:]:
        c = ln.split("\t")
        if len(c) < 12 or c[0] != "5" or not c[11].strip():
            continue
        try:
            conf = float(c[10])
        except ValueError:
            continue
        if conf < 20:
            continue
        out.append((c[11].strip(), int(c[6]), int(c[7]), int(c[8]), int(c[9])))
    return out


def _overlaps(r, rows) -> bool:
    _, l, t, w, h = r
    cx, cy = l + w / 2, t + h / 2
    return any(l2 - 2 <= cx <= l2 + w2 + 2 and t2 - 2 <= cy <= t2 + h2 + 2 for _, l2, t2, w2, h2 in rows)


# pdfium is not thread-safe: opening/rendering from two threads at once can corrupt its global state
# for the rest of the process (every later PdfDocument() then fails with "Data format error").
_PDFIUM_LOCK = threading.Lock()


def ocr_page(pdf_path: str, index: int, crop_offset: tuple, scale: float = DPI / 72.0, psms: tuple = PSMS) -> list:
    """Returns [(text, x0, top, x1, bottom)] in pdfplumber coordinates (points, top-left origin)."""
    import pypdfium2 as pdfium
    with _PDFIUM_LOCK:
        pdf = pdfium.PdfDocument(pdf_path)
        try:
            img = pdf[index].render(scale=scale).to_pil().convert("L")
        finally:
            pdf.close()
    with tempfile.TemporaryDirectory() as td:
        png = os.path.join(td, "p.png")
        img.save(png)
        rows = _tsv(png, psms[0])
        for psm in psms[1:]:       # second pass finds numbers/marks the first one drops; keep non-overlapping
            rows += [r for r in _tsv(png, psm) if not _overlaps(r, rows)]
    dx, dy = crop_offset
    k = 1.0 / scale
    wpt, hpt = img.size[0] * k, img.size[1] * k
    keep = []
    for t, l, tp, w, h in rows:
        x0, y0, x1, y1 = l * k, tp * k, (l + w) * k, (tp + h) * k
        if x0 > wpt - 24 or x1 < 22 or y0 < 34 or y0 > hpt - 8:      # page-edge bars, barcode band
            continue
        if not re.search(r"[A-Za-z0-9]", t) and t not in _PUNCT:      # speckle read as symbols
            continue
        keep.append((t, x0 + dx, y0 + dy, x1 + dx, y1 + dy))
    return keep


def ocr_pages(pdf_path: str, jobs: dict, workers: int = PARALLEL) -> dict:
    """jobs: {page index: crop_offset} -> {page index: rows}."""
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = {i: ex.submit(ocr_page, pdf_path, i, off) for i, off in jobs.items()}
        return {i: f.result() for i, f in futs.items()}


# ---------------------------------------------------------------- decoding a scrambled text layer
# Most scrambled papers are not pictures: the text layer is whole, only every character is written with the
# wrong code, the same wrong code each time. OCR is then needed just to learn which code means which letter:
# where the characters under an OCR word are as many as its letters, each pair is one vote.

DECODE_PAGES = 8          # pages read at first; more only while characters are still unknown
MIN_AGREE = 0.6           # share of the votes the winning letter needs
MIN_EXPLAINED = 0.95      # share of the inked characters that must have a known letter


def vote(chars: list, rows: list, votes: dict) -> None:
    """chars: [(code, x0, top, x1, bottom)] of one page, code = (font, text); rows: its OCR rows."""
    by_line: dict = {}
    for c in chars:
        by_line.setdefault(int((c[2] + c[4]) / 2 // 20), []).append(c)
    for text, x0, top, x1, bottom in rows:
        inside = []
        for k in range(int(top // 20), int(bottom // 20) + 1):
            inside += [c for c in by_line.get(k, [])
                       if x0 - 0.5 <= (c[1] + c[3]) / 2 <= x1 + 0.5 and top - 1.5 <= (c[2] + c[4]) / 2 <= bottom + 1.5]
        if len(inside) != len(text):
            continue
        for c, letter in zip(sorted(inside, key=lambda c: c[1]), text):
            votes.setdefault(c[0], {}).setdefault(letter, 0)
            votes[c[0]][letter] += 1


def table(votes: dict) -> dict:
    """votes -> {code: letter}, only the letters that are clear."""
    out = {}
    for code, v in votes.items():
        letter, n = max(v.items(), key=lambda kv: kv[1])
        if n >= MIN_AGREE * sum(v.values()):
            out[code] = letter
    return out


def _ink(pdf_path: str, pages: dict, codes: set) -> dict:
    """Codes judged by their ink: none at all is a space (" "), only a low speck a full stop (".")."""
    import pypdfium2 as pdfium
    seen: dict = {}
    for i, (off, chars) in pages.items():
        for c in chars:
            if c[0] in codes and len(seen.setdefault(c[0], [])) < 5:
                seen[c[0]].append((i, off, c))
    images, out = {}, {}
    scale = 100 / 72.0
    with _PDFIUM_LOCK:
        pdf = pdfium.PdfDocument(pdf_path)
        try:
            for code, found in seen.items():
                heights = []
                for i, (dx, dy), (_, x0, top, x1, bottom) in found:
                    if i not in images:
                        images[i] = pdf[i].render(scale=scale).to_pil().convert("L")
                    w = (x1 - x0) * 0.15
                    box = (int((x0 - dx + w) * scale), int((top - dy) * scale),
                           max(int((x1 - dx - w) * scale), int((x0 - dx + w) * scale) + 1), int((bottom - dy) * scale))
                    ink = images[i].crop(box).point(lambda v: 255 if v < 128 else 0).getbbox()
                    heights.append(None if ink is None else ink[1] / max(1, box[3] - box[1]))
                if heights.count(None) * 2 > len(heights):
                    out[code] = " "
                elif heights and all(h is None or h > 0.6 for h in heights):
                    out[code] = "."
        finally:
            pdf.close()
    return out


BOLD_LEFT = 0.06          # share of the ink left after shaving a thin stroke away; regular type keeps next to none


def stroke(glyph, em: float) -> float:
    """How much of one character picture is thicker than a regular stroke (about 0.09 em; bold is about 0.14)."""
    from PIL import ImageFilter
    ink = glyph.point(lambda v: 0 if v < 128 else 255)
    have = ink.histogram()[0]
    thick = ink.filter(ImageFilter.MaxFilter(int(0.1 * em) | 1)).histogram()[0]      # the lighter colour grows
    return thick / have if have else 0.0


def _bold(pdf_path: str, pages: dict, mapping: dict) -> set:
    """The codes of bold digits. One font name holds both weights, so only the ink tells them apart, and the
    question numbers are the bold ones."""
    import pypdfium2 as pdfium
    first: dict = {}
    for i, (off, chars) in pages.items():
        for c in chars:
            if c[0] not in first and str(mapping.get(c[0], "")).isdigit():
                first[c[0]] = (i, off, c)
    images, out = {}, set()
    scale = DPI / 72.0
    with _PDFIUM_LOCK:
        pdf = pdfium.PdfDocument(pdf_path)
        try:
            for code, (i, (dx, dy), (_, x0, top, x1, bottom)) in first.items():
                if i not in images:
                    images[i] = pdf[i].render(scale=scale).to_pil().convert("L")
                glyph = images[i].crop((int((x0 - dx) * scale), int((top - dy) * scale),
                                        int((x1 - dx) * scale) + 1, int((bottom - dy) * scale) + 1))
                if stroke(glyph, (bottom - top) / 0.94 * scale) > BOLD_LEFT:
                    out.add(code)
        finally:
            pdf.close()
    return out


def _alone(pdf_path: str, pages: dict, codes: set) -> dict:
    """A character the page reading never saw, cut out and read by itself; only when two copies agree or
    it is the only one."""
    import pypdfium2 as pdfium
    seen: dict = {}
    for i, (off, chars) in pages.items():
        for c in chars:
            if c[0] in codes and len(seen.setdefault(c[0], [])) < 3:
                seen[c[0]].append((i, off, c))
    out, images = {}, {}
    scale = DPI / 72.0
    with tempfile.TemporaryDirectory() as td, _PDFIUM_LOCK:
        pdf = pdfium.PdfDocument(pdf_path)
        try:
            for code, found in list(seen.items())[:60]:
                read = []
                for i, (dx, dy), (_, x0, top, x1, bottom) in found:
                    if i not in images:
                        images[i] = pdf[i].render(scale=scale).to_pil().convert("L")
                    glyph = images[i].crop((int((x0 - dx) * scale) - 1, int((top - dy) * scale) - 2,
                                            int((x1 - dx) * scale) + 2, int((bottom - dy) * scale) + 2))
                    from PIL import Image
                    # a single letter is often not read at all: four of the same in a row are
                    gap = max(2, glyph.width // 6)
                    sheet = Image.new("L", (4 * (glyph.width + gap) + 60, glyph.height + 40), 255)
                    for k in range(4):
                        sheet.paste(glyph, (30 + k * (glyph.width + gap), 20))
                    png = os.path.join(td, "c.png")
                    sheet.save(png)
                    got = "".join(r[0] for r in _tsv(png, "7"))
                    top = max(set(got), key=got.count) if got else None
                    read.append(top if top and got.count(top) >= 3 and len(got) <= 5 else None)
                best = max(set(read), key=read.count)
                if best and read.count(best) == len(read):
                    out[code] = best
        finally:
            pdf.close()
    return out


def decode(pdf_path: str, pages: dict) -> tuple[dict, set] | None:
    """pages: {index: (crop_offset, [(code, x0, top, x1, bottom)])} of the scrambled pages.
    -> ({code: letter}, codes of bold digits), or None when the codes do not explain the pages (use plain OCR then)."""
    # the space has a code of its own too; it must not take part in the votes
    looks = _ink(pdf_path, pages, {c[0] for _, cs in pages.values() for c in cs})
    spaces = {code for code, what in looks.items() if what == " "}
    inked_pages = {i: (off, [c for c in cs if c[0] not in spaces]) for i, (off, cs) in pages.items()}
    left = sorted(pages, key=lambda i: -len(inked_pages[i][1]))
    votes: dict = {}
    batch, left = left[:DECODE_PAGES], left[DECODE_PAGES:]
    while batch:
        with ThreadPoolExecutor(max_workers=PARALLEL) as ex:
            for i, rows in zip(batch, ex.map(lambda i: ocr_page(pdf_path, i, pages[i][0], psms=PSMS[:1]), batch)):
                vote(inked_pages[i][1], rows, votes)
        unknown = {c[0] for _, chars in inked_pages.values() for c in chars} - set(table(votes))
        # a code not learnt yet (a digit used once, say) is worth another page that has it
        left.sort(key=lambda i: -sum(c[0] in unknown for c in inked_pages[i][1]))
        batch = [i for i in left[:4] if sum(c[0] in unknown for c in inked_pages[i][1]) > 2]
        left = [i for i in left if i not in batch]
    # what is still unknown is often a lone digit (question 8 and 9): the other ways of reading a page find those
    unknown = {c[0] for _, cs in inked_pages.values() for c in cs} - set(table(votes))
    for i in sorted(pages, key=lambda i: -len({c[0] for c in inked_pages[i][1]} & unknown))[:4]:
        have = {c[0] for c in inked_pages[i][1]} & unknown
        if have:
            rows = ocr_page(pdf_path, i, pages[i][0], psms=PSMS[1:])
            vote([c for c in inked_pages[i][1] if c[0] in have], [r for r in rows if len(r[0]) <= 4], votes)
    mapping = table(votes)
    unknown = {c for c in unknown - set(mapping) if not c[1].startswith("(cid:")}     # (cid:) glyphs are barcodes
    if unknown:
        mapping.update(_alone(pdf_path, inked_pages, unknown))
    for code, what in looks.items():
        if what == " " or code not in mapping:
            mapping[code] = what
    # glyphs without any character code at all are barcodes: not something to explain
    inked = [c for _, cs in inked_pages.values() for c in cs if c[0] in mapping or not c[0][1].startswith("(cid:")]
    known = sum(c[0] in mapping for c in inked)
    if not inked or known < MIN_EXPLAINED * len(inked):
        return None
    return mapping, _bold(pdf_path, inked_pages, mapping)
