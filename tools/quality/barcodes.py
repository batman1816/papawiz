"""Looks at the pictures themselves for a page's barcode (a footer the importer left inside), which the
PDF's words often do not show. Downloads the public crop files of the clean list; writes barcodes.json.

    python -I tools/quality/barcodes.py <data dir> <dump files...>     # after sort_unchecked.py, then sort again

Uses the importer's venv (pypdfium2, numpy, requests). Resumable.
"""
from __future__ import annotations

import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import numpy as np  # noqa: E402
import pypdfium2 as pdfium  # noqa: E402
import requests  # noqa: E402

from dump import load_rows  # noqa: E402

BASE = "https://brliiodjtrvjqpzlstxd.supabase.co/storage/v1/object/public/question-assets/"
DPI = 144


def has_barcode(gray: np.ndarray) -> bool:
    """A band at least 6 pt tall of rows that repeat each other and switch black/white many times with
    uneven widths. Text rows differ from each other; grids and hatching are evenly spaced."""
    dark = gray < 128
    run = 0
    for y in range(1, dark.shape[0]):
        row = dark[y]
        edges = np.flatnonzero(row[1:] != row[:-1])
        same = edges.size >= 40 and np.count_nonzero(row != dark[y - 1]) <= 0.01 * row.size
        if same:
            widths = np.diff(edges)
            narrow = widths[widths < 24]
            same = narrow.size >= 30 and len(np.unique(narrow)) >= 4 and np.std(narrow) > 0.3 * np.mean(narrow)
        run = run + 1 if same else 0
        if run >= 12:
            return True
    return False


SESSION = requests.Session()


def fetch(item: tuple) -> tuple:
    rid, path = item
    for _ in range(3):
        try:
            r = SESSION.get(BASE + path, timeout=(10, 20))
            r.raise_for_status()
            return rid, r.content
        except requests.RequestException:
            pass
    return rid, None


def look(data: bytes | None) -> bool | None:
    if data is None:
        return None  # not looked at: stays unknown, so not clean
    try:
        doc = pdfium.PdfDocument(data)
        found = any(has_barcode(np.asarray(doc[i].render(scale=DPI / 72, grayscale=True).to_pil()))
                    for i in range(len(doc)))
        doc.close()
        return found
    except Exception:  # noqa: BLE001
        return None


def main() -> None:
    data_dir, dumps = sys.argv[1], sys.argv[2:]
    rows = {r["id"]: r for r in load_rows(dumps)}
    with open(os.path.join(data_dir, "sorting.json")) as f:
        clean = json.load(f)["clean"]
    out = os.path.join(data_dir, "barcodes.json")
    seen = {}
    if os.path.exists(out):
        with open(out) as f:
            seen = json.load(f)
    todo = [(i, rows[i]["crop"][0]) for i in clean if seen.get(i) is None]
    print(f"{len(todo)} pictures to look at", flush=True)
    with ThreadPoolExecutor(6) as pool:  # downloads wait on the network; the reading stays on one thread
        jobs = [pool.submit(fetch, t) for t in todo]
        for n, job in enumerate(as_completed(jobs), 1):
            rid, data = job.result()
            seen[rid] = look(data)
            if n % 50 == 0 or n == len(todo):
                with open(out, "w") as f:
                    json.dump(seen, f)
                print(n, "looked at", flush=True)
    print("done", flush=True)


if __name__ == "__main__":
    main()
