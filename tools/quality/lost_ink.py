"""Compares every question picture with the page it was cut from, and lists the ones where something printed is missing.

    PY -I tools/quality/lost_ink.py rows  <work>                # which pictures there are (importer's login) -> <work>/rows.json
    PY -I tools/quality/lost_ink.py check <work> <pdf folder>.. # -> <work>/lost.jsonl, resumable; papers that aren't in the folders are left for later

Needs the pictures in <scratch>/drivepack/work/pics (tools/drive/pack.py download)."""
from __future__ import annotations

import collections
import json
import os
import re
import sys
import urllib.parse
from concurrent.futures import ProcessPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [os.path.join(HERE, "..", "drive"), os.path.join(HERE, "..", "ingest")]

import numpy as np  # noqa: E402
import pypdfium2 as pdfium  # noqa: E402

SCRATCH = os.environ.get("PAPAWIZ_SCRATCH", "/tmp/claude-0/s/711542353282/scratchpad")
PICS = f"{SCRATCH}/drivepack/work/pics"
DPI = 100
S = DPI / 72


def cmd_rows(work: str) -> None:
    from pack import bank, rows
    sb = bank()
    docs = {d["id"]: (d["provenance"] or {}).get("source_url") for d in rows(sb, "source_documents?select=id,provenance&kind=eq.question_paper")}
    out = []
    for a in rows(sb, "question_assets?select=id,question_id,storage_path,meta,source_document_id,questions(status,question_number)&kind=eq.page_crop"):
        url = docs.get(a["source_document_id"])
        if url:
            out.append([a["question_id"], a["storage_path"], [[s["page"], s["bbox"], s.get("doc")] for s in a["meta"]["segments"]],
                        a["meta"].get("number_x_pt"), url, a["questions"]["status"], a["questions"]["question_number"], a["id"]])
    os.makedirs(work, exist_ok=True)
    with open(f"{work}/rows.json", "w") as f:
        json.dump(out, f)
    print(len(out), "pictures of", len({r[4] for r in out}), "papers", dict(collections.Counter(r[5] for r in out)))


def grow(mask: np.ndarray, r: int) -> np.ndarray:
    out = mask.copy()
    for _ in range(r):
        n = out.copy()
        n[1:] |= out[:-1]
        n[:-1] |= out[1:]
        n[:, 1:] |= out[:, :-1]
        n[:, :-1] |= out[:, 1:]
        out = n
    return out


def gray(page) -> np.ndarray:
    return np.array(page.render(scale=S, grayscale=True, may_draw_forms=True).to_pil().convert("L"))


def raster(pic_page) -> tuple[np.ndarray, int]:
    """The picture as it is stored, pixel by pixel, and its resolution. (Drawing it smaller would lose thin lines.)"""
    images = [o for o in pic_page.get_objects() if isinstance(o, pdfium.PdfImage)]
    if len(images) != 1:
        raise ValueError("not one image")
    arr = np.array(images[0].get_bitmap().to_pil().convert("L"))
    return arr, int(round(arr.shape[1] * 72 / pic_page.get_width()))


def stored_ink(pic_page) -> np.ndarray:
    """Where the stored picture has ink, at 100 dpi: a cell counts when any pixel in it does."""
    arr, dpi = raster(pic_page)
    ink = arr < 200
    for axis in (0, 1):
        n = int(round(ink.shape[axis] * DPI / dpi))
        ink = np.logical_or.reduceat(ink, (np.arange(n) * dpi / DPI).astype(int), axis)
    return ink


def boxes(mask: np.ndarray) -> list:
    """Bounding boxes of what is missing, pieces closer than about 8 pt together: [x0, y0, x1, y1, pixels]."""
    step = 11
    h, w = mask.shape
    coarse = np.add.reduceat(np.add.reduceat(mask.astype(np.int32), np.arange(0, h, step), 0), np.arange(0, w, step), 1) > 0
    seen, out = np.zeros_like(coarse), []
    for y, x in zip(*np.where(coarse)):
        if seen[y, x]:
            continue
        stack, ys, xs = [(y, x)], [], []
        seen[y, x] = True
        while stack:
            a, b = stack.pop()
            ys.append(a)
            xs.append(b)
            for c in range(max(0, a - 1), min(coarse.shape[0], a + 2)):
                for d in range(max(0, b - 1), min(coarse.shape[1], b + 2)):
                    if coarse[c, d] and not seen[c, d]:
                        seen[c, d] = True
                        stack.append((c, d))
        part = mask[min(ys) * step:(max(ys) + 1) * step, min(xs) * step:(max(xs) + 1) * step]
        py, px = np.where(part)
        out.append([int(min(xs) * step + px.min()), int(min(ys) * step + py.min()), int(min(xs) * step + px.max() + 1), int(min(ys) * step + py.max() + 1), int(len(px))])
    return out


def one(job: tuple) -> list:
    path, rows = job
    out = []
    try:
        doc = pdfium.PdfDocument(path)
    except Exception as e:  # noqa: BLE001
        return [{"id": r[0], "error": type(e).__name__} for r in rows]
    cache: dict = {}
    for qid, spath, segs, number_x, _, status, number, asset in rows:
        rec = {"id": qid, "asset": asset, "status": status, "lost": []}
        try:
            with open(f"{PICS}/{re.sub(r'^qa/|/ms[.]pdf$|[.]pdf$', '', spath)}", "rb") as f:
                pic = pdfium.PdfDocument(f.read())
            if len(pic) != len(segs):
                rec["error"] = f"{len(pic)} pages for {len(segs)} pieces"
            for i, (pno, (x0, top, x1, bottom), src) in enumerate(segs):
                if src or i >= len(pic):          # a piece of the insert
                    continue
                if pno not in cache:
                    if len(cache) > 3:
                        cache.pop(next(iter(cache)))
                    page = doc[pno - 1]
                    m, c = page.get_mediabox(), page.get_cropbox()
                    cache[pno] = (gray(page), c[0] - m[0], m[3] - c[3])
                full, dx, dy = cache[pno]
                r0, c0 = int(round((top - dy) * S)), int(round((x0 - dx) * S))
                mine = stored_ink(pic[i])
                want = full[max(0, r0):r0 + mine.shape[0], max(0, c0):c0 + mine.shape[1]]
                h, w = min(mine.shape[0], want.shape[0]), min(mine.shape[1], want.shape[1])
                miss = (want[:h, :w] < 100) & ~grow(mine[:h, :w], 4)
                if i == 0 and number_x is not None:           # the question number is taken out on purpose
                    a = int((number_x - 3 - x0) * S)
                    miss[:int(26 * S), max(0, a):max(0, a + int(22 * S))] = False
                for b in boxes(miss):
                    if b[4] >= 6:
                        rec["lost"].append([pno, *(round(v / S, 1) for v in b[:4]), b[4], round(x0 + b[0] / S, 1), round(top + b[1] / S, 1)])
            pic.close()
        except Exception as e:  # noqa: BLE001
            rec["error"] = f"{type(e).__name__}: {e}"[:120]
        out.append(rec)
    doc.close()
    return out


def find(url: str, folders: list) -> str | None:
    """The PDF in the importer's cache (by its hashed name) or in the mirror of the index."""
    from fetch import Fetcher
    path = urllib.parse.unquote(url.split(".rs/", 1)[1])
    for folder in folders:
        here = f"{folder}/{path}"
        if os.path.exists(here):
            return here
        here = Fetcher.path_for(type("F", (), {"dest": folder, "dir": folder, "dest_dir": folder})(), url) if not os.path.isdir(f"{folder}/CAIE") else ""
        if here and os.path.exists(here):
            return here
    return None


def cmd_check(work: str, *folders: str) -> None:
    with open(f"{work}/rows.json") as f:
        rows = json.load(f)
    done = set()
    if os.path.exists(f"{work}/lost.jsonl"):
        with open(f"{work}/lost.jsonl") as f:
            done = {json.loads(line)["id"] for line in f}
    by = collections.defaultdict(list)
    for r in rows:
        if r[0] not in done:
            by[r[4]].append(r)
    jobs = [(p, rs) for u, rs in by.items() if (p := find(u, list(folders)))]
    print(f"{len(done)} done, {len(jobs)} papers now, {len(by) - len(jobs)} papers not there yet", flush=True)
    with open(f"{work}/lost.jsonl", "a", buffering=1) as f, ProcessPoolExecutor(2) as pool:
        for n, recs in enumerate(pool.map(one, jobs, chunksize=4), 1):
            for r in recs:
                f.write(json.dumps(r) + "\n")
            if n % 200 == 0 or n == len(jobs):
                print(f"{n}/{len(jobs)} papers", flush=True)


if __name__ == "__main__":
    globals()["cmd_" + sys.argv[1]](*sys.argv[2:])
