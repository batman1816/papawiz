"""Draft spec lines from Pearson "What students need to learn" tables.

Each chapter is given as CODE:LINE (its heading line in the text layer). Inside a chapter, an item
is a line that starts with an item label (a capital letter such as "A", or a number such as "1.1")
at the left margin, followed by the item text in the left column. Continuation lines of the left
column (indented like the item text, before the gap to the notes column) are joined.
Output: spec node lines "CODE | Title | LINE", items as topics coded CHAPTER + label.

Usage: python3 -I edx_items.py SOURCE_TXT CHAPTER_CODE:LINE[:TITLE] ... [--label letter|number]
       [--end LINE] [--maxlen N]
"""
import argparse
import re

ap = argparse.ArgumentParser()
ap.add_argument("source")
ap.add_argument("chapters", nargs="+")
ap.add_argument("--label", default="letter")
ap.add_argument("--end", type=int, default=None)
ap.add_argument("--maxlen", type=int, default=140)
ap.add_argument("--sep", default="")
ap.add_argument("--labelre", default=None, help="regex for item labels; the label is then used as the code")
ap.add_argument("--indent", default="  ")
a = ap.parse_args()

src = [re.sub(r"[\x00-\x08\x0b-\x1f]", "", l) for l in open(a.source, encoding="utf-8").read().split("\n")]
LBL = a.labelre or (r"[A-Z]" if a.label == "letter" else r"\d{1,2}\.\d{1,2}")
ITEM = re.compile(r"^(\s{0,3})(" + LBL + r")(\s+)(\S.*)$")
BOILER = re.compile(r"(Pearson Edexcel|Specification|Issue \d|© Pearson|What students need to learn|^\s*Notes\s*$)")

chaps = []
for c in a.chapters:
    parts = c.split(":", 2)
    chaps.append((parts[0], int(parts[1]), parts[2] if len(parts) > 2 else None))
ends = [ln for _, ln, _ in chaps[1:]] + [a.end or len(src)]
for (code, start, title), end in zip(chaps, ends):
    if title is None:
        title = re.sub(r"^\s*\d+\s+", "", src[start - 1]).strip()
    print(f"{a.indent[:-2]}{code} | {title} | {start}")
    i = start
    while i < end - 1:
        m = ITEM.match(src[i])
        if not m or BOILER.search(src[i]):
            i += 1
            continue
        col = len(m.group(1)) + len(m.group(2)) + len(m.group(3))
        text = re.split(r"\s{3,}", m.group(4))[0]
        ln = i + 1
        j = i + 1
        while j < end - 1:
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
        text = re.sub(r"\s+", " ", text).strip().rstrip(",;")
        if len(text) > a.maxlen:
            text = text[: a.maxlen].rsplit(" ", 1)[0] + " ..."
        icode = m.group(2) if a.labelre else f"{code}{a.sep}{m.group(2)}"
        print(f"{a.indent}{icode} | {text} | {ln}")
        i = j
