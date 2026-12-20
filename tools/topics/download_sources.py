"""Download every official syllabus/specification PDF listed in sources.json into its own
directory under OUTROOT (an untrusted-download area outside the repo) and extract a text layer
with poppler's pdftotext (-layout). Skips files already present.
Usage: python3 -I download_sources.py OUTROOT"""
import json
import os
import subprocess
import sys
import time
import urllib.parse

import requests

HERE = os.path.dirname(os.path.abspath(__file__))
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"}


def main(outroot):
    src = json.load(open(os.path.join(HERE, "sources.json")))
    s = requests.Session()
    s.headers.update(UA)
    for board in ("cambridge", "edexcel"):
        for code, url in src[board].items():
            d = os.path.join(outroot, f"{board}-{code}")
            os.makedirs(d, exist_ok=True)
            pdf = os.path.join(d, "source.pdf")
            if not os.path.exists(pdf):
                ok = False
                for attempt in range(4):
                    try:
                        r = s.get(urllib.parse.quote(url, safe=":/"), timeout=120)
                        if r.status_code == 200 and r.content[:4] == b"%PDF":
                            open(pdf, "wb").write(r.content)
                            ok = True
                            break
                        print(code, "HTTP", r.status_code, r.headers.get("content-type"), flush=True)
                        if r.status_code in (403, 404, 410):
                            break
                    except requests.RequestException as e:
                        print(code, "ERR", e, flush=True)
                    time.sleep(4 * (attempt + 1))
                time.sleep(1.0)
                if not ok:
                    print(code, "FAILED", url, flush=True)
                    continue
            txt = os.path.join(d, "source.txt")
            if not os.path.exists(txt):
                subprocess.run(["pdftotext", "-layout", pdf, txt], check=False)
            info = subprocess.run(["pdfinfo", pdf], capture_output=True, text=True).stdout
            pages = next((l.split()[-1] for l in info.splitlines() if l.startswith("Pages:")), "?")
            print(f"{board:9} {code:6} pages={pages:>4} bytes={os.path.getsize(pdf):>9}", flush=True)


if __name__ == "__main__":
    main(sys.argv[1])
