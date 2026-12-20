"""First-pass spec for a syllabus whose subject-content section has clean numbered headings.

Takes the outline (outline.py output) and keeps the numbered headings between the start of the
subject-content section and the next top-level section, reads the title and edition from the
syllabus title page and writes specs/<board>-<code>.spec. The spec is then reviewed by hand.

Usage: python3 -I auto_spec.py BOARD CODE OUTLINE SOURCE_TXT [--start-re RE] [--end-re RE]
           [--from N] [--to N] [--maxdepth D] [--strip RE]
"""
import argparse
import json
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
ROW = re.compile(r'^\s*(\d+)\s+(\S+)\s+(.*\S)\s*$')

ap = argparse.ArgumentParser()
ap.add_argument("board")
ap.add_argument("code")
ap.add_argument("outline")
ap.add_argument("source")
ap.add_argument("--start-re", default=r"^\d\s+Subject content$")
ap.add_argument("--end-re", default=r"^\d\s+(Details of the assessment|Assessment)")
ap.add_argument("--from", dest="start", type=int)
ap.add_argument("--to", dest="end", type=int)
ap.add_argument("--maxdepth", type=int, default=1)
ap.add_argument("--strip", default=None)
a = ap.parse_args()

rows = []
for raw in open(a.outline, encoding="utf-8"):
    m = ROW.match(raw)
    if m and ".." not in m.group(3):
        rows.append((int(m.group(1)), m.group(2), m.group(3).strip()))
src = [re.sub(r"[\x00-\x08\x0b-\x1f]", "", l) for l in open(a.source, encoding="utf-8").read().split("\n")]
TAB = re.compile(r'^\s{0,14}(\d{1,2}(?:\.\d{1,2})?)\s*\t\s*([A-Z][^\t]{2,140}?)(?:\s{2,}|\t|$)')
for i, l in enumerate(src, 1):
    m = TAB.match(l)
    if m and "continued" not in m.group(2):
        rows.append((i, m.group(1), re.sub(r'\s{2,}.*$', '', m.group(2).strip())))
rows.sort()
start = a.start
if start is None:
    hits = [ln for ln, c, t in rows if re.match(a.start_re, f"{c} {t}".replace("  ", " "))]
    start = hits[-1] if hits else 0
end = a.end
if end is None:
    hits = [ln for ln, c, t in rows if ln > start and re.match(a.end_re, f"{c} {t}")]
    end = hits[0] if hits else 10 ** 9

head = [l.strip() for l in src[:40] if l.strip()]
title_lines, edition, version = [], "", ""
for l in head[1:12]:
    if re.match(r'(Use this syllabus|For examination)', l):
        edition = re.sub(r'^(Use this syllabus for exams in|For examination in)\s*', '', l).rstrip(".")
    elif re.match(r'Version \d', l):
        version = l
    elif not edition and not re.match(r'Exams are', l):
        title_lines.append(l.replace("™", ""))
url = json.load(open(os.path.join(HERE, "sources.json")))[a.board][a.code]
title = " ".join(title_lines) + " syllabus"
out = [f"@board {a.board}", f"@code {a.code}", f"@title {title}",
       f"@edition {edition}{' (' + version + ')' if version else ''}", f"@url {url}"]
seen = set()
for ln, code, t in rows:
    if ln <= start or ln >= end:
        continue
    if a.strip:
        code = re.sub(a.strip, "", code)
    if not re.match(r'^\d+(\.\d+)*$', code) or code.count(".") > a.maxdepth or code in seen:
        continue
    if re.search(r'(content only|^Assessment objective|^AO\d)', t, re.I):
        continue
    seen.add(code)
    out.append(f"{'  ' * code.count('.')}{code} | {t} | {ln}")
path = os.path.join(HERE, "specs", f"{a.board}-{a.code}.spec")
open(path, "w", encoding="utf-8").write("\n".join(out) + "\n")
print(f"{path}: {len(out) - 5} nodes, lines {start}-{end}")
