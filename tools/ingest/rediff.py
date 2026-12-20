"""Recompute difficulty (heuristic v2) for questions already in the bank, via REST with the importer's
staff login. Dry run by default: prints before/after counts per syllabus. `--apply` writes the changes.
Questions whose difficulty_source is not 'heuristic' (e.g. set by an admin) are left alone.
    PY -I tools/ingest/rediff.py [--syllabus 0580 ...] [--apply]"""
from __future__ import annotations

import argparse
import collections
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build  # noqa: E402
import difficulty  # noqa: E402
from sbclient import Supabase  # noqa: E402

SCRATCH = os.environ.get("PAPAWIZ_SCRATCH", "/tmp/claude-0/s/711542353282/scratchpad")


def get_all(sb, table: str, select: str, extra: str = "") -> list:
    rows, off = [], 0
    while True:
        r = sb._request_simple("GET", f"{sb.url}/rest/v1/{table}?select={select}{extra}&limit=1000&offset={off}",
                               f"get {table}", extra={"Prefer": "count=none"})
        if r.status_code >= 300:
            raise SystemExit(f"{table}: HTTP {r.status_code} {r.text[:200]}")
        part = r.json()
        rows += part
        if len(part) < 1000:
            return rows
        off += 1000


def num(s: str) -> float:
    d = "".join(c for c in str(s) if c.isdigit())
    return float(d) if d else 0.0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--syllabus", nargs="*")
    ap.add_argument("--apply", action="store_true", help="write changes (default: dry run)")
    ap.add_argument("--env", default=f"{SCRATCH}/sb/env.sh")
    ap.add_argument("--secrets", default=f"{SCRATCH}/sb/secrets.env")
    a = ap.parse_args()
    sb = Supabase(a.env, a.secrets)
    levels = {r["id"]: r["slug"] for r in get_all(sb, "difficulty_levels", "id,slug")}
    ids = {v: k for k, v in levels.items()}
    papers = {r["id"]: r for r in get_all(sb, "exam_papers", "id,paper_number,tier,syllabus_version_id")}
    vers = {r["id"]: r["syllabus_id"] for r in get_all(sb, "syllabus_versions", "id,syllabus_id")}
    syl = {r["id"]: r for r in get_all(sb, "syllabuses", "id,code,board_id,qualification_id")}
    boards = {r["id"]: r["name"] for r in get_all(sb, "exam_boards", "id,name")}
    quals = {r["id"]: r["name"] for r in get_all(sb, "qualifications", "id,name")}
    qs = get_all(sb, "questions", "id,exam_paper_id,question_number,sort_order,total_marks,"
                 "difficulty_level_id,difficulty_score,difficulty_source")
    by_paper = collections.defaultdict(list)
    for q in qs:
        if q["exam_paper_id"] in papers:
            by_paper[q["exam_paper_id"]].append(q)
    before, after = collections.defaultdict(collections.Counter), collections.defaultdict(collections.Counter)
    changes = []
    for pid, lst in by_paper.items():
        p = papers[pid]
        s = syl[vers[p["syllabus_version_id"]]]
        code = s["code"]
        if a.syllabus and code not in a.syllabus:
            continue
        lst.sort(key=lambda q: (q["sort_order"], num(q["question_number"])))
        qn = quals.get(s["qualification_id"], "")
        level = "IAL" if "international advanced" in qn.lower() else ("A Level" if "advanced" in qn.lower() else qn)
        job = {"board": boards.get(s["board_id"], ""), "level": level, "syllabus": code, "paper_number": p["paper_number"]}
        res = difficulty.rank([q["total_marks"] for q in lst], difficulty.shift_for(p["tier"], build.a2_paper(job)))
        for q, (slug, score) in zip(lst, res):
            old = levels.get(q["difficulty_level_id"], "none")
            keep = q["difficulty_source"] not in (None, "heuristic")
            new = old if keep else slug
            before[code][old] += 1
            after[code][new] += 1
            if not keep and (new != old or abs(float(q["difficulty_score"] or -1) - score) > 0.0005):
                changes.append((q["id"], new, score))
    for code in sorted(before):
        f = lambda c: " ".join(f"{k}={c[k]}" for k in ("easy", "medium", "hard", "none") if c[k])  # noqa: E731
        print(f"{code:6} before: {f(before[code]):34} after: {f(after[code])}")
    print(f"{len(changes)} of {sum(sum(c.values()) for c in before.values())} questions would change")
    if not a.apply:
        print("dry run: nothing written (add --apply)")
        return 0
    groups = collections.defaultdict(list)
    for qid, slug, score in changes:
        groups[(slug, round(score, 2))].append(qid)
    done = 0
    for (slug, score), lst in groups.items():
        for i in range(0, len(lst), 80):
            chunk = lst[i:i + 80]
            url = f"{sb.url}/rest/v1/questions?id=in.({','.join(chunk)})"
            body = {"difficulty_level_id": ids[slug], "difficulty_score": score, "difficulty_source": "heuristic"}
            r = sb._request_simple("PATCH", url, "patch questions", data=json.dumps(body), ctype="application/json",
                                   extra={"Prefer": "return=minimal"})
            if r.status_code >= 300:
                raise SystemExit(f"PATCH failed: HTTP {r.status_code} {r.text[:200]}")
            done += len(chunk)
    print("updated", done)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
