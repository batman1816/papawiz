"""PapaWiz past-paper importer: download -> segment -> crop -> upload -> ingest_paper.

Run with an isolated interpreter (downloaded PDFs are untrusted data), e.g.
  python -I tools/ingest/ingest.py plan
  python -I tools/ingest/ingest.py run --only 0580/2023/May/Jun/4/2
  python -I tools/ingest/ingest.py run --dry-run --only 0580/2023/May/Jun/4/2 --out /tmp/x
  python -I tools/ingest/ingest.py run                 # everything, resumable
  python -I tools/ingest/ingest.py run --source <Google Drive folder link or local folder> --dry-run --out /tmp/x
  python -I tools/ingest/ingest.py status

State is an append-only JSONL file (one line per finished job); a job whose latest line is
"ingested" or "skipped" is not redone unless --redo. Original PDFs are deleted after use.
"""
from __future__ import annotations

import argparse
import collections
import concurrent.futures as cf
import datetime as dt
import json
import multiprocessing as mp
import os
import shutil
import sys
import threading
import time
import traceback
import uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import booklets  # noqa: E402
import drive_source  # noqa: E402
import manifest  # noqa: E402

SCRATCH = os.environ.get("PAPAWIZ_SCRATCH", "/tmp/claude-0/s/711542353282/scratchpad")
DEFAULTS = {
    "manifest": f"{SCRATCH}/corpus/manifest_all.json",
    "env": f"{SCRATCH}/sb/env.sh",
    "secrets": f"{SCRATCH}/sb/secrets.env",
    "state": f"{SCRATCH}/ingest/state.jsonl",
    "pdf_dir": f"{SCRATCH}/ingest/pdf",
    "log_dir": f"{SCRATCH}/ingest/logs",
    "catalog": f"{SCRATCH}/ingest/catalog.json",
}
BUCKET = "question-assets"
STORAGE_LIMIT = 850 * 1000 * 1000
DB_LIMIT = 400 * 1000 * 1000


def now() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


class Log:
    def __init__(self, path: str | None):
        self.f = open(path, "a", buffering=1) if path else None
        self.lock = threading.Lock()

    def __call__(self, *a):
        line = time.strftime("%H:%M:%S ") + " ".join(str(x) for x in a)
        with self.lock:
            print(line, flush=True)
            if self.f:
                self.f.write(line + "\n")


def read_state(path: str) -> dict:
    out = {}
    if os.path.exists(path):
        with open(path) as f:
            for ln in f:
                ln = ln.strip()
                if ln:
                    try:
                        r = json.loads(ln)
                        out[r["key"]] = r
                    except (ValueError, KeyError):
                        pass
    return out


def append_state(path: str, rec: dict, lock: threading.Lock) -> None:
    with lock:
        with open(path, "a") as f:
            f.write(json.dumps(rec, ensure_ascii=False) + "\n")


# ---------------------------------------------------------------- worker side

def _work(job: dict, paths: dict, fetched: dict) -> dict:
    """Runs in a worker process."""
    import build  # noqa: WPS433 - imported in the worker
    try:
        return build.build_paper(job, paths["qp"], paths.get("ms"), paths.get("in"), fetched)
    except Exception as e:  # noqa: BLE001
        return {"status": "error", "reason": f"{type(e).__name__}: {e}"[:300], "trace": traceback.format_exc()[-1500:]}


# ---------------------------------------------------------------- main side

def load_versions(sb, cache: str) -> dict:
    try:
        cat = sb.rpc("catalog", method="GET")
        with open(cache, "w") as f:
            json.dump(cat, f)
    except Exception:  # noqa: BLE001
        with open(cache) as f:
            cat = json.load(f)
    out = {}

    def walk(x):
        if isinstance(x, dict):
            code = x.get("code") or x.get("syllabus_code")
            vers = x.get("versions") or x.get("syllabus_versions")
            if code and isinstance(vers, list) and vers:
                vid = vers[0].get("id") or vers[0].get("version_id")
                if vid:
                    out[code] = vid
            if code and x.get("version_id"):
                out.setdefault(code, x["version_id"])
            for v in x.values():
                walk(v)
        elif isinstance(x, list):
            for v in x:
                walk(v)
    walk(cat)
    return out


def budget(sb) -> tuple[int, int]:
    o = sb.rpc("admin_overview", {})
    if isinstance(o, list):
        o = o[0] if o else {}

    def find(d, k):
        if isinstance(d, dict):
            if k in d:
                return d[k]
            for v in d.values():
                r = find(v, k)
                if r is not None:
                    return r
        return None
    return int(find(o, "storage_bytes") or 0), int(find(o, "database_bytes") or 0)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["plan", "run", "status"])
    ap.add_argument("--only", nargs="*", help="job keys or key prefixes (e.g. 0580/2023/May/Jun/4/2, 4PH1/)")
    ap.add_argument("--syllabus", nargs="*", help="syllabus codes to include")
    ap.add_argument("--limit", type=int, default=0)
    ap.add_argument("--redo", action="store_true", help="re-ingest jobs already done")
    ap.add_argument("--retry-failed", action="store_true", help="retry jobs whose last state is failed")
    ap.add_argument("--retry-skipped", nargs="?", const="layout not recognised", default=None, metavar="TEXT",
                    help="also retry jobs recorded as skipped whose reason contains TEXT (default: 'layout not "
                         "recognised', i.e. scrambled-font papers; use after the OCR fallback was added)")
    ap.add_argument("--dry-run", action="store_true", help="no upload/RPC; write payload + crops to --out")
    ap.add_argument("--booklets", default=None, metavar="FOLDER",
                    help="only import papers whose Source Booklet PDF is in this folder (and use it as the insert)")
    ap.add_argument("--source", default=None, metavar="DRIVE LINK OR FOLDER",
                    help="only papers with a file in this Google Drive folder (or local copy), and that file first; "
                         "with plan: only the report of what it can and can't use")
    ap.add_argument("--all-variants", action="store_true", help="with --source: every Cambridge variant, not one per paper")
    ap.add_argument("--replace", action="store_true",
                    help="with --source: put the Drive version over papers that are in the bank with other content "
                         "(their questions get new ids; checks, topics and mark scheme pictures start again)")
    ap.add_argument("--out", default=None)
    ap.add_argument("--workers", type=int, default=3)
    ap.add_argument("--recent-first", action="store_true",
                    help="all syllabuses' 2023-2025 papers first (priority order), then 2021-2022")
    ap.add_argument("--log-file", default=None, help="progress log (default: logs/run-<time>.log)")
    ap.add_argument("--status-file", default=None, help="one-line status file rewritten after every job")
    for k, v in DEFAULTS.items():
        ap.add_argument("--" + k.replace("_", "-"), default=v)
    a = ap.parse_args(argv)

    jobs, skipped = manifest.build_jobs(a.manifest)
    if a.source:
        jobs, rep = drive_source.jobs_from(drive_source.read(a.source), jobs, a.all_variants)
        if a.out:
            os.makedirs(a.out, exist_ok=True)
        drive_source.report(rep, os.path.join(a.out, "source-report.json") if a.out else None)
    if a.syllabus:
        jobs = [j for j in jobs if j["syllabus"] in set(a.syllabus)]
    if a.only:
        jobs = [j for j in jobs if any(j["key"] == o or j["key"].startswith(o) for o in a.only)]
    state = read_state(a.state)

    if a.cmd == "plan":
        c = collections.Counter((j["board"], j["level"]) for j in jobs)
        for k, v in sorted(c.items()):
            print(k, v)
        print("jobs", len(jobs), "manifest skips", collections.Counter((s.get("reason") if isinstance(s, dict) else s[-1]) for s in skipped))
        for j in jobs[:5]:
            print("  ", j["key"])
        return 0
    if a.cmd == "status":
        return status(jobs, state)

    matched = {}
    if a.booklets:
        if not os.path.isdir(a.booklets):
            ap.error(f"--booklets: no such folder: {a.booklets}")
        matched, unmatched, lacking = booklets.match(a.booklets, jobs, state)
        booklets.report(matched, unmatched, lacking)
        jobs = [j for j in jobs if j["key"] in matched]
        for j in jobs:
            j["ins"] = {"filename": os.path.basename(matched[j["key"]]), "url": None, "local": matched[j["key"]], "booklet": True}

    todo = []
    for j in jobs:
        st = state.get(j["key"], {}).get("status")
        old = state.get(j["key"], {})
        if a.source and not a.redo:
            seen = old.get("source") == drive_source.file_ids(j)      # looked at with these very files
            if st in ("ingested", "skipped") and seen and not (a.replace and old.get("differs")):
                continue
            if not (st == "failed" and seen):
                todo.append(j)
                continue
        # records written since the OCR fallback existed carry ocr_v: those skips are final, not retried again
        retry_sk = (st == "skipped" and a.retry_skipped and not old.get("ocr_v")
                    and a.retry_skipped in (old.get("reason") or ""))
        if st in ("ingested", "skipped") and not a.redo and not retry_sk and j["key"] not in matched:
            continue
        if st == "failed" and not (a.retry_failed or a.redo or a.only or j["key"] in matched):
            continue
        todo.append(j)
    if a.recent_first:
        todo.sort(key=lambda j: j["year"] < 2023)        # stable: keeps priority order inside each pass
    if a.limit:
        todo = todo[: a.limit]

    os.makedirs(a.log_dir, exist_ok=True)
    os.makedirs(a.pdf_dir, exist_ok=True)
    log = Log(a.log_file or os.path.join(a.log_dir, time.strftime("run-%Y%m%d-%H%M%S.log")))
    last_budget = [0, 0]

    def write_status(note=""):
        if not a.status_file:
            return
        line = (f"{now()} done {done_n[0]}/{len(todo)} ingested {counters['ingested']} skipped {counters['skipped']} "
                f"failed {counters['failed']} | DB {last_budget[1] / 1e6:.1f} MB (stop {DB_LIMIT / 1e6:.0f}) | "
                f"storage {last_budget[0] / 1e6:.1f} MB (+{counters['crop_bytes'] / 1e6:.1f} MB since check, stop "
                f"{STORAGE_LIMIT / 1e6:.0f}) | last {last_syll[0]} {note}")
        try:
            with slock:
                tmp = a.status_file + ".tmp"
                with open(tmp, "w") as f:
                    f.write(line.strip() + "\n")
                os.replace(tmp, a.status_file)
        except OSError:
            pass
    log(f"start: {len(todo)} jobs to do (of {len(jobs)}), dry_run={a.dry_run}")

    from fetch import Fetcher, FetchError
    fetcher = Fetcher(a.pdf_dir, log=lambda *x: None)
    sb = versions = None
    if not a.dry_run:
        from sbclient import Supabase
        sb = Supabase(a.env, a.secrets)
        versions = load_versions(sb, a.catalog)
        missing = sorted({j["syllabus"] for j in todo} - set(versions))
        if missing:
            log("no syllabus version for", missing, "- those jobs are skipped")
        sto, dbb = budget(sb)
        last_budget[:] = [sto, dbb]
        log(f"budget at start: storage {sto / 1e6:.1f} MB, database {dbb / 1e6:.1f} MB")
        if sto > STORAGE_LIMIT or dbb > DB_LIMIT:
            log("budget already reached; nothing done")
            return 2
    slock = threading.Lock()
    stop = threading.Event()
    counters = collections.Counter()

    def download(job):
        paths, fetched = {}, {}
        for key, row in (("qp", job["qp"]), ("ms", job.get("ms")), ("in", job.get("ins"))):
            if not row:
                continue
            try:
                if row.get("local"):
                    # a copy, because cleanup() deletes what is in paths and the owner's file must stay
                    name = f"booklet-{uuid.uuid4().hex}.pdf"
                    paths[key] = shutil.copyfile(row["local"], os.path.join(a.pdf_dir, name))
                else:
                    try:
                        paths[key] = fetcher.get(row["url"])
                    except FetchError as e:
                        if not row.get("fallback"):
                            raise
                        log(f"  {job['key']}: {key} not readable in Drive ({e}); using the index")
                        row = row["fallback"]
                        job["ins" if key == "in" else key] = row
                        paths[key] = fetcher.get(row["url"])
                fetched[key] = now()
            except FetchError as e:
                if key == "qp":
                    raise
                log(f"  {job['key']}: {key} not downloaded ({e}); continuing without it")
        return paths, fetched

    def cleanup(paths):
        for p in paths.values():
            try:
                os.remove(p)
            except OSError:
                pass

    def finish(job, paths, fetched, res, t0):
        key = job["key"]
        rec = {"key": key, "board": job["board"], "level": job["level"], "syllabus": job["syllabus"], "ts": now()}
        try:
            if res["status"] == "skip":
                rec.update(status="skipped", reason=res["reason"])
                return rec
            if res["status"] == "error":
                rec.update(status="failed", reason=res["reason"])
                log("   trace:", res.get("trace", "").strip().splitlines()[-1:] if res.get("trace") else "")
                return rec
            payload, crops, stats = res["payload"], res["crops"], res["stats"]
            if a.dry_run:
                out = os.path.join(a.out or os.path.join(SCRATCH, "ingest", "dry"), key.replace("/", "_"))
                os.makedirs(out, exist_ok=True)
                for i, c in enumerate(crops):
                    with open(os.path.join(out, f"crop_{i:02d}.pdf"), "wb") as f:
                        f.write(c)
                with open(os.path.join(out, "payload.json"), "w") as f:
                    json.dump(payload, f, indent=1, ensure_ascii=False)
                rec.update(status="dry", **stats)
                return rec
            vid = versions.get(job["syllabus"])
            if not vid:
                rec.update(status="skipped", reason="syllabus not in catalog")
                return rec
            payload["syllabus_version_id"] = vid
            force = a.replace if a.source else a.redo
            if a.source or state.get(key, {}).get("status") != "ingested":     # the state file can be lost, or a syllabus code changed
                there = drive_source.bank_paper(sb, job, vid)
                diff = drive_source.differs(there[1], payload) if there else None
                if there and not (force and (diff or not a.source)):
                    old = {k: v for k, v in state.get(key, {}).items() if k in ("assets", "questions", "approved", "needs_review", "crop_bytes")}
                    rec.update(old, status="ingested", exam_paper_id=there[0], outcome="differs" if diff else "same", differs=diff)
                    return rec
            uploaded = []
            try:
                names = []
                for c in crops:
                    path = f"qa/{uuid.uuid4()}.pdf"
                    sb.upload(BUCKET, path, c, "application/pdf")
                    uploaded.append(path)
                    names.append(path)
                for q in payload["questions"]:
                    for asst in q["assets"]:
                        sp = asst["storage_path"]
                        if sp.startswith("__CROP_"):
                            asst["storage_path"] = names[int(sp[7:-2])]
                r = sb.rpc("ingest_paper", {"p": payload})
            except Exception as e:  # noqa: BLE001
                if uploaded:
                    try:
                        sb.delete_objects(BUCKET, uploaded)
                    except Exception:  # noqa: BLE001
                        pass
                msg = str(e)
                rec.update(status="skipped" if "used in generated papers" in msg else "failed",
                           reason=msg[:300])
                return rec
            prev = state.get(key, {}).get("assets") or []
            if prev:
                try:
                    sb.delete_objects(BUCKET, prev)      # crops of the replaced questions
                except Exception:  # noqa: BLE001
                    pass
            rec.update(status="ingested", exam_paper_id=(r or {}).get("exam_paper_id"), assets=uploaded, **stats)
            if a.source:           # ms_crops.py finds the mark scheme here, because the paper may not be in the index
                rec["job"] = {k: job[k] for k in ("key", "board", "level", "subject", "syllabus", "year", "series", "paper_number", "variant")} | {
                    "ms": job["ms"] and {k: job["ms"].get(k) for k in ("filename", "url", "local")}}
            return rec
        finally:
            cleanup(paths)
            rec["secs"] = round(time.time() - t0, 1)

    ctx = mp.get_context("fork")
    pool = cf.ProcessPoolExecutor(max_workers=a.workers, mp_context=ctx)
    dl_pool = cf.ThreadPoolExecutor(max_workers=2)
    up_pool = cf.ThreadPoolExecutor(max_workers=2)
    inflight = threading.Semaphore(a.workers + 3)
    done_n = [0]
    last_syll = [None]
    t_start = time.time()

    def on_done(job, t0, rec):
        rec["ocr_v"] = 1
        outcome = rec.pop("outcome", None)
        if a.source:
            rec["source"] = drive_source.file_ids(job)
            prev = state.get(job["key"], {})
            if prev.get("status") == "ingested" and rec["status"] in ("failed", "skipped"):
                # whatever is wrong with the Drive file, the paper is still in the bank; a failure is tried again
                outcome, reason = rec["status"], rec.get("reason", "")
                rec = {**prev, "ts": rec["ts"], "secs": rec.get("secs"), "source": rec["source"] if outcome == "skipped" else None}
        if not (a.dry_run and (a.booklets or a.source)):      # a trial must not hide which papers are waiting
            append_state(a.state, rec, slock)
        state[job["key"]] = rec
        counters[outcome or rec["status"]] += 1
        counters["crop_bytes"] += 0 if outcome else rec.get("crop_bytes", 0)
        done_n[0] += 1
        extra = f"q={rec.get('questions')} ok={rec.get('approved')} rev={rec.get('needs_review')} " \
                f"crops={rec.get('crop_bytes', 0) / 1e6:.2f}MB" if rec["status"] in ("ingested", "dry") else rec.get("reason", "")
        if outcome:
            extra = {"same": "already in the bank", "differs": f"in the bank with other content, not changed: {rec.get('differs')} ({'--replace' if a.source else '--redo'} puts this version there)"
                     }.get(outcome) or f"{reason} (the one in the bank stays)"
        log(f"[{done_n[0]}/{len(todo)}] {job['key']} {outcome or rec['status']} {extra} {rec.get('secs')}s")
        write_status()

    def pipeline(job):
        t0 = time.time()
        paths, fetched = {}, {}
        try:
            try:
                paths, fetched = download(job)
            except Exception as e:  # noqa: BLE001
                rec = {"key": job["key"], "board": job["board"], "level": job["level"], "syllabus": job["syllabus"],
                       "ts": now(), "status": "failed", "reason": f"download: {e}"[:300], "secs": round(time.time() - t0, 1)}
                on_done(job, t0, rec)
                return
            fut = pool.submit(_work, job, paths, fetched)
            res = fut.result()
            if res.get("status") == "error" and "PdfiumError" in res.get("reason", ""):
                # pdfium state in a long-lived worker can go bad; the file itself was validated on
                # download. Try once in a throw-away process before calling the paper failed.
                log(f"   {job['key']}: pdfium error in worker, retrying in a fresh process")
                with cf.ProcessPoolExecutor(max_workers=1, mp_context=ctx) as one:
                    res = one.submit(_work, job, paths, fetched).result()
            rec = up_pool.submit(finish, job, paths, fetched, res, t0).result()
            on_done(job, t0, rec)
        except Exception as e:  # noqa: BLE001
            cleanup(paths)
            rec = {"key": job["key"], "board": job["board"], "level": job["level"], "syllabus": job["syllabus"],
                   "ts": now(), "status": "failed", "reason": f"{type(e).__name__}: {e}"[:300], "secs": round(time.time() - t0, 1)}
            on_done(job, t0, rec)
        finally:
            inflight.release()

    runner = cf.ThreadPoolExecutor(max_workers=a.workers + 3)
    futures = []
    since_check = 0
    for job in todo:
        if stop.is_set():
            break
        if not a.dry_run and (job["syllabus"] != last_syll[0] and last_syll[0] is not None or since_check >= 40):
            for f in futures:          # let the syllabus finish before measuring
                f.result()
            futures = []
            since_check = 0
            try:
                sto, dbb = budget(sb)
                last_budget[:] = [sto, dbb]
                counters["crop_bytes"] = 0
                log(f"budget: storage {sto / 1e6:.1f} MB, database {dbb / 1e6:.1f} MB")
                if sto > STORAGE_LIMIT or dbb > DB_LIMIT:
                    log("budget reached: stopping before", job["key"])
                    write_status("STOPPED: budget reached")
                    stop.set()
                    break
            except Exception as e:  # noqa: BLE001
                log("budget check failed:", e)
        last_syll[0] = job["syllabus"]
        inflight.acquire()
        futures.append(runner.submit(pipeline, job))
        since_check += 1
    for f in futures:
        f.result()
    runner.shutdown()
    pool.shutdown()
    dl_pool.shutdown()
    up_pool.shutdown()
    log(f"done in {(time.time() - t_start) / 60:.1f} min:", dict(counters),
        f"downloaded {fetcher.bytes / 1e6:.1f} MB in {fetcher.requests} requests")
    if sb is not None:
        try:
            sto, dbb = budget(sb)
            log(f"budget at end: storage {sto / 1e6:.1f} MB, database {dbb / 1e6:.1f} MB")
            last_budget[:] = [sto, dbb]
            counters["crop_bytes"] = 0
            write_status("FINISHED" if not stop.is_set() else "STOPPED: budget reached")
        except Exception:  # noqa: BLE001
            pass
    return 0


def status(jobs, state) -> int:
    by = collections.defaultdict(collections.Counter)
    reasons = collections.Counter()
    for j in jobs:
        r = state.get(j["key"])
        st = r["status"] if r else "todo"
        g = (j["board"], j["level"])
        by[g][st] += 1
        if r and st == "ingested":
            by[g]["questions"] += r.get("questions", 0)
            by[g]["approved"] += r.get("approved", 0)
            by[g]["needs_review"] += r.get("needs_review", 0)
            by[g]["crop_bytes"] += r.get("crop_bytes", 0)
        if r and st in ("skipped", "failed"):
            reasons[(st, r.get("reason", "")[:70])] += 1
    for g, c in sorted(by.items()):
        print(g, dict(c))
    for (st, rs), n in reasons.most_common(25):
        print(f"  {st:8} {n:4}  {rs}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
