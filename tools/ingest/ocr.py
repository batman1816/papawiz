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


def ocr_page(pdf_path: str, index: int, crop_offset: tuple, scale: float = DPI / 72.0) -> list:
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
        rows = _tsv(png, PSMS[0])
        for psm in PSMS[1:]:       # second pass finds numbers/marks the first one drops; keep non-overlapping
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


def ocr_pages(pdf_path: str, jobs: dict, workers: int = 2) -> dict:
    """jobs: {page index: crop_offset} -> {page index: rows}."""
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = {i: ex.submit(ocr_page, pdf_path, i, off) for i, off in jobs.items()}
        return {i: f.result() for i, f in futs.items()}
