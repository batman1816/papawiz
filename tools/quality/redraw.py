"""Puts back what the importer lost in question pictures: thin lines and turned text. Works from lost_ink.py's list.

    PY -I tools/quality/redraw.py plan  <work> <pdf folder>..   # which losses do harm -> <work>/plan.json
    PY -I tools/quality/redraw.py draw  <work> <pdf folder>..   # new pictures in <work>/new, each compared with its page again
    PY -I tools/quality/redraw.py apply <work>                  # uploads them and points the questions to them; <work>/applied.jsonl is the way back
    PY -I tools/quality/redraw.py undo  <work>                  # points the questions to the old pictures again (they are never deleted here)

A new picture is the old one plus the missing ink, nothing else: every pixel of the old one stays."""
from __future__ import annotations

import collections
import hashlib
import io
import json
import os
import re
import sys
import uuid
from concurrent.futures import ProcessPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "drive"), os.path.join(HERE, "..", "ingest")]

import img2pdf  # noqa: E402
import numpy as np  # noqa: E402
import pypdfium2 as pdfium  # noqa: E402
from PIL import Image  # noqa: E402

import crop  # noqa: E402
import lost_ink  # noqa: E402
import segment  # noqa: E402

MEANT = re.compile(r"^\W*(?:question\s+\d{1,2}(?:\s+continued)?|continued.*|\d{1,3}|(?:this is )?the end of.*|.*(?:©|turn over|ucles|pearson|do not write|blank page).*)\W*$", re.I)


def meant(text: str) -> bool:
    """Text the importer takes out on purpose."""
    t = " ".join(text.split())
    return bool(t) and (bool(MEANT.match(t)) or any(p.search(t) for p in segment.NOISE_LINE) or bool(segment.CONTINUED_LINE.match(t)))


def why_lost(tp, page_top: float, x0: float, top: float, x1: float, bottom: float) -> str:
    """'meant', 'text' or 'line' for a box in page points from the top left."""
    here = tp.get_text_bounded(left=x0 - 1, right=x1 + 1, top=page_top - top + 1, bottom=page_top - bottom - 1).strip()
    row = tp.get_text_bounded(left=0, right=2000, top=page_top - top + 1, bottom=page_top - bottom - 1).strip()
    if meant(here) or (here and meant(row)):
        return "meant"
    return "text" if re.search(r"\w", here) else "line"


def one_plan(job: tuple) -> list:
    path, rows, lost = job
    doc, out = pdfium.PdfDocument(path), []
    for r in rows:
        keep = []
        for b in lost[r[0]]["lost"]:
            pno, x0, y0, x1, y1, px, ax, ay = b
            page = doc[pno - 1]
            tp = page.get_textpage()
            kind = why_lost(tp, page.get_mediabox()[3], ax, ay, ax + x1 - x0, ay + y1 - y0)
            tp.close()
            if kind != "meant":
                keep.append([*b, kind])
        if keep:
            out.append({"id": r[0], "asset": r[7], "status": r[5], "boxes": keep})
    doc.close()
    return out


def jobs_for(work: str, folders: tuple, want: dict) -> list:
    with open(f"{work}/rows.json") as f:
        rows = [r for r in json.load(f) if r[0] in want]
    by = collections.defaultdict(list)
    for r in rows:
        by[r[4]].append(r)
    return [(p, rs, want) for u, rs in by.items() if (p := lost_ink.find(u, list(folders)))]


def cmd_plan(work: str, *folders: str) -> None:
    with open(f"{work}/lost.jsonl") as f:
        lost = {r["id"]: r for r in map(json.loads, f) if sum(b[5] for b in r["lost"]) >= 20}
    with ProcessPoolExecutor(2) as pool:
        out = [x for part in pool.map(one_plan, jobs_for(work, folders, lost), chunksize=4) for x in part]
    with open(f"{work}/plan.json", "w") as f:
        json.dump(out, f)
    print(len(lost), "pictures lost something,", len(out), "of them something that matters:", dict(collections.Counter(r["status"] for r in out)),
          dict(collections.Counter(b[-1] for r in out for b in r["boxes"])))


def one_draw(job: tuple) -> list:
    path, rows, plan, out_dir = job
    rend, out = crop.Renderer(path), []
    for r in rows:
        boxes = plan[r[0]]["boxes"]
        try:
            with open(f"{lost_ink.PICS}/{re.sub(r'^qa/|[.]pdf$', '', r[1])}", "rb") as f:
                old = f.read()
            pic, files = pdfium.PdfDocument(old), []
            for i, (pno, (x0, top, _, _), src) in enumerate(r[2]):
                arr, dpi = lost_ink.raster(pic[i])
                mine = [b for b in boxes if b[0] == pno and not src]
                if mine:
                    page = rend.doc[pno - 1]
                    m, c = page.get_mediabox(), page.get_cropbox()
                    s = dpi / 72
                    full = rend.page(pno - 1, dpi, True)
                    r0, c0 = int(round((top - (m[3] - c[3])) * s)), int(round((x0 - (c[0] - m[0])) * s))
                    want = full[r0:r0 + arr.shape[0], c0:c0 + arr.shape[1]]
                    if want.shape != arr.shape:
                        want = np.pad(want, [(0, arr.shape[0] - want.shape[0]), (0, arr.shape[1] - want.shape[1])], constant_values=255)
                    fresh = np.array(crop.binarize(want).convert("L")) if dpi == crop.G4_DPI else want
                    there = crop._box_any(arr < 200, 5)
                    for b in mine:
                        y0, y1, a0, a1 = (max(0, int((v + d) * s)) for v, d in ((b[2], -2), (b[4], 2), (b[1], -2), (b[3], 2)))
                        part = np.zeros(arr.shape, bool)
                        part[y0:y1, a0:a1] = True
                        arr = np.where(part & ~there, np.minimum(arr, fresh), arr).astype(np.uint8)
                buf = io.BytesIO()
                if dpi == crop.G4_DPI:
                    Image.fromarray(arr).convert("1", dither=Image.Dither.NONE).save(buf, format="TIFF", compression="group4", dpi=(dpi, dpi))
                else:
                    Image.fromarray(arr).save(buf, format="JPEG", quality=75, optimize=True, dpi=(dpi, dpi))
                files.append(buf.getvalue())
            pic.close()
            pdf = img2pdf.convert(files)
            with open(f"{out_dir}/{r[7]}.pdf", "wb") as f:
                f.write(pdf)
            left = lost_after(pdf, rend, r, boxes)
            out.append({"id": r[0], "asset": r[7], "old": r[1], "status": r[5], "left": left, "bytes": [len(old), len(pdf)], "sha256": hashlib.sha256(pdf).hexdigest()})
        except Exception as e:  # noqa: BLE001
            out.append({"id": r[0], "asset": r[7], "old": r[1], "status": r[5], "error": f"{type(e).__name__}: {e}"[:150]})
    rend.close()
    return out


def lost_after(pdf: bytes, rend, r: list, boxes: list) -> int:
    """How much is still missing inside the boxes that were put back (pixels at 100 dpi)."""
    pic, left = pdfium.PdfDocument(pdf), 0
    for i, (pno, (x0, top, _, _), src) in enumerate(r[2]):
        mine = [b for b in boxes if b[0] == pno and not src]
        if not mine:
            continue
        page = rend.doc[pno - 1]
        m, c = page.get_mediabox(), page.get_cropbox()
        full, got, s = lost_ink.gray(page), lost_ink.stored_ink(pic[i]), lost_ink.S
        r0, c0 = max(0, int(round((top - (m[3] - c[3])) * s))), max(0, int(round((x0 - (c[0] - m[0])) * s)))
        want = full[r0:r0 + got.shape[0], c0:c0 + got.shape[1]]
        h, w = want.shape
        miss = (want < 100) & ~lost_ink.grow(got[:h, :w], 4)
        left += sum(int(miss[max(0, int((b[2] - 1) * s)):int((b[4] + 1) * s), max(0, int((b[1] - 1) * s)):int((b[3] + 1) * s)].sum()) for b in mine)
    pic.close()
    return left


def cmd_draw(work: str, *folders: str) -> None:
    with open(f"{work}/plan.json") as f:
        plan = {r["id"]: r for r in json.load(f)}
    os.makedirs(f"{work}/new", exist_ok=True)
    with ProcessPoolExecutor(2) as pool:
        out = [x for part in pool.map(one_draw, [(*j, f"{work}/new") for j in jobs_for(work, folders, plan)], chunksize=2) for x in part]
    with open(f"{work}/drawn.json", "w") as f:
        json.dump(out, f)
    good = [r for r in out if "error" not in r and r["left"] < 6]
    print(len(out), "drawn,", len(good), "complete,", sum("error" in r for r in out), "errors,", sum(r["bytes"][1] - r["bytes"][0] for r in good), "bytes more")
    for r in [r for r in out if r not in good][:12]:
        print("  ", r)


def cmd_apply(work: str) -> None:
    from pack import bank
    sb = bank()
    done = set()
    if os.path.exists(f"{work}/applied.jsonl"):
        with open(f"{work}/applied.jsonl") as f:
            done = {json.loads(line)["asset"] for line in f}
    with open(f"{work}/drawn.json") as f:
        todo = [r for r in json.load(f) if "error" not in r and r["left"] < 6 and r["asset"] not in done]
    with open(f"{work}/applied.jsonl", "a", buffering=1) as log:
        for n, r in enumerate(todo, 1):
            with open(f"{work}/new/{r['asset']}.pdf", "rb") as f:
                pdf = f.read()
            row = sb.select("question_assets", {"select": "storage_path,sha256,meta", "id": f"eq.{r['asset']}"})[0]
            if row["storage_path"] != r["old"]:
                print("changed meanwhile, left alone:", r["asset"])
                continue
            path = f"qa/{uuid.uuid4()}.pdf"
            sb.upload("question-assets", path, pdf, "application/pdf")
            log.write(json.dumps({"asset": r["asset"], "question": r["id"], "old": row, "new": path}) + "\n")
            change(sb, r["asset"], {"storage_path": path, "sha256": r["sha256"], "meta": {**row["meta"], "bytes": len(pdf), "redrawn": True}})
            with open(f"{lost_ink.PICS}/{path[3:-4]}", "wb") as f:
                f.write(pdf)
            if n % 100 == 0 or n == len(todo):
                print(f"{n}/{len(todo)}", flush=True)


def cmd_undo(work: str) -> None:
    from pack import bank
    sb = bank()
    with open(f"{work}/applied.jsonl") as f:
        for r in map(json.loads, f):
            change(sb, r["asset"], r["old"])
    print("the old pictures are back")


def change(sb, asset: str, values: dict) -> None:
    r = sb._request_simple("PATCH", f"{sb.url}/rest/v1/question_assets?id=eq.{asset}", "change picture", data=json.dumps(values),
                           ctype="application/json", extra={"Prefer": "return=minimal"})
    if r.status_code >= 300:
        raise SystemExit(f"HTTP {r.status_code} {r.text[:200]}")


if __name__ == "__main__":
    globals()["cmd_" + sys.argv[1]](*sys.argv[2:])
