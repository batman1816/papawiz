"""Polite downloader for public syllabus/specification documents (used by the topic-tree
builder). Saves each URL into the given output directory (an untrusted-download area outside
the repo). Usage: python3 -I fetch.py OUTDIR URL [NAME]"""
import os
import sys
import time

import requests

UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"}


def fetch(url, out_path, tries=4, pause=1.0):
    last = None
    for attempt in range(tries):
        try:
            r = requests.get(url, headers=UA, timeout=90, allow_redirects=True)
            if r.status_code == 200 and r.content:
                with open(out_path, "wb") as f:
                    f.write(r.content)
                time.sleep(pause)
                return r.status_code, len(r.content), r.url
            last = (r.status_code, 0, r.url)
            if r.status_code in (403, 404, 410):
                break
        except requests.RequestException as e:
            last = (0, 0, str(e)[:200])
        time.sleep(3 * (attempt + 1))
    time.sleep(pause)
    return last


if __name__ == "__main__":
    outdir, url = sys.argv[1], sys.argv[2]
    name = sys.argv[3] if len(sys.argv) > 3 else url.rstrip("/").rsplit("/", 1)[-1] or "index.html"
    os.makedirs(outdir, exist_ok=True)
    print(*fetch(url, os.path.join(outdir, name)))
