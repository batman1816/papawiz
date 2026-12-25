"""Finds question crops whose top edge slices the first line (a fraction, matrix, root or power that
reaches above the line with the question number) and cuts them again with a higher top edge.

    PY -I tools/ingest/fix_top_cuts.py [--papers 0580/2023 WMA11/] [--sample 100] [--questions ids.json]   # dry run
    PY -I tools/ingest/fix_top_cuts.py --apply                # uploads and changes the rows
    PY -I tools/ingest/fix_top_cuts.py --undo                 # puts the old values back

1. Scan, one paper at a time: the paper is fetched again (fetch.py), and for every stored crop a cheap
   test looks for ink at its top edge. Only where there is some, crop.rise_above follows that ink and the
   first page of the crop is cut again; its other pages are taken over as they are. The result must equal
   the stored crop below the new strip, else nothing is changed. Results: <out>/scan.jsonl, <out>/new/.
2. With --apply: approved questions first, then the others. Each new crop goes to a new storage path,
   then the question_assets row is changed, but only if it still holds the old path. Every change is
   written to <out>/changes.jsonl before it is made (old and new values), so --undo can reverse it.
Both steps can be stopped and started again: finished papers and changes are not repeated.
Old files are never deleted. Stops before storage passes 850 MB."""
from __future__ import annotations

import argparse
import collections
import concurrent.futures as cf
import hashlib
import io
import json
import multiprocessing as mp
import os
import random
import sys
import threading
import time
import types
import uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import numpy as np  # noqa: E402
import pikepdf  # noqa: E402
import pypdfium2 as pdfium  # noqa: E402
from PIL import Image, ImageDraw  # noqa: E402

import crop  # noqa: E402
import ingest  # noqa: E402
import manifest  # noqa: E402
import pdfmodel  # noqa: E402
import segment  # noqa: E402

RULES = 1                 # raise it when the rules change: papers scanned with older rules are scanned again
FIELDS = ("storage_path", "bbox", "width", "height", "sha256", "meta")
SELECT = "id,question_id,page_number," + ",".join(FIELDS) + ",questions!inner(question_number,status,exam_paper_id)"


# ---------------------------------------------------------------- one paper (worker process)

def _stub(rend, index: int):
    """The little of a page that cutting needs, without reading its text."""
    pg = rend.doc[index]
    mb, cb = pg.get_mediabox(), pg.get_cropbox()
    rot = pg.get_rotation()
    pg.close()
    return types.SimpleNamespace(index=index, crop_offset=(cb[0] - mb[0], mb[3] - cb[3]), rotation=rot)


def start_line(pg, number: int, number_x: float, top: float):
    """The line that carries the question number at the top of the stored crop. (The stored edge is
    normally 1.5 pt above it; a page header or a second OCR reading moves it a little, and it is lower
    when nothing is printed beside the number.)"""
    for ln in sorted(pg.lines, key=lambda ln: abs(ln.top - 1.5 - top)):
        w = ln.words[0]
        m = segment.QNUM.match(w.text) or segment.QNUM_GLUED.match(w.text)
        if m and int(m.group(1)) == number and abs(w.x0 - number_x) < 1 and ln.top - 1.5 - top < 6:
            return ln
    return None


def scan_paper(path: str, assets: list) -> dict:
    """{asset id: {"verdict": "ok" | "fix" | "unsure", ...}}; a fix carries the new first page."""
    rend = crop.Renderer(path)
    out, suspects = {}, []
    for a in assets:
        segs = a["meta"].get("segments") or []
        if not segs or segs[0].get("doc"):
            out[a["id"]] = {"verdict": "unsure", "reason": "no page of the question paper in this crop"}
            continue
        sg = segs[0]
        x0, top, x1, _ = sg["bbox"]
        pg = _stub(rend, sg["page"] - 1)
        if pg.rotation or not crop.ink_near_top(rend, pg, x0, x1, top):
            out[a["id"]] = {"verdict": "ok"}
        else:
            suspects.append(a)
    pages = {}
    if suspects:
        only = {a["meta"]["segments"][0]["page"] - 1 for a in suspects}
        pages = {pg.index: pg for pg in pdfmodel.load(path, max_pages=120, only=only)}
    for a in suspects:
        out[a["id"]] = _look(rend, pages, a)
    for a in suspects:                     # the question before may show the piece that was cut off here
        r = out[a["id"]]
        if r["verdict"] == "fix":
            r["also_in"] = [b["id"] for b in assets if b["id"] != a["id"] for s in b["meta"].get("segments") or []
                            if not s.get("doc") and s["page"] == r["page"] and s["bbox"][1] < r["new_top"] < s["bbox"][3] - 1]
    rend.close()
    return out


def _cuts_ink(rend, pg, x0, x1, new_top, top, noise) -> bool:
    """Whether there is ink of the question, not only page rules, between the two edges."""
    ink = crop.cut_region(rend, pg, x0, new_top, x1, top, crop.RISE_DPI, False, noise) < crop.INK
    rule = crop.page_rules(rend, pg, x0, x1, top, crop.RISE_DPI, noise) & ink[0]     # runs on above, too
    return bool(ink[:, ~rule].any())


def _look(rend, pages, a) -> dict:
    sg = a["meta"]["segments"][0]
    x0, top, x1, bottom = sg["bbox"]
    pg = pages[sg["page"] - 1]
    _, noise = segment.page_body(pg)
    if not crop.ink_near_top(rend, pg, x0, x1, top, noise):
        return {"verdict": "ok"}
    num = a["questions"]["question_number"]
    ln = start_line(pg, int(num), a["meta"].get("number_x_pt", -1), top) if num.isdigit() else None
    if ln is None:
        return {"verdict": "unsure", "reason": "no line with the question number at the top edge", "page": sg["page"]}
    w = ln.words[0]
    if w.x0 > x0 + 40:                     # a digit of a formula was taken for the question number
        return {"verdict": "unsure", "reason": "the question number stands inside the text (wrong split)", "page": sg["page"]}
    if x0 < w.x1:                          # crops widened to the left had the number painted over
        noise = noise + [(w.x0 - 1.0, w.top - 1.0, w.x1 + 1.0, w.bottom + 1.0)]
    edge = min(top, ln.top - 1.5)
    new_top, why = crop.rise_above(rend, pg, x0, x1, edge, max(ln.bottom, edge + 6), segment.page_frame(pg)[1], noise)
    if why is None and new_top == edge:
        tr = crop.trim_vertical(pg, x0, edge, x1, bottom, rend, noise)
        new_top = tr[0] if tr else top
    elif why is None:
        t = segment.foreign_text(pg, x0, x1, new_top, edge)
        why = f"other text above: {t}" if t else None
    if why:
        return {"verdict": "unsure", "reason": why, "page": sg["page"]}
    if new_top > top - 0.3 or not _cuts_ink(rend, pg, x0, x1, new_top, top, noise):
        return {"verdict": "ok"}
    # Whole steps of 4 pixels, so the dots of shaded areas stay where they are in the stored picture.
    s = sg["dpi"] / 72.0
    new_top = float(top - max(1, int((top - new_top) * s / 4)) * 4 / s)
    seg = dict(page=pg, x0=x0, top=new_top, x1=x1, bottom=bottom, noise=noise)
    pdf, meta, _ = crop.encode_segments(rend, [seg], {})
    return {"verdict": "fix", "page": sg["page"], "old_top": top, "new_top": round(new_top, 2), "pdf": pdf,
            "segment": meta[0]}


def _page_image(data: bytes, dpi: int) -> np.ndarray:
    d = pdfium.PdfDocument(data)
    arr = np.array(d[0].render(scale=dpi / 72.0, grayscale=True).to_pil().convert("L"))
    d.close()
    return arr


def _first_image(data: bytes) -> np.ndarray:
    """The picture on the first page, pixel for pixel."""
    with pikepdf.open(io.BytesIO(data)) as pdf:
        return np.array(pikepdf.PdfImage(next(iter(pdf.pages[0].get_images().values()))).as_pil_image().convert("L"))


def merge(old: bytes, first: bytes, n_segments: int) -> tuple[bytes | None, str | None]:
    """The stored crop with its first page replaced. Refused when the pages differ below the new strip."""
    a, b = _first_image(old), _first_image(first)
    extra = b.shape[0] - a.shape[0]
    if abs(a.shape[1] - b.shape[1]) > 1 or extra < 1:
        return None, "size differs from the stored crop"
    # Below the new strip both are the same pixels. The stored box is rounded, so its edges may be one
    # pixel off; shaded areas may use another phase of their dots.
    w = min(a.shape[1], b.shape[1])
    a, b = np.pad(a[:, :w] < 128, 3), np.pad(b[:, :w] < 128, 3)
    lost = min((a & ~np.roll(b, (dy, dx), (0, 1))[extra:][:a.shape[0]]).sum() for dy in range(-2, 3) for dx in (-1, 0, 1))
    if lost > 0.02 * max(1, a.sum()):
        return None, "content differs from the stored crop"
    with pikepdf.open(io.BytesIO(old)) as pdf, pikepdf.open(io.BytesIO(first)) as new:
        if len(pdf.pages) != n_segments:
            return None, "page count differs from the stored segments"
        pdf.pages[0] = new.pages[0]
        pdf.remove_unreferenced_resources()
        buf = io.BytesIO()
        pdf.save(buf, deterministic_id=True)
    return buf.getvalue(), None


def picture(old: bytes, new: bytes, label: str, path: str, dpi: int = 100, h_pt: int = 170) -> None:
    """Top of the crop before (left) and after (right)."""
    ims = [Image.fromarray(_page_image(d, dpi)).crop((0, 0, 720, int(h_pt * dpi / 72))) for d in (old, new)]
    sheet = Image.new("L", (1460, ims[0].size[1] + 24), 200)
    ImageDraw.Draw(sheet).text((4, 6), label + "   BEFORE | AFTER", fill=0)
    for i, im in enumerate(ims):
        sheet.paste(im, (i * 740, 24))
    sheet.save(path)


# ---------------------------------------------------------------- database

class Bank:
    def __init__(self, a):
        from sbclient import Supabase
        self.sb = Supabase(a.env, a.secrets)
        self.lock = threading.Lock()

    def _get(self, url):
        r = self.sb._request_simple("GET", url, "read")
        if r.status_code >= 300:
            raise SystemExit(f"read failed: HTTP {r.status_code} {r.text[:200]}")
        return r

    def assets(self, paper_ids: list | None) -> list:
        rows = []
        chunks = [paper_ids[i:i + 40] for i in range(0, len(paper_ids), 40)] if paper_ids is not None else [None]
        for ch in chunks:
            last = "00000000-0000-0000-0000-000000000000"
            while True:                    # by id, not by offset: rows may change while this runs
                flt = f"&questions.exam_paper_id=in.({','.join(ch)})" if ch else ""
                part = self._get(f"{self.sb.url}/rest/v1/question_assets?select={SELECT}&kind=eq.page_crop{flt}"
                                 f"&id=gt.{last}&order=id&limit=1000").json()
                rows += part
                if len(part) < 1000:
                    break
                last = part[-1]["id"]
        return rows

    def download(self, path: str) -> bytes:
        return self._get(f"{self.sb.url}/storage/v1/object/{ingest.BUCKET}/{path}").content

    def change(self, asset_id: str, was_path: str, values: dict) -> bool:
        """Changes one row if it still holds was_path. False when it does not (or is gone)."""
        r = self.sb._request_simple(
            "PATCH", f"{self.sb.url}/rest/v1/question_assets?id=eq.{asset_id}&storage_path=eq.{was_path}&select=id",
            "change question_assets", data=json.dumps(values), ctype="application/json",
            extra={"Prefer": "return=representation"})
        if r.status_code >= 300:
            raise RuntimeError(f"change question_assets: HTTP {r.status_code} {r.text[:200]}")
        return len(r.json()) == 1


# ---------------------------------------------------------------- scan

def read_lines(path: str) -> list:
    out = []
    if os.path.exists(path):
        with open(path) as f:
            for ln in f:
                try:
                    out.append(json.loads(ln))
                except ValueError:      # a line cut short by a stop
                    pass
    return out


def add_line(path: str, rec: dict, lock=threading.Lock()) -> None:
    with lock, open(path, "a") as f:
        f.write(json.dumps(rec, ensure_ascii=False) + "\n")
        f.flush()
        os.fsync(f.fileno())


def scan(a, bank, papers: list, log) -> None:
    from fetch import Fetcher
    fetcher = Fetcher(a.pdf_dir, log=lambda *x: None)
    done = {r["key"] for r in read_lines(a.scan_file) if r["rules"] == RULES}
    todo = [p for p in papers if p["key"] not in done]
    log(f"scan: {len(todo)} papers to do, {len(papers) - len(todo)} already done")
    if not todo:
        return
    by_paper = collections.defaultdict(list)
    for r in bank.assets([p["exam_paper_id"] for p in todo] if len(todo) <= 400 else None):
        by_paper[r["questions"]["exam_paper_id"]].append(r)
    todo.sort(key=lambda p: not any(r["questions"]["status"] == "approved" for r in by_paper[p["exam_paper_id"]]))
    pool = cf.ProcessPoolExecutor(max_workers=a.workers, mp_context=mp.get_context("fork"))
    n = [0]

    def one(p):
        assets = by_paper[p["exam_paper_id"]]
        path = None
        try:
            path = fetcher.get(p["job"]["qp"]["url"])
            res = pool.submit(scan_paper, path, assets).result()
            rec = {"key": p["key"], "rules": RULES, "board": p["job"]["board"], "syllabus": p["job"]["syllabus"],
                   "crops": len(assets), "approved": sum(x["questions"]["status"] == "approved" for x in assets), "found": []}
            for x in assets:
                r = res[x["id"]]
                if r["verdict"] == "ok":
                    continue
                item = {"id": x["id"], "question": x["questions"]["question_number"], "status": x["questions"]["status"],
                        **{k: v for k, v in r.items() if k not in ("pdf", "segment")}}
                if r["verdict"] == "fix":
                    old = bank.download(x["storage_path"])
                    new, why = pool.submit(merge, old, r["pdf"], len(x["meta"]["segments"])).result()
                    if why:
                        item.update(verdict="unsure", reason=why)
                    else:
                        with open(os.path.join(a.new_dir, x["id"] + ".pdf"), "wb") as f:
                            f.write(new)
                        segs = [r["segment"]] + x["meta"]["segments"][1:]
                        item["old"] = {k: x[k] for k in FIELDS}
                        item["new"] = {"bbox": segs[0]["bbox"], "width": x["width"],
                                       "height": int(round(sum(s["h_pt"] for s in segs))),
                                       "sha256": hashlib.sha256(new).hexdigest(),
                                       "meta": {**x["meta"], "segments": segs, "bytes": len(new)}}
                        if a.pictures and random.Random(x["id"]).random() < a.picture_share:
                            pool.submit(picture, old, new, f"{p['key']} Q{item['question']}",
                                        os.path.join(a.pic_dir, x["id"] + ".png")).result()
                rec["found"].append(item)
            add_line(a.scan_file, rec)
            n[0] += 1
            c = collections.Counter(i["verdict"] for i in rec["found"])
            log(f"[{n[0]}/{len(todo)}] {p['key']} crops {len(assets)} fix {c['fix']} unsure {c['unsure']}")
        except Exception as e:  # noqa: BLE001 - tried again on the next start
            log(f"FAILED {p['key']}: {type(e).__name__}: {str(e)[:200]}")
        finally:
            if path and not a.keep_pdfs:
                try:
                    os.remove(path)
                except OSError:
                    pass

    with cf.ThreadPoolExecutor(max_workers=a.workers + 1) as ex:
        list(ex.map(one, todo))
    pool.shutdown()
    log(f"scan done, {fetcher.bytes / 1e6:.1f} MB fetched in {fetcher.requests} requests")


def results(a, keys: set) -> list:
    latest = {r["key"]: r for r in read_lines(a.scan_file) if r["rules"] == RULES and r["key"] in keys}
    return list(latest.values())


def report(a, recs: list, log) -> dict:
    items = [dict(i, paper=r["key"]) for r in recs for i in r["found"]]
    fix = [i for i in items if i["verdict"] == "fix"]
    unsure = [i for i in items if i["verdict"] == "unsure"]
    by = {}
    for r in recs:
        b = by.setdefault(r["board"], collections.Counter())
        b["papers"] += 1
        b["crops"] += r["crops"]
        b["fix"] += sum(i["verdict"] == "fix" for i in r["found"])
        b["unsure"] += sum(i["verdict"] == "unsure" for i in r["found"])
    out = {"papers": len(recs), "crops": sum(r["crops"] for r in recs), "approved_crops": sum(r["approved"] for r in recs),
           "fix": len(fix), "fix_approved": sum(i["status"] == "approved" for i in fix), "unsure": len(unsure),
           "unsure_reasons": dict(collections.Counter(i["reason"].split(":")[0] for i in unsure).most_common()),
           "bytes_to_add": sum(i["new"]["meta"]["bytes"] for i in fix),
           "piece_also_at_the_end_of_the_question_before": sum(bool(i.get("also_in")) for i in fix),
           "by_board": {k: dict(v) for k, v in by.items()}, "pictures": a.pic_dir, "fixes": fix, "unsure_list": unsure}
    with open(a.report, "w") as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
    log("report:", json.dumps({k: v for k, v in out.items() if k not in ("fixes", "unsure_list")}), "->", a.report)
    return out


# ---------------------------------------------------------------- apply and undo

def journal(a) -> dict:
    """asset id -> its latest change record."""
    return {r["id"]: r for r in read_lines(a.changes)}


def apply(a, bank, rep: dict, log) -> int:
    past = journal(a)
    todo = [i for i in rep["fixes"] if past.get(i["id"], {}).get("state") not in ("done", "changed since")]
    todo.sort(key=lambda i: (i["status"] != "approved", i["paper"]))
    need = sum(i["new"]["meta"]["bytes"] for i in todo)
    log(f"apply: {len(todo)} crops to change, {need / 1e6:.1f} MB to add")
    used, since = 0, None
    counts = collections.Counter()
    for n, i in enumerate(todo):
        if since is None or since >= 40:
            used, since = ingest.budget(bank.sb)[0], 0
            if not used:
                log("storage use could not be read; stopping")
                return 2
            log(f"storage {used / 1e6:.1f} MB")
        size = i["new"]["meta"]["bytes"]
        if used + size > ingest.STORAGE_LIMIT:
            log(f"stopping: storage would pass {ingest.STORAGE_LIMIT / 1e6:.0f} MB; {len(todo) - n} crops left")
            return 2
        with open(os.path.join(a.new_dir, i["id"] + ".pdf"), "rb") as f:
            data = f.read()
        if hashlib.sha256(data).hexdigest() != i["new"]["sha256"]:
            log(f"  {i['id']}: the new file is damaged, skipped")
            counts["damaged"] += 1
            continue
        prev = past.get(i["id"], {})
        # after a stop between upload and change, the same path is used again
        path = prev["new"]["storage_path"] if prev.get("state") == "started" else f"qa/{uuid.uuid4()}.pdf"
        rec = {"id": i["id"], "paper": i["paper"], "question": i["question"], "old": i["old"],
               "new": {"storage_path": path, **i["new"]}}
        add_line(a.changes, {**rec, "state": "started"})
        bank.sb.upload(ingest.BUCKET, path, data, "application/pdf")
        used, since = used + size, since + 1
        ok = bank.change(i["id"], i["old"]["storage_path"], rec["new"])
        if not ok:                         # stopped right after the change last time, or changed by someone else
            now = bank._get(f"{bank.sb.url}/rest/v1/question_assets?select=storage_path&id=eq.{i['id']}").json()
            ok = bool(now) and now[0]["storage_path"] == path
        add_line(a.changes, {**rec, "state": "done" if ok else "changed since"})
        counts["done" if ok else "changed since"] += 1
        if (n + 1) % 25 == 0:
            log(f"[{n + 1}/{len(todo)}]", dict(counts))
    log("apply done:", dict(counts), "- list of changes:", a.changes)
    return 0


def undo(a, bank, log) -> int:
    counts = collections.Counter()
    for r in journal(a).values():
        if r["state"] not in ("done", "started"):
            continue
        ok = bank.change(r["id"], r["new"]["storage_path"], r["old"])
        if ok or r["state"] == "done":
            add_line(a.changes, {**r, "state": "undone" if ok else "changed since"})
        counts["put back" if ok else "left alone (row holds another file)"] += 1
    log("undo:", dict(counts), "- the new files stay in storage")
    return 0


# ---------------------------------------------------------------- command line

def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--apply", action="store_true", help="upload and change the database (default: dry run)")
    ap.add_argument("--undo", action="store_true", help="put back the old values of every change in changes.jsonl")
    ap.add_argument("--papers", nargs="*", help="job keys or key prefixes")
    ap.add_argument("--sample", type=int, default=0, help="only N papers, picked at random (same N, same papers)")
    ap.add_argument("--keys-file", help="JSON list of job keys")
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--pictures", type=int, default=40, help="about how many before/after pictures to make (0: none)")
    ap.add_argument("--keep-pdfs", action="store_true", help="keep the fetched papers (repeated trials)")
    ap.add_argument("--out", default=f"{ingest.SCRATCH}/ingest/topcuts")
    for k in ("manifest", "env", "secrets", "state"):
        ap.add_argument("--" + k, default=ingest.DEFAULTS[k])
    a = ap.parse_args(argv)
    a.new_dir, a.pic_dir, a.pdf_dir = (os.path.join(a.out, d) for d in ("new", "pictures", "pdf"))
    a.scan_file, a.changes, a.report = (os.path.join(a.out, f) for f in ("scan.jsonl", "changes.jsonl", "report.json"))
    for d in (a.new_dir, a.pic_dir, a.pdf_dir):
        os.makedirs(d, exist_ok=True)
    log = ingest.Log(os.path.join(a.out, "log.txt"))
    bank = Bank(a)
    if a.undo:
        return undo(a, bank, log)

    jobs = {j["key"]: j for j in manifest.build_jobs(a.manifest)[0]}
    papers = [{"key": k, "job": jobs[k], "exam_paper_id": r["exam_paper_id"]}
              for k, r in ingest.read_state(a.state).items() if r["status"] == "ingested" and k in jobs]
    if a.papers:
        papers = [p for p in papers if any(p["key"].startswith(o) for o in a.papers)]
    if a.keys_file:
        with open(a.keys_file) as f:
            keys = set(json.load(f))
        papers = [p for p in papers if p["key"] in keys]
    if a.sample and a.sample < len(papers):
        papers = random.Random(1).sample(sorted(papers, key=lambda p: p["key"]), a.sample)
    a.picture_share = a.pictures / max(1, 0.5 * len(papers))
    scan(a, bank, papers, log)
    recs = results(a, {p["key"] for p in papers})
    rep = report(a, recs, log)
    if not a.apply:
        log("dry run: nothing uploaded or changed (add --apply)")
        return 0
    if len(recs) < len(papers):
        log(f"{len(papers) - len(recs)} papers could not be scanned; run again to include them")
    return apply(a, bank, rep, log)


if __name__ == "__main__":
    sys.exit(main())
