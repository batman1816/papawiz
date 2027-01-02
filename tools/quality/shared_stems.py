"""Questions that share something printed once ("Questions 9 and 10 refer to the graph below"): alone they can't be answered.

    PY -I tools/quality/shared_stems.py <work> <pdf folder>..   # -> <work>/shared.json: {source url: [[first, last, page, words]]}, resumable

Needs <work>/rows.json (lost_ink.py rows)."""
from __future__ import annotations

import json
import os
import re
import sys
from concurrent.futures import ProcessPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "ingest")]

import pypdfium2 as pdfium  # noqa: E402

from lost_ink import find  # noqa: E402

RANGE = re.compile(r"\bquestions?\s+(\d{1,2})\s*(?:and|to|[-–&,])\s*(?:question\s+)?(\d{1,2})\b", re.I)


def one(job: tuple) -> tuple:
    url, path = job
    out = []
    try:
        doc = pdfium.PdfDocument(path)
        for i in range(len(doc)):
            page = doc[i]
            tp = page.get_textpage()
            text = re.sub(r"\s+", " ", tp.get_text_bounded())
            tp.close()
            page.close()
            for m in RANGE.finditer(text):
                a, b = int(m[1]), int(m[2])
                if 0 < a < b <= 60:
                    out.append([a, b, i + 1, text[max(0, m.start() - 70):m.end() + 80]])
        doc.close()
    except Exception as e:  # noqa: BLE001
        return url, [[0, 0, 0, type(e).__name__]]
    return url, out


def main() -> None:
    work, folders = sys.argv[1], sys.argv[2:]
    done = {}
    if os.path.exists(f"{work}/shared.json"):
        with open(f"{work}/shared.json") as f:
            done = json.load(f)
    with open(f"{work}/rows.json") as f:
        urls = {r[4] for r in json.load(f)}
    jobs = [(u, p) for u in sorted(urls) if u not in done and (p := find(u, folders))]
    with ProcessPoolExecutor(2) as pool:
        done |= dict(pool.map(one, jobs, chunksize=16))
    with open(f"{work}/shared.json", "w") as f:
        json.dump(done, f)
    print(len(done), "papers read,", sum(bool(v) for v in done.values()), "name several questions at once,", len(urls) - len(done), "not there yet")


if __name__ == "__main__":
    main()
