"""Draft a tree spec (see build_tree.py) from an outline listing (outline.py output), as a
starting point for hand curation.
Usage: python3 -I draft_spec.py BOARD CODE OUTLINE.txt [--from N] [--to N] [--strip REGEX]
       [--maxdepth D] [--edition TEXT] [--title TEXT]"""
import argparse
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
ROW = re.compile(r'^\s*(\d+)\s+(\S+)\s\s(.+)$')

ap = argparse.ArgumentParser()
ap.add_argument("board")
ap.add_argument("code")
ap.add_argument("outline")
ap.add_argument("--from", dest="start", type=int, default=0)
ap.add_argument("--to", dest="end", type=int, default=10 ** 9)
ap.add_argument("--strip", default=None)
ap.add_argument("--maxdepth", type=int, default=2)
ap.add_argument("--edition", default="")
ap.add_argument("--title", default="")
a = ap.parse_args()

src = json.load(open(os.path.join(HERE, "sources.json")))
url = src[a.board][a.code]
order, nodes = [], {}
for raw in open(a.outline, encoding="utf-8"):
    m = ROW.match(raw)
    if not m:
        continue
    ln, code, title = int(m.group(1)), m.group(2), m.group(3).strip()
    if ln < a.start or ln > a.end:
        continue
    if a.strip:
        code = re.sub(a.strip, "", code)
    if code.count(".") > a.maxdepth:
        continue
    bad = re.search(r'(content only|\.{5,}|^Assessment objective|^AO\d)', title, re.I)
    if code not in nodes:
        nodes[code] = {"title": None if bad else title, "lines": [ln]}
        order.append(code)
    else:
        nodes[code]["lines"].append(ln)
        if not nodes[code]["title"] and not bad:
            nodes[code]["title"] = title


def sort_key(c):
    return [int(x) if x.isdigit() else x for x in re.split(r'[.]', re.sub(r'^[A-Za-z]+', '', c) or "0")]


print(f"@board {a.board}\n@code {a.code}\n@title {a.title}\n@edition {a.edition}\n@url {url}")
for c in order:
    n = nodes[c]
    print(f"{'  ' * c.count('.')}{c} | {n['title'] or '??'} | {','.join(map(str, n['lines']))}")
