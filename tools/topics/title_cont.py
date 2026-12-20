"""Report spec titles that continue on the next source line (narrow-column headings) and
print the joined title. Usage: python3 -I title_cont.py SPEC SOURCE.txt [--apply]"""
import re
import sys

spec, src = sys.argv[1], sys.argv[2]
L = open(src, encoding="utf-8", errors="replace").read().splitlines()
out, changed = [], 0
for raw in open(spec, encoding="utf-8"):
    line = raw.rstrip("\n")
    m = re.match(r'^(\s*)(\S+) \| (.+?) \| (\d+)(.*)$', line)
    if m:
        ind, code, title, ln, rest = m.groups()
        ln = int(ln.split(",")[0])
        head = L[ln - 1]
        pos = head.find(title.split()[0]) if title.split() else -1
        nxt = L[ln] if ln < len(L) else ""
        if pos > 0 and len(nxt) > pos and nxt[:pos].strip() == "" and nxt[pos:pos + 1].strip():
            cont = re.split(r'\s{3,}|\t', nxt[pos:].strip())[0]
            if cont and not re.match(r'^(\d|•|[A-Z]\s|Candidates|Learners|Core|Supplement|Notes|Students)', cont) and cont[0].islower():
                title = title + " " + cont
                line = f"{ind}{code} | {title} | {m.group(4)}{rest}"
                changed += 1
                print("JOIN", code, "->", title)
    out.append(line)
if "--apply" in sys.argv:
    open(spec, "w", encoding="utf-8").write("\n".join(out) + "\n")
print("changed", changed)
