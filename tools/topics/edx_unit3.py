"""Spec lines for Pearson IAL specifications whose unit content has numbered topics (x.3.n Title)
and numbered items in the left column of "What students need to learn" tables.
Unit -> chapter (code = unit number), topic -> topic (code x.3.n), item -> subtopic (code
x.3.n.<item number>; repeated "(continued)" items are skipped).
Usage: python3 -I edx_unit3.py SOURCE_TXT UNIT:LINE:TITLE ... --end LINE [--no-items]"""
import argparse
import re

ap = argparse.ArgumentParser()
ap.add_argument("source")
ap.add_argument("units", nargs="+")
ap.add_argument("--end", type=int, required=True)
ap.add_argument("--no-items", action="store_true")
a = ap.parse_args()
src = [re.sub(r"[\x00-\x08\x0b-\x1f]", "", l) for l in open(a.source, encoding="utf-8").read().split("\n")]
TOP = re.compile(r"^\s{0,3}(\d\.3\.\d+)\s+([A-Z].*?)\s*$")
ITEM = re.compile(r"^(\s{0,3})(\d{1,2})(\s+)(\S.*)$")
BOILER = re.compile(r"(Pearson Edexcel|Specification|Issue \d|© Pearson|What students need|Unit content)")
units = [u.split(":", 2) for u in a.units]
ubounds = [int(u[1]) for u in units[1:]] + [a.end]
for (uc, us, ut), ue in zip(units, ubounds):
    us = int(us)
    print(f"{uc} | {ut} | {us}")
    tops, seen = [], set()
    for i in range(us, ue):
        m = TOP.match(src[i - 1])
        if m and m.group(1) not in seen and m.group(1).startswith(uc + "."):
            seen.add(m.group(1))
            t = re.sub(r"\s*\(continued\)$", "", m.group(2))
            nxt = src[i].strip()
            if nxt and not re.match(r"(What students|\d)", nxt) and len(nxt) < 40 and not t.endswith(")"):
                t += " " + nxt
            tops.append((m.group(1), t, i))
    tb = [t[2] for t in tops[1:]] + [ue]
    for (tc, tt, tl), te in zip(tops, tb):
        print(f"  {tc} | {tt} | {tl}")
        if a.no_items:
            continue
        i = tl
        while i < te - 1:
            m = ITEM.match(src[i])
            if not m or BOILER.search(src[i]):
                i += 1
                continue
            col = len(m.group(1)) + len(m.group(2)) + len(m.group(3))
            text = re.split(r"\s{3,}", m.group(4))[0]
            ln, j = i + 1, i + 1
            while j < te - 1:
                l = src[j]
                if not l.strip() or ITEM.match(l) or BOILER.search(l):
                    break
                ind = len(l) - len(l.lstrip())
                if abs(ind - col) > 2:
                    if ind < col - 2:
                        break
                    j += 1
                    continue
                text += " " + re.split(r"\s{3,}", l.strip())[0]
                j += 1
            text = re.sub(r"\s+", " ", text).strip()
            code = f"{tc}.{m.group(2)}"
            if re.match(r"[A-Z(]", text) and "(continued)" not in text and code not in seen:
                seen.add(code)
                print(f"    {code} | {text} | {ln}")
            i = j
