"""Curation helper: turn a draft spec (draft_spec.py output) into a final spec with
substitutions, dropped lines, notes and paper -> chapter mappings, then build the tree.
Used interactively while building the trees, e.g.
    from curate import fix
    fix("cambridge-0610", "Cambridge IGCSE Biology 0610 syllabus", "2023, 2024 and 2025 (Version 1)",
        subs=[("old", "new")], drop=[r"^AO\\d"], notes=["..."], papers=["1 = 1, 2"])"""
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
SCRATCH = os.environ.get("PAPAWIZ_TOPICS_WORK", "/tmp/claude-0/s/711542353282/scratchpad/topics")


def fix(name, title, edition, subs=(), drop=(), notes=(), papers=(), build=True, draft=None):
    s = open(draft or os.path.join(SCRATCH, "specs", name + ".draft"), encoding="utf-8").read()
    s = s.replace("@title \n", f"@title {title}\n").replace("@edition \n", f"@edition {edition}\n")
    for a, b in subs:
        if a not in s:
            raise SystemExit(f"{name}: substitution target not found: {a!r}")
        s = s.replace(a, b)
    lines = [l for l in s.splitlines() if not any(re.match(d, l.strip()) for d in drop)]
    hdr = [l for l in lines if l.startswith("@")]
    body = [l for l in lines if not l.startswith("@") and l.strip()]
    hdr += [f"@note {n}" for n in notes] + [f"@paper {p}" for p in papers]
    spec = os.path.join(HERE, "specs", name + ".spec")
    with open(spec, "w", encoding="utf-8") as f:
        f.write("\n".join(hdr + body) + "\n")
    if build:
        from build_tree import build as _build
        _build(spec, os.path.join(SCRATCH, "dl", name, "source.txt"))
    return spec
