"""Finds page furniture inside question pictures: barcodes (seen in the picture itself) and footers or page numbers (words of the
page whose place is inside the picture, at the very top or bottom of the page).

    PY -I tools/quality/page_edges.py <work> <pdf folder>..     # -> <work>/edges.jsonl: {id, boxes: [[piece, x0, y0, x1, y1, what]]}, resumable

Boxes are in points from the top left of the piece. Needs <work>/rows.json and the pictures (see lost_ink.py)."""
from __future__ import annotations

import collections
import json
import os
import re
import sys
from concurrent.futures import ProcessPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "ingest")]

import numpy as np  # noqa: E402
import pypdfium2 as pdfium  # noqa: E402

from lost_ink import PICS, find, raster  # noqa: E402

FOOT = re.compile(r"©|\bUCLES\b|\bturn over\b|\bPearson\b|^\W*\d{4}/\d{2}/|^\W*P\s?\d{5}\s?A|^\d{1,3}$|\*\d{8,}\*|DO NOT WRITE", re.I)
SCRAMBLED = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x80-\x9f]")


def barcodes(arr: np.ndarray, dpi: int) -> list:
    """Bands at least 5 pt high of rows that repeat each other and change between black and white many times, unevenly."""
    dark = arr < 128
    changes = np.count_nonzero(dark[:, 1:] != dark[:, :-1], axis=1)
    out, start = [], None
    for y in range(1, dark.shape[0] + 1):
        same = y < dark.shape[0] and changes[y] >= 30 and np.count_nonzero(dark[y] != dark[y - 1]) <= 0.01 * dark.shape[1]
        if same:
            w = np.diff(np.flatnonzero(dark[y][1:] != dark[y][:-1]))
            w = w[w < 0.17 * dpi]
            same = w.size >= 24 and len(np.unique(w)) >= 4 and float(np.std(w)) > 0.3 * float(np.mean(w))
        if same and start is None:
            start = y - 1
        elif not same and start is not None:
            if (y - start) * 72 / dpi >= 5:
                xs = np.flatnonzero(dark[(start + y) // 2])
                out.append([xs[0] * 72 / dpi, start * 72 / dpi, (xs[-1] + 1) * 72 / dpi, y * 72 / dpi])
            start = None
    return out


def one(job: tuple) -> list:
    path, rows = job
    out = []
    doc = pdfium.PdfDocument(path) if path else None
    zones: dict = {}
    for qid, spath, segs, *_ in rows:
        rec: dict = {"id": qid, "boxes": [], "words": bool(path)}
        try:
            with open(f"{PICS}/{re.sub(r'^qa/|/ms[.]pdf$|[.]pdf$', '', spath)}", "rb") as f:
                pic = pdfium.PdfDocument(f.read())
            for i, (pno, (x0, top, x1, bottom), src) in enumerate(segs):
                if src or i >= len(pic):
                    continue
                # graph paper and hatching look alike, so only where a page has its barcode
                for a, b in ((0, 62 - top), (778 - top, bottom - top)):
                    if b > a >= 0 or (a < 0 < b):
                        arr, dpi = raster(pic[i])
                        y = max(0, int(a * dpi / 72))
                        rec["boxes"] += [[i, *(round(v, 1) for v in (q[0], q[1] + y * 72 / dpi, q[2], q[3] + y * 72 / dpi)), "barcode"] for q in barcodes(arr[y:int(b * dpi / 72)], dpi)]
                if doc is None:
                    continue
                if pno not in zones:
                    page = doc[pno - 1]
                    m, tp = page.get_mediabox(), page.get_textpage()
                    here = []
                    for k in range(tp.count_rects()):
                        a, b, c, d = tp.get_rect(k)            # left, bottom, right, top
                        y0, y1 = m[3] - d, m[3] - b
                        if y1 < 0.055 * m[3] or y0 > 0.93 * m[3]:
                            here.append((a, y0, c, y1, tp.get_text_bounded(a, b, c, d).strip()))
                    tp.close()
                    zones[pno] = here
                for a, y0, c, y1, text in zones[pno]:
                    if text and y1 > top + 1 and y0 < bottom - 1 and c > x0 and a < x1 and (FOOT.search(text) or len(SCRAMBLED.findall(text)) >= 0.3 * len(text)):
                        rec["boxes"].append([i, *(round(v, 1) for v in (max(0, a - x0), max(0, y0 - top), c - x0, y1 - top)), text[:40]])
            pic.close()
        except Exception as e:  # noqa: BLE001
            rec["error"] = f"{type(e).__name__}: {e}"[:120]
        out.append(rec)
    if doc:
        doc.close()
    return out


def main() -> None:
    work, folders = sys.argv[1], sys.argv[2:]
    done = set()
    if os.path.exists(f"{work}/edges.jsonl"):
        with open(f"{work}/edges.jsonl") as f:
            done = {r["id"] for r in map(json.loads, f) if r["words"]}
    by = collections.defaultdict(list)
    with open(f"{work}/rows.json") as f:
        for r in json.load(f):
            if r[0] not in done:
                by[r[4]].append(r)
    jobs = [(p, rs) for u, rs in by.items() if (p := find(u, folders))]
    print(len(done), "done,", len(jobs), "papers now,", len(by) - len(jobs), "not there yet", flush=True)
    with open(f"{work}/edges.jsonl", "a", buffering=1) as f, ProcessPoolExecutor(2) as pool:
        for recs in pool.map(one, jobs, chunksize=8):
            f.writelines(json.dumps(r) + "\n" for r in recs)
    print("finished")


if __name__ == "__main__":
    main()
