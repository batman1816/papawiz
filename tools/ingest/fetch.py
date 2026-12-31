"""Polite downloader for the public past-paper index (same rules as the crawler that built the
manifest): one shared session, at most 2 downloads in flight, at least 0.4 s between request
starts, exponential backoff on errors and Cloudflare/HTML responses. Files are saved under a
name derived from the URL hash (never a server-supplied name) in a dedicated directory."""
from __future__ import annotations

import hashlib
import os
import re
import threading
import time
from urllib.parse import urlsplit

import requests

UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36"}
ALLOWED_HOST = "papers.xtremepape.rs"
DRIVE_HOST = "drive.usercontent.google.com"       # the owner's own files (drive_source.py)
GOOGLE = re.compile(r"(^|\.)(googleusercontent|google)\.com$")
MIN_GAP = 0.4          # seconds between request starts
MAX_PARALLEL = 2
MAX_BYTES = 60 * 1024 * 1024


class FetchError(RuntimeError):
    pass


def looks_complete(data: bytes, declared: int | None = None) -> str | None:
    """None when data looks like a whole PDF, else the reason it does not. Catches HTML/challenge
    pages, truncated bodies (length mismatch or no %%EOF near the end) and empty files."""
    if data[:5] != b"%PDF-":
        return f"not a PDF (starts {data[:12]!r})"
    if declared is not None and len(data) != declared:
        return f"truncated ({len(data)} of {declared} bytes)"
    if b"%%EOF" not in data[-2048:]:
        return f"truncated (no %%EOF in the last 2 KB of {len(data)} bytes)"
    return None


def cached_ok(path: str) -> bool:
    try:
        with open(path, "rb") as fh:
            head = fh.read(5)
            fh.seek(0, os.SEEK_END)
            size = fh.tell()
            fh.seek(max(0, size - 2048))
            tail = fh.read()
    except OSError:
        return False
    return head == b"%PDF-" and b"%%EOF" in tail


class Fetcher:
    def __init__(self, dest_dir: str, log=print):
        self.dest = dest_dir
        os.makedirs(dest_dir, exist_ok=True)
        self.s = requests.Session()
        self.s.headers.update(UA)
        self._gap_lock = threading.Lock()
        self._last = 0.0
        self._slots = threading.BoundedSemaphore(MAX_PARALLEL)
        self.log = log
        self.bytes = 0
        self.requests = 0

    def _wait_turn(self):
        with self._gap_lock:
            now = time.monotonic()
            wait = self._last + MIN_GAP - now
            if wait > 0:
                time.sleep(wait)
            self._last = time.monotonic()

    def path_for(self, url: str) -> str:
        return os.path.join(self.dest, hashlib.sha1(url.encode()).hexdigest()[:20] + ".pdf")

    def get(self, url: str, attempts: int = 8) -> str:
        """Downloads url to the destination directory and returns the local path."""
        host = url.split("/")[2] if "://" in url else ""
        if host not in (ALLOWED_HOST, DRIVE_HOST):
            raise FetchError(f"refusing host {host!r}")
        if host == DRIVE_HOST:
            attempts = min(attempts, 3)            # there is a second source for most papers
        out = self.path_for(url)
        if os.path.exists(out):
            if cached_ok(out):
                return out
            os.replace(out, out + ".bad")      # damaged leftover (kept for inspection, overwritten next time)
        last = ""
        for attempt in range(attempts):
            with self._slots:
                self._wait_turn()
                self.requests += 1
                try:
                    r = self.s.get(url, timeout=120, stream=True)
                    status = r.status_code
                    end = urlsplit(r.url).hostname or ""
                    if host == DRIVE_HOST and not GOOGLE.search(end):
                        r.close()
                        raise FetchError(f"Drive sent us to {end!r}")
                    ctype = r.headers.get("content-type", "")
                    data = b""
                    declared = None
                    if r.headers.get("content-encoding") in (None, "", "identity") and r.headers.get("content-length", "").isdigit():
                        declared = int(r.headers["content-length"])
                    if status == 200:
                        chunks, n = [], 0
                        for chunk in r.iter_content(65536):
                            chunks.append(chunk)
                            n += len(chunk)
                            if n > MAX_BYTES:
                                raise FetchError("file too large")
                        data = b"".join(chunks)
                    r.close()
                except requests.RequestException as e:
                    status, ctype, data, declared, last = 0, "", b"", None, repr(e)[:200]
            problem = looks_complete(data, declared) if status == 200 else None
            if status == 200 and problem is None:
                tmp = out + ".part"
                with open(tmp, "wb") as fh:
                    fh.write(data)
                os.replace(tmp, out)
                self.bytes += len(data)
                return out
            if status == 404:
                raise FetchError("404 not found")
            if status == 200:
                last = f"{problem} [{ctype[:40]}]"          # error page, challenge page or short body
            elif status:
                last = f"HTTP {status}"
            delay = min(300, 5 * (2 ** attempt))
            self.log(f"  fetch retry {attempt + 1}/{attempts} in {delay}s: {last}")
            time.sleep(delay)
        raise FetchError(f"gave up: {last}")
