"""Second reading for papers whose fonts are scrambled (the PDF's words are garbage): OCR of the question
picture itself (tesseract, local and free). Downloads the public crop files; writes <data dir>/ocr.jsonl.

    python -I tools/quality/ocr_crops.py <data dir> <dump files...>     # after one sort_unchecked.py run

Resumable. Uses the importer's venv (pypdfium2, Pillow, requests).
"""
from __future__ import annotations

import io
import json
import os
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor, as_completed

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import pypdfium2 as pdfium  # noqa: E402
import requests  # noqa: E402

from dump import load_rows  # noqa: E402

BASE = "https://brliiodjtrvjqpzlstxd.supabase.co/storage/v1/object/public/question-assets/"


def read_one(item: tuple) -> tuple:
    rid, path = item
    r = requests.get(BASE + path, timeout=60)
    r.raise_for_status()
    doc = pdfium.PdfDocument(r.content)
    pages = []
    for i in range(min(len(doc), 12)):
        image = doc[i].render(scale=160 / 72, grayscale=True).to_pil()
        buf = io.BytesIO()
        image.save(buf, "PNG")
        out = subprocess.run(["tesseract", "stdin", "stdout", "--psm", "4"], input=buf.getvalue(),
                             capture_output=True, timeout=90, env={**os.environ, "OMP_THREAD_LIMIT": "1"})
        pages.append(out.stdout.decode("utf-8", "replace"))
    doc.close()
    return rid, pages


def main() -> None:
    data_dir, dumps = sys.argv[1], sys.argv[2:]
    rows = {r["id"]: r for r in load_rows(dumps)}
    with open(os.path.join(data_dir, "sorting.json")) as f:
        sorting = json.load(f)
    # only where reading the picture can change the verdict
    want = [i for i, c in sorting["look"].items() if "text_unreadable" in c and set(c) <= {"text_unreadable", "scheme_cut_short"}]
    out_path = os.path.join(data_dir, "ocr.jsonl")
    done = set()
    if os.path.exists(out_path):
        with open(out_path) as f:
            done = {json.loads(line)["id"] for line in f if line.strip()}
    todo = [(i, rows[i]["crop"][0]) for i in want if i not in done]
    print(f"{len(todo)} pictures to read", flush=True)
    with ProcessPoolExecutor(2) as pool, open(out_path, "a") as out:
        jobs = [pool.submit(read_one, t) for t in todo]
        for n, job in enumerate(as_completed(jobs), 1):
            try:
                rid, pages = job.result()
                out.write(json.dumps({"id": rid, "text": pages}) + "\n")
                out.flush()
            except Exception as e:  # noqa: BLE001 - that question stays "look"
                print("failed:", type(e).__name__, flush=True)
            if n % 100 == 0:
                print(n, "read", flush=True)
    print("done", flush=True)


if __name__ == "__main__":
    main()
