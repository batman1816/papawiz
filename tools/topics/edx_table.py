"""Draft-spec helper for Pearson tables where a row starts with a code at the left margin
("1.1", or "1.1 Integers") and the title continues in the first column on following lines.
Prints `code | title | line` rows. Usage: python3 -I edx_table.py SOURCE.txt FROM TO [CODE_REGEX]"""
import re
import sys

path, a, b = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
code_re = re.compile(sys.argv[4] if len(sys.argv) > 4 else r'^(\d{1,2}\.\d{1,2})(?=\s|$)')
L = open(path, encoding="utf-8", errors="replace").read().splitlines()
i = a - 1
while i < min(b, len(L)):
    m = code_re.match(L[i])
    if m:
        code = m.group(1)
        first = re.split(r'\s{3,}|\t', L[i][m.end():].strip())[0] if L[i][m.end():].strip() else ""
        parts = [first] if first and not re.match(r'^[A-Z]\s', first) else []
        j = i + 1
        while j < len(L) and len(parts) < 4:
            seg = re.split(r'\s{3,}|\t', L[j])[0].strip() if not L[j].startswith(" ") else ""
            if not seg or code_re.match(L[j]):
                break
            parts.append(seg)
            j += 1
        print(f"{code} | {' '.join(parts).strip()} | {i + 1}")
    i += 1
