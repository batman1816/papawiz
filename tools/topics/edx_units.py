"""Spec lines for Pearson IAL specifications split into units: each unit is a chapter and the
numbered sections ("1. Algebra and functions") of its "Unit content" are its topics.
Usage: python3 -I edx_units.py SOURCE_TXT CODE:LINE:TITLE ... --end LINE"""
import argparse
import re

ap = argparse.ArgumentParser()
ap.add_argument("source")
ap.add_argument("units", nargs="+")
ap.add_argument("--end", type=int, required=True)
ap.add_argument("--section-re", default=r"^\s{0,3}(\d{1,2})\.?\s+([A-Z][^\t]*?)\s*$")
ap.add_argument("--start-marker", default=r"Unit content|Content$")
a = ap.parse_args()
src = [re.sub(r"[\x00-\x08\x0b-\x1f]", "", l) for l in open(a.source, encoding="utf-8").read().split("\n")]
units = [u.split(":", 2) for u in a.units]
bounds = [int(u[1]) for u in units[1:]] + [a.end]
SEC = re.compile(a.section_re)
for (code, start, title), end in zip(units, bounds):
    start = int(start)
    print(f"{code} | {title} | {start}")
    on, seen = False, set()
    for i in range(start, end - 1):
        l = src[i]
        if re.search(a.start_marker, l):
            on = True
            continue
        if not on:
            continue
        m = SEC.match(l)
        if m and m.group(1) not in seen and not re.search(r"(Pearson|Specification|Issue \d)", l):
            t = re.split(r"\s{3,}", m.group(2))[0].rstrip(".")
            seen.add(m.group(1))
            print(f"  {code}.{m.group(1)} | {t} | {i + 1}")
