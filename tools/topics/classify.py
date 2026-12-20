"""Tag approved questions with syllabus topics, without any model or paid service.

For each syllabus version that has a tree in tools/topics/trees and approved questions:
  * every tree node gets a document: its title (weighted), its harvested keywords and its
    children's titles; ancestors' titles are added with a small weight;
  * each question's text (all parts plus its mark scheme) is scored against every node with BM25
    over maths-aware tokens (textutil.tokens);
  * scores become a probability over nodes (softmax with temperature); the tree's `papers` map
    (paper number -> chapters) down-weights chapters the question's paper does not examine;
  * probability mass is summed up the tree. The primary tag is found by walking down from the best
    chapter while the best child still holds at least CHILD_SHARE of its parent's mass; its
    confidence is that node's mass. Up to two secondary tags are the best other branches with mass
    of at least SECONDARY_MIN. A question whose best chapter has less than FLOOR mass, or whose
    text matches nothing, is left untagged (its earlier classifier tags are cleared).
Results go to ingest_question_topics (batches of 200), which replaces only earlier classifier rows,
so re-running is idempotent; tags added by staff are never touched. A state file records the
questions done per version (keyed by a hash of the question text and tree), so an interrupted run
resumes where it stopped; --fresh ignores it.

Usage:
  python3 tools/topics/classify.py --all                  # every syllabus with questions
  python3 tools/topics/classify.py cambridge-4024 ...      # selected trees
  python3 tools/topics/classify.py --all --dry-run         # score and report, write nothing
  python3 tools/topics/classify.py --eval tools/topics/eval/labels.json   # precision on hand labels
"""
import argparse
import glob
import hashlib
import json
import math
import os
import re
import sys
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from sb import Supabase  # noqa: E402
from textutil import tokens as _tokens, STOP, stem  # noqa: E402
from load_trees import catalog_versions  # noqa: E402

BOARDS = {"cambridge": "Cambridge", "edexcel": "Edexcel"}
STATE = os.environ.get("PAPAWIZ_CLASSIFY_STATE",
                       os.path.join(os.path.expanduser("~"), ".cache", "papawiz", "classify_state.json"))
TITLE_W, KW_W, CHILD_W, ANC_W = 3, 1, 0.5, 0.5
TEMP = 0.15           # softmax temperature, as a fraction of the best BM25 score
OFF_PAPER = 0.15      # weight for chapters the paper does not examine
FLOOR = 0.30          # minimum mass of the best chapter to tag at all
MIN_SCORE = 1.0       # minimum raw BM25 score of the best node
CHILD_SHARE = 0.55    # descend while the best child keeps this share of its parent's mass
SECONDARY_MIN = 0.15
BATCH = 200


# ---------------------------------------------------------------- text
# Exam and mark-scheme boilerplate that says nothing about the topic.
EXAM_STOP = {stem(w) for w in """
answer answers mark marks award awarded oe isw ot cao ft dep accept allow ignore ignored condone
final correct incorrect deduct misread earn earned consistent follow through method methods
candidate candidates diagram diagrams scale not show find value values work out give write down
calculate complete table question questions statement statements which what state explain
describe suggest name label space spaces box boxes tick cross line lines total page blank
better seen spoilt attempt attempts alternative convention error errors difficulty
comma case ii iii iv implied implies intention dependent clear mark-scheme
one two three four five six example following shown below above use using used each
""".split()}


def tokens(text):
    return [t for t in _tokens(text) if len(t) > 1 and t not in STOP and t not in EXAM_STOP
            and not t.isdigit()]


def content_text(c):
    out = []

    def walk(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if isinstance(v, str):
                    if k in ("text", "latex", "alt", "caption", "value"):
                        out.append(v)
                else:
                    walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
        elif isinstance(o, str):
            out.append(o)
    walk(c)
    return " ".join(out)


# ---------------------------------------------------------------- model
class TreeModel:
    def __init__(self, tree):
        self.tree = tree
        self.nodes = tree["nodes"]
        self.by_key = {n["key"]: n for n in self.nodes}
        self.children = defaultdict(list)
        for n in self.nodes:
            self.children[n["parent_key"]].append(n["key"])
        docs = {}
        for n in self.nodes:
            c = Counter()
            for t in tokens(n["title"]):
                c[t] += TITLE_W
            for kw in n.get("keywords", []):
                for t in tokens(kw):
                    c[t] += KW_W
            for ck in self.children[n["key"]]:
                for t in tokens(self.by_key[ck]["title"]):
                    c[t] += CHILD_W
            p = n["parent_key"]
            while p:
                for t in tokens(self.by_key[p]["title"]):
                    c[t] += ANC_W
                p = self.by_key[p]["parent_key"]
            docs[n["key"]] = c
        self.docs = docs
        self.len = {k: sum(c.values()) for k, c in docs.items()}
        self.avg = sum(self.len.values()) / max(1, len(self.len))
        df = Counter()
        for c in docs.values():
            df.update(set(c))
        N = len(docs)
        self.idf = {t: math.log(1 + (N - d + 0.5) / (d + 0.5)) for t, d in df.items()}
        self.chapter_of = {}
        for n in self.nodes:
            k = n["key"]
            while self.by_key[k]["parent_key"]:
                k = self.by_key[k]["parent_key"]
            self.chapter_of[n["key"]] = k
        self.papers = {norm_paper(p): set(v) for p, v in tree.get("papers", {}).items()}

    def bm25(self, qtoks, k1=1.2, b=0.3):
        qc = Counter(t for t in qtoks if t in self.idf)
        scores = {}
        for k, doc in self.docs.items():
            s, dl = 0.0, self.len[k]
            for t, qf in qc.items():
                f = doc.get(t)
                if f:
                    s += self.idf[t] * f * (k1 + 1) / (f + k1 * (1 - b + b * dl / self.avg)) * (1 + math.log(qf))
            scores[k] = s
        return scores

    def classify(self, text, paper=None):
        scores = self.bm25(tokens(text))
        best = max(scores.values()) if scores else 0
        if best < MIN_SCORE:
            return [], best
        allowed = self.papers.get(norm_paper(paper)) if paper else None
        w = {}
        for k, s in scores.items():
            x = math.exp((s - best) / (TEMP * best))
            if allowed and self.chapter_of[k] not in allowed:
                x *= OFF_PAPER
            w[k] = x
        z = sum(w.values())
        own = {k: v / z for k, v in w.items()}
        mass = {}

        def total(k):
            if k not in mass:
                mass[k] = own[k] + sum(total(c) for c in self.children[k])
            return mass[k]
        roots = self.children[None]
        for r in roots:
            total(r)

        def descend(k):
            while self.children[k]:
                c = max(self.children[k], key=lambda x: mass[x])
                if mass[c] < CHILD_SHARE * mass[k]:
                    break
                k = c
            return k
        top = max(roots, key=lambda r: mass[r])
        if mass[top] < FLOOR:
            return [], best
        prim = descend(top)
        out = [(prim, mass[prim], True)]
        blocked = set()
        k = prim
        while k:
            blocked.add(k)
            k = self.by_key[k]["parent_key"]
        cands = []
        for k in self.nodes:
            kk = k["key"]
            if kk in blocked or self.is_desc(kk, prim) or mass[kk] < SECONDARY_MIN:
                continue
            cands.append(kk)
        # prefer the deepest node of each candidate branch
        cands.sort(key=lambda k: (-mass[k]))
        for kk in cands:
            if len(out) >= 3:
                break
            if any(self.is_desc(kk, o[0]) or self.is_desc(o[0], kk) for o in out):
                continue
            d = descend(kk)
            if any(self.is_desc(d, o[0]) or self.is_desc(o[0], d) or d == o[0] for o in out):
                continue
            out.append((d, mass[d], False))
        return out, best

    def is_desc(self, a, b):
        """True if node a lies below node b."""
        p = self.by_key[a]["parent_key"]
        while p:
            if p == b:
                return True
            p = self.by_key[p]["parent_key"]
        return False


def norm_paper(p):
    if p is None:
        return None
    p = str(p).strip().upper()
    p = re.sub(r"/\d+$", "", p)
    return p


# ---------------------------------------------------------------- data
def load_trees(names):
    files = sorted(glob.glob(os.path.join(HERE, "trees", "*.json")))
    if names:
        files = [f for f in files if os.path.basename(f)[:-5] in names]
    return [(os.path.basename(f)[:-5], json.load(open(f, encoding="utf-8"))) for f in files]


def fetch_questions(sb, vid):
    qs = sb.select("questions", {
        "select": "id,question_number,exam_paper_id,question_parts(display_label,content)",
        "syllabus_version_id": f"eq.{vid}", "status": "eq.approved", "order": "id"})
    if not qs:
        return []
    papers = {}
    pids = sorted({q["exam_paper_id"] for q in qs if q.get("exam_paper_id")})
    for i in range(0, len(pids), 100):
        for p in sb.select("exam_papers", {"select": "id,paper_number,component_code",
                                           "id": f"in.({','.join(pids[i:i + 100])})"}):
            papers[p["id"]] = p.get("paper_number") or p.get("component_code")
    ms = defaultdict(list)
    ids = [q["id"] for q in qs]
    for i in range(0, len(ids), 100):
        for m in sb.select("mark_schemes", {"select": "question_id,content",
                                            "question_id": f"in.({','.join(ids[i:i + 100])})"}):
            ms[m["question_id"]].append(content_text(m.get("content")))
    out = []
    for q in qs:
        parts = sorted(q.get("question_parts") or [], key=lambda p: p.get("display_label") or "")
        text = " ".join(content_text(p.get("content")) for p in parts)
        out.append({"id": q["id"], "number": q.get("question_number"), "paper": papers.get(q.get("exam_paper_id")),
                    "text": text, "ms": " ".join(ms.get(q["id"], []))})
    return out


def qhash(q, tree_sig):
    return hashlib.sha1((tree_sig + str(q["paper"]) + q["text"] + q["ms"]).encode()).hexdigest()[:16]


def load_state():
    try:
        return json.load(open(STATE))
    except (OSError, ValueError):
        return {}


def save_state(st):
    os.makedirs(os.path.dirname(STATE), exist_ok=True)
    tmp = STATE + ".tmp"
    json.dump(st, open(tmp, "w"))
    os.replace(tmp, STATE)


# ---------------------------------------------------------------- main
def run(args):
    sb = Supabase()
    versions = catalog_versions(sb)
    st = {} if args.fresh else load_state()
    report = []
    for name, tree in load_trees(args.trees if not args.all else None):
        vid = versions.get((BOARDS[tree["board"]], tree["syllabus_code"]))
        if not vid:
            continue
        qs = fetch_questions(sb, vid)
        if not qs:
            continue
        live = {r["code"]: r["id"] for r in sb.rpc_get("syllabus_tree", {"p_version": vid})}
        key2id = {n["key"]: live.get(n["code"]) for n in tree["nodes"]}
        if not all(key2id.values()):
            print(f"{name}: live tree differs from the file; run load_trees.py first, skipped")
            continue
        model = TreeModel(tree)
        sig = hashlib.sha1(json.dumps(tree["nodes"], sort_keys=True).encode()).hexdigest()[:8] + \
            f"{TEMP}{FLOOR}{CHILD_SHARE}{SECONDARY_MIN}{OFF_PAPER}{MIN_SCORE}"
        done = st.setdefault(vid, {})
        rows, tagged, skipped = [], 0, 0
        for q in qs:
            h = qhash(q, sig)
            if done.get(q["id"]) == h:
                skipped += 1
                tagged += 1 if done.get(q["id"] + ":t") else 0
                continue
            res, _ = model.classify(q["text"] + " " + q["ms"], q["paper"])
            topics = [{"node_id": key2id[k], "is_primary": p, "confidence": round(min(c, 0.999), 3)}
                      for k, c, p in res]
            rows.append((q["id"], h, topics))
            tagged += 1 if topics else 0
        if not args.dry_run:
            for i in range(0, len(rows), BATCH):
                chunk = rows[i:i + BATCH]
                sb.rpc("ingest_question_topics", {"p_rows": [{"question_id": qid, "topics": t} for qid, _, t in chunk]})
                for qid, h, t in chunk:
                    done[qid] = h
                    done[qid + ":t"] = bool(t)
                save_state(st)
        report.append((name, len(qs), tagged, skipped))
        print(f"{name}: {len(qs)} approved questions, {tagged} tagged, {len(qs) - tagged} left untagged"
              f"{f', {skipped} unchanged since last run' if skipped else ''}")
    print(f"total: {sum(r[1] for r in report)} questions, {sum(r[2] for r in report)} tagged")


any_hit = 0


def evaluate(path):
    """Primary precision on hand labels: {"<tree name>": {"<question id>": "<node code>", ...}}."""
    labels = json.load(open(path))
    sb = Supabase()
    versions = catalog_versions(sb)
    trees = dict(load_trees(list(labels)))
    tot = right = answered = parent_ok = 0
    for name, lab in labels.items():
        tree = trees[name]
        vid = versions[(BOARDS[tree["board"]], tree["syllabus_code"])]
        model = TreeModel(tree)
        code2key = {n["code"]: n["key"] for n in tree["nodes"]}
        qs = {q["id"]: q for q in fetch_questions(sb, vid)}
        r_n = a_n = c_n = 0
        global any_hit
        for qid, code in lab.items():
            q = qs.get(qid)
            if not q:
                continue
            res, _ = model.classify(q["text"] + " " + q["ms"], q["paper"])
            tot += 1
            r_n += 1
            if not res:
                continue
            answered += 1
            a_n += 1
            gold, got = code2key[code], res[0][0]
            any_hit += any(k == gold for k, _, _ in res)
            if got == gold:
                right += 1
                c_n += 1
            elif model.is_desc(got, gold) or model.is_desc(gold, got) or \
                    model.chapter_of[got] == model.chapter_of[gold]:
                parent_ok += 1
        print(f"{name}: {r_n} labelled, {a_n} tagged, {c_n} primary exactly right")
    print(f"overall: {tot} labelled, {answered} tagged ({answered / max(1, tot):.0%}), "
          f"exact primary precision {right / max(1, answered):.0%}, "
          f"same chapter or ancestor {(right + parent_ok) / max(1, answered):.0%}, "
          f"label among the primary and secondary tags {any_hit / max(1, answered):.0%}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("trees", nargs="*", help="tree names such as cambridge-4024")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--fresh", action="store_true", help="ignore the resume state and re-tag everything")
    ap.add_argument("--eval", metavar="LABELS_JSON")
    a = ap.parse_args()
    if a.eval:
        evaluate(a.eval)
    elif a.all or a.trees:
        run(a)
    else:
        ap.print_help()
