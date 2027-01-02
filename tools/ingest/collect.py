"""Collects every PDF of our subjects, all years, from the public index the importer uses, for the owner's own Drive.

    PY -I tools/ingest/collect.py list  <list.json>            # listing pages only: [{path, size}]
    PY -I tools/ingest/collect.py fetch <list.json> <mirror> papers|reports [2021-2026]
                                                               # into <mirror>/<path>, newest first, resumable

Two requests at a time with a pause, like fetch.py. The folders are the ones our own papers came from
(manifest_all.json), so the subjects are exactly the 63 in the catalogue."""
from __future__ import annotations

import html
import json
import os
import re
import sys
import time
import urllib.parse
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import requests  # noqa: E402

from fetch import UA, Fetcher, FetchError  # noqa: E402

BASE = "https://papers.xtremepape.rs/"
INDEX = os.environ.get("PAPAWIZ_INDEX", "/tmp/claude-0/s/711542353282/scratchpad/corpus/manifest_all.json")
ROW = re.compile(r'href="((?:CAIE|Edexcel)/[^"]+\.pdf)".*?<td class="fsize">([^<]+)</td>', re.S)
DIRS = re.compile(r'href="index\.php\?dirpath=([^"&]+)')
UNIT = {"B": 1, "KB": 1024, "MB": 1024 ** 2, "GB": 1024 ** 3}
SESSION = requests.Session()
SESSION.headers.update(UA)


def size_of(text: str) -> int:
    n, unit = text.split()
    return int(float(n) * UNIT[unit])


def listing(path: str) -> tuple[list, list]:
    """([(file, bytes)], folders) of one page of the index."""
    url = BASE + "index.php?dirpath=" + urllib.parse.quote_plus(path, safe="./") + "&order=0"
    for attempt in range(6):
        try:
            r = SESSION.get(url, timeout=60)
            if r.status_code == 200 and "<title>Papers | XtremePapers" in r.text:
                time.sleep(0.4)
                return ([(urllib.parse.unquote(html.unescape(h)), size_of(s)) for h, s in ROW.findall(r.text)],
                        sorted({urllib.parse.unquote_plus(d) for d in DIRS.findall(r.text)}))
        except requests.RequestException:
            pass
        time.sleep(5 * (attempt + 1))
    raise RuntimeError("no answer for " + path)


def everything(folder: str) -> list:
    """All PDFs of a folder and the folders below it."""
    here = f"./{folder.strip('/')}/"
    files, subs = listing(here)
    for d in subs:
        if d.startswith(here) and d != here and d.count("/") == here.count("/") + 1:
            files += everything(d[2:])
    return files


def folders() -> list:
    with open(INDEX) as f:
        paths = {urllib.parse.unquote(r["url"][len(BASE):]) for r in json.load(f)}
    return sorted({"/".join(p.split("/")[:3]) for p in paths})


def year_of(path: str) -> int:
    name = path.rsplit("/", 1)[-1]
    m = re.match(r"\d{4}_[a-z](\d{2})(?:_|\.)", name)
    if m:
        return 2000 + int(m[1])
    m = re.search(r"/(\d{4}) ", path)
    return int(m[1]) if m else 0


CAIE_KIND = re.compile(r"/\d{4}_[msw]\d\d_([a-z]{2})(?:_|\.)", re.I)


def kind_of(path: str) -> str | None:
    """papers: what a student sits or checks with; reports: what the examiners wrote; None: for teachers, or no exam at all."""
    if path.startswith("CAIE/"):
        m = CAIE_KIND.search(path)
        k = m[1].lower() if m else ""
        return "papers" if k in ("qp", "ms", "in", "pm", "sf", "gt") else "reports" if k == "er" else None
    parts = path.split("/")
    folder = parts[4].lower() if len(parts) > 5 else ""
    return "papers" if folder.startswith(("question", "mark")) else "reports" if folder.startswith("exam") else None


def main() -> int:
    cmd, out = sys.argv[1], sys.argv[2]
    if cmd == "list":
        todo, found = folders(), []
        with ThreadPoolExecutor(2) as pool:
            for folder, files in zip(todo, pool.map(everything, todo)):
                print(f"{folder}: {len(files)} files, {sum(s for _, s in files) / 1e6:.0f} MB", flush=True)
                found += files
        with open(out, "w") as f:
            json.dump([{"path": p, "size": s} for p, s in found], f, indent=0)
        print(f"total {len(found)} files, {sum(s for _, s in found) / 1e9:.2f} GB")
        return 0

    mirror, what = sys.argv[3], sys.argv[4]
    first, last = (int(x) for x in (sys.argv[5] if len(sys.argv) > 5 else "1-9999").split("-"))
    fetcher = Fetcher(os.path.join(mirror, ".tmp"), log=lambda *x: None)
    with open(out) as f:
        files = [r["path"] for r in json.load(f) if kind_of(r["path"]) == what and first <= year_of(r["path"]) <= last]
    files.sort(key=lambda p: (-year_of(p), p))

    def one(path: str) -> str:
        to = os.path.join(mirror, path)
        if os.path.exists(to):
            return "there"
        try:
            got = fetcher.get(BASE + urllib.parse.quote(path))
        except FetchError as e:
            return f"failed {path}: {e}"[:200]
        os.makedirs(os.path.dirname(to), exist_ok=True)
        os.replace(got, to)
        return "ok"

    print(f"{len(files)} files", flush=True)
    bad = 0
    with ThreadPoolExecutor(2) as pool:
        for n, r in enumerate(pool.map(one, files), 1):
            bad += r.startswith("failed")
            if r.startswith("failed") or n % 100 == 0 or n == len(files):
                print(f"{time.strftime('%H:%M:%S')} {n}/{len(files)} {r}", flush=True)
    print(f"done, {bad} failed", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
