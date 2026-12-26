"""Loads the saved results of the SELECTs in queries.sql (plain JSON, or the Supabase tool's saved reply)."""
from __future__ import annotations

import json
import re


def _payload(path: str):
    with open(path) as f:
        s = f.read()
    try:
        d = json.loads(s)
        if isinstance(d, dict) and "result" in d:
            s = d["result"]
        else:
            return d
    except ValueError:
        pass
    m = re.search(r"<untrusted-data-([0-9a-f-]+)>\n(\[.*\])\n</untrusted-data-\1>", s, re.S)
    return json.loads(m.group(2))


def _values(paths: list, key: str) -> list:
    out = []
    for p in paths:
        for row in _payload(p):
            out += row.get(key) or []
    return out


def load_rows(paths: list) -> list:
    """One dict per unchecked question (query 1)."""
    # a later file wins, so a re-read of a few questions can be given after the first dumps
    return list({r["id"]: r for r in _values(sorted(paths), "questions")}.values())


def load_docs(paths: list) -> dict:
    """source document id -> (url, sha256) (query 2)."""
    return {d[0]: (d[1], d[2]) for d in _values(paths, "documents")}
