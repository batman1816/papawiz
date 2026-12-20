"""Add node lines to a spec and re-sort the node lines by their source line number.
Usage: python3 addnodes.py SPEC "CODE | TITLE | LINE" ...   (indentation follows the dots in CODE;
codes without dots are chapters, so this suits specs whose codes are dotted numbers)"""
import re
import sys

path, new = sys.argv[1], sys.argv[2:]
lines = open(path, encoding="utf-8").read().rstrip("\n").split("\n")
hdr = [l for l in lines if l.startswith("@")]
body = [l for l in lines if l.strip() and not l.startswith("@")]
for n in new:
    code = n.split("|")[0].strip()
    body = [l for l in body if l.split("|")[0].strip() != code]
    body.append("  " * code.count(".") + n.strip())
body.sort(key=lambda l: int(re.split(r"[,\s]", l.split("|")[2].strip())[0]))
open(path, "w", encoding="utf-8").write("\n".join(hdr + body) + "\n")
print(f"{path}: {len(body)} nodes")
