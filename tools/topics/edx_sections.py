"""Draft-spec helper for Pearson International GCSE science specifications: a section heading
"N Title", a list of sub-topics "(a) Title" after "The following sub-topics are covered", and
later the sub-topic headings themselves. Usage: python3 -I edx_sections.py SOURCE.txt LINE [LINE...]
(LINE = 1-based line of each section heading in the content part)"""
import re
import sys

L = open(sys.argv[1], encoding="utf-8", errors="replace").read().splitlines()
starts = [int(x) for x in sys.argv[2:]]
for k, s in enumerate(starts):
    end = starts[k + 1] - 1 if k + 1 < len(starts) else s + 400
    m = re.match(r'^\s*(\d{1,2})\s+(.+?)\s*$', L[s - 1])
    num, title = m.group(1), m.group(2)
    print(f"{num} | {title} | {s}")
    subs, i = [], s
    while i < end and not re.match(r'^\s*\(a\)', L[i]):
        i += 1
    while i < end:
        mm = re.match(r'^\s*\(([a-z])\)\s+(.+?)\s*$', L[i])
        if not mm:
            if L[i].strip() and subs:
                if re.match(r'^\s{4,}\S', L[i]) and not L[i].strip().startswith(("Students", "The following")):
                    subs[-1][1] += " " + L[i].strip()
                    i += 1
                    continue
                break
            i += 1
            continue
        if any(x[0] == mm.group(1) for x in subs):
            break
        subs.append([mm.group(1), mm.group(2)])
        i += 1
    for letter, t in subs:
        line = next((j + 1 for j in range(i, end) if re.match(r'^\s*\(' + letter + r'\)\s+\S', L[j])), "")
        print(f"  {num}({letter}) | {re.sub(r'\s+', ' ', t)} | {line}")
