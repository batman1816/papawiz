"""Print spec lines for "Theme N: Title" headings followed by bullet-point topics.
Usage: python3 -I themes.py SOURCE_TXT FROM_LINE TO_LINE [CODE_PREFIX]"""
import re
import sys

src = [re.sub(r"[\x00-\x08\x0b-\x1f]", "", l) for l in open(sys.argv[1], encoding="utf-8").read().split("\n")]
a, b = int(sys.argv[2]), int(sys.argv[3])
pre = sys.argv[4] if len(sys.argv) > 4 else "T"
theme, k = None, 0
for i in range(a - 1, b):
    l = src[i].strip()
    m = re.match(r"^Theme (\d+)\s*[:–-]\s*(.+)$", l)
    if m:
        theme, k = m.group(1), 0
        print(f"{pre}{theme} | {m.group(2).strip()} | {i + 1}")
        continue
    m = re.match(r"^[•●]\s*(.+)$", l)
    if m and theme:
        k += 1
        print(f"  {pre}{theme}.{k} | {m.group(1).strip().rstrip('.')} | {i + 1}")
    elif theme and k and l and not re.match(r"^(Pearson|Specification|\d+\s)", l) and src[i].startswith("  "):
        pass
