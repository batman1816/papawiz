"""Build tools/topics/trees/<board>-<code>.json from a hand-curated tree spec plus the official
syllabus text layer (used only to harvest classifier keywords from each node's own syllabus
statements).

Spec format (UTF-8 text, one node per line; indentation = level: 0 chapter, 2 topic, 4 subtopic):
    @board cambridge
    @code 0625
    @title Cambridge IGCSE Physics 0625 syllabus
    @edition 2023-2025 (Version 2)
    @url https://...
    @note free text (optional, repeatable)
    @paper <paper_number> = <chapter code>[, <chapter code> ...]   (optional, repeatable)
    1 | Motion, forces and energy
      1.1 | Physical quantities and measurement techniques | 469 | kw: vector, scalar
    A node line is: CODE | TITLE [| LINE[,LINE...]] [| kw: extra keyword, extra keyword]
    LINE = the 1-based line in the source text where the node's own statements start; the
    node's text runs to the next node line (in source order). Lines starting with '#' are comments.

Usage: python3 -I build_tree.py SPEC SOURCE.txt [OUT.json]"""
import json
import math
import os
import re
import sys
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from textutil import STOP, stem, surface_tokens  # noqa: E402

LEVELS = {0: "chapter", 1: "topic", 2: "subtopic"}
BOILER = re.compile(
    r'(www\.cambridgeinternational|Back to contents page|syllabus for 20\d\d|syllabus for exams|'
    r'Pearson Edexcel International|Specification\s*[–-]\s*Issue|©\s*Pearson|Pearson Education Limited|'
    r'^\s*(Core|Supplement|Notes and examples|Notes|Guidance|Content|Students should:?|What students need to learn:?|'
    r'Candidates should be able to:?|Learners should be able to:?|continued)\s*$|^\s*\d{1,3}\s*$)', re.I)


def parse_spec(path):
    meta = {"notes": [], "papers": {}}
    nodes = []
    for raw in open(path, encoding="utf-8"):
        line = raw.rstrip("\n")
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if line.startswith("@"):
            k, _, v = line[1:].partition(" ")
            v = v.strip()
            if k == "note":
                meta["notes"].append(v)
            elif k == "paper":
                p, _, chs = v.partition("=")
                meta["papers"][p.strip()] = [c.strip() for c in chs.split(",") if c.strip()]
            else:
                meta[k] = v
            continue
        indent = len(line) - len(line.lstrip(" "))
        parts = [p.strip() for p in line.strip().split("|")]
        code, title = parts[0], parts[1]
        lines, kw = [], []
        for extra in parts[2:]:
            if extra.lower().startswith("kw:"):
                kw += [k.strip() for k in extra[3:].split(",") if k.strip()]
            elif extra:
                lines += [int(x) for x in re.split(r'[,\s]+', extra) if x]
        nodes.append({"depth": indent // 2, "code": code, "title": title, "lines": lines, "kw": kw})
    return meta, nodes


def node_texts(nodes, src_lines):
    """Text span of each node: from each of its start lines to the next start line of any node."""
    starts = sorted({ln for n in nodes for ln in n["lines"]})
    texts = []
    for n in nodes:
        chunks = []
        for ln in n["lines"]:
            nxt = next((s for s in starts if s > ln), len(src_lines) + 1)
            body = [l for l in src_lines[ln:nxt - 1] if not BOILER.search(l)]  # skip the heading line
            chunks.append("\n".join(body))
        texts.append("\n".join(chunks))
    return texts


def keywords(texts, titles, extra, top=20):
    """Distinctive words and two-word phrases of each node's own statements (TF-IDF within the
    syllabus), returned in their most common surface form, after any hand-written extras."""
    docs, surf = [], defaultdict(Counter)
    for t in texts:
        words = surface_tokens(t)
        stems = [stem(w) for w in words]
        grams = Counter()

        def ok(w, s):
            return len(w) > 1 and not any(ch.isdigit() for ch in w) and w not in STOP and s not in STOP

        for w, st in zip(words, stems):
            if ok(w, st):
                grams[st] += 1
                surf[st][w] += 1
        for (w1, s1), (w2, s2) in zip(zip(words, stems), zip(words[1:], stems[1:])):
            if ok(w1, s1) and ok(w2, s2) and s1 != s2:
                g = s1 + " " + s2
                grams[g] += 1
                surf[g][w1 + " " + w2] += 1
        docs.append(grams)
    df = Counter()
    for d in docs:
        df.update(set(d))
    n = max(1, len(docs))
    out = []
    for d, title, ex in zip(docs, titles, extra):
        title_stems = {stem(w) for w in surface_tokens(title)}
        scored = []
        for g, tf in d.items():
            if all(p in title_stems for p in g.split(" ")):
                continue
            idf = math.log((n + 1) / (df[g] + 0.5))
            scored.append(((1 + math.log(tf)) * idf * (1.4 if " " in g else 1.0), g))
        scored.sort(reverse=True)
        merged = []
        for k in [e.strip().lower() for e in ex] + [surf[g].most_common(1)[0][0] for _, g in scored[:top]]:
            if k and k not in merged:
                merged.append(k)
        out.append(merged)
    return out


def build(spec, src, out=None):
    meta, nodes = parse_spec(spec)
    src_lines = open(src, encoding="utf-8", errors="replace").read().splitlines() if src else []
    texts = node_texts(nodes, src_lines) if src_lines else [""] * len(nodes)
    kws = keywords(texts, [n["title"] for n in nodes], [n["kw"] for n in nodes])
    stack, out_nodes, codes, counters = [], [], set(), Counter()
    for n, kw in zip(nodes, kws):
        d = n["depth"]
        if d not in LEVELS:
            raise SystemExit(f"bad indentation at {n['code']}")
        stack = stack[:d]
        if len(stack) != d:
            raise SystemExit(f"node {n['code']} has no parent at depth {d - 1}")
        parent = stack[-1] if stack else None
        if n["code"] in codes:
            raise SystemExit(f"duplicate code {n['code']}")
        codes.add(n["code"])
        if parent and "." in n["code"]:
            pcode = next(x["code"] for x in out_nodes if x["key"] == parent)
            if not n["code"].startswith(pcode + "."):
                raise SystemExit(f"node {n['code']} sits under {pcode}: check the order of the spec")
        counters[parent] += 1
        key = "n" + re.sub(r'[^A-Za-z0-9.]+', '_', n["code"])
        node = {"key": key, "parent_key": parent, "level": LEVELS[d], "code": n["code"],
                "title": n["title"], "sort_order": counters[parent]}
        if kw:
            node["keywords"] = kw
        out_nodes.append(node)
        stack.append(key)
    for p, chs in meta["papers"].items():
        for c in chs:
            if "n" + re.sub(r'[^A-Za-z0-9.]+', '_', c) not in {x["key"] for x in out_nodes}:
                raise SystemExit(f"@paper {p}: unknown chapter {c}")
    tree = {
        "syllabus_code": meta["code"],
        "board": meta["board"],
        "source": {"title": meta.get("title", ""), "edition": meta.get("edition", ""), "url": meta.get("url", "")},
        "nodes": out_nodes,
    }
    if meta["notes"]:
        tree["source"]["notes"] = meta["notes"]
    if meta["papers"]:
        tree["papers"] = {p: ["n" + re.sub(r'[^A-Za-z0-9.]+', '_', c) for c in chs] for p, chs in meta["papers"].items()}
    out = out or os.path.join(HERE, "trees", f"{meta['board']}-{meta['code']}.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(tree, f, ensure_ascii=False, indent=1)
        f.write("\n")
    levels = Counter(x["level"] for x in out_nodes)
    print(f"{os.path.basename(out)}: {len(out_nodes)} nodes ({levels['chapter']} chapters, "
          f"{levels['topic']} topics, {levels['subtopic']} subtopics)")
    return tree


if __name__ == "__main__":
    build(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] != "-" else None,
          sys.argv[3] if len(sys.argv) > 3 else None)
