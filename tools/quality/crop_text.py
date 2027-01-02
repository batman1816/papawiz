"""Reads the words that lie inside each unchecked question's picture, from the original question paper.

The picture students see is a raster image, so its words are only in the source PDF. For every source
paper with unchecked questions this downloads the PDF (through the importer's polite fetcher, same host
only) and writes, per question, the text inside each crop segment.

Downloaded PDFs are untrusted: always run with -I, from the importer's venv (needs pypdfium2, requests).

    python -I tools/quality/crop_text.py <data dir> <dump files...>

Resumable: a paper already in <data dir>/text.jsonl is not read again.
"""
from __future__ import annotations

import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "ingest")]

import pypdfium2 as pdfium  # noqa: E402

from dump import load_docs, load_rows  # noqa: E402
from fetch import Fetcher  # noqa: E402


def segment_text(doc, page_no: int, bbox: list) -> str:
    page = doc[page_no - 1]
    if page.get_rotation():
        return "\x00rotated"
    _, _, _, top_edge = page.get_mediabox()
    x0, top, x1, bottom = bbox
    tp = page.get_textpage()
    text = tp.get_text_bounded(left=x0, bottom=top_edge - bottom, right=x1, top=top_edge - top)
    tp.close()
    return text.replace("\r\n", "\n").replace("\r", "\n")


def main() -> None:
    data_dir, dumps = sys.argv[1], sys.argv[2:]
    rows = load_rows(dumps)
    docs = load_docs(dumps)
    by_src: dict[str, list] = {}
    for r in rows:
        by_src.setdefault(r["src"], []).append(r)
    out_path = os.path.join(data_dir, "text.jsonl")
    done = set()
    if os.path.exists(out_path):
        with open(out_path) as f:
            done = {json.loads(line)["src"] for line in f if line.strip()}
    todo = [s for s in by_src if s not in done]
    print(f"{len(by_src)} papers, {len(todo)} to read", flush=True)
    fetcher = Fetcher(os.path.join(data_dir, "pdf"))
    with ThreadPoolExecutor(2) as pool, open(out_path, "a") as out:
        jobs = {pool.submit(fetcher.get, docs[s][0], 4): s for s in todo if s in docs}
        for n, job in enumerate(as_completed(jobs), 1):
            src = jobs[job]
            rec = {"src": src, "q": {}}
            try:
                doc = pdfium.PdfDocument(job.result())
                for r in by_src[src]:
                    if r["crop"]:
                        rec["q"][r["id"]] = [segment_text(doc, s[0], s[1]) for s in r["crop"][1] if not s[2]]
                doc.close()
            except Exception as e:  # noqa: BLE001 - one bad paper must not stop the run
                rec["error"] = f"{type(e).__name__}: {e}"[:200]
            out.write(json.dumps(rec) + "\n")
            out.flush()
            if n % 100 == 0:
                print(n, "read", flush=True)
    print("done", flush=True)


if __name__ == "__main__":
    main()
