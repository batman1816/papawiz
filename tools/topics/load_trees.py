"""Load topic trees into the live database with ingest_syllabus_tree and verify them with
syllabus_tree. Usage: python3 tools/topics/load_trees.py [--force] [board-code ...]  (default: all)
Refuses (server-side) to replace a tree whose nodes already carry question tags unless --force."""
import glob
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from sb import Supabase  # noqa: E402

BOARDS = {"cambridge": "Cambridge", "edexcel": "Edexcel"}


def catalog_versions(sb):
    out = {}
    for b in sb.rpc_get("catalog"):
        for q in b["qualifications"]:
            for s in q["syllabuses"]:
                out[(b["short_name"] or b["name"], s["code"])] = s["version_id"]
    return out


def payload(tree):
    return [{k: n[k] for k in ("key", "parent_key", "level", "code", "title", "sort_order")} for n in tree["nodes"]]


def main(args):
    force = "--force" in args
    names = [a for a in args if not a.startswith("--")]
    files = sorted(glob.glob(os.path.join(HERE, "trees", "*.json")))
    if names:
        files = [f for f in files if os.path.basename(f)[:-5] in names]
    sb = Supabase()
    versions = catalog_versions(sb)
    ok = 0
    for f in files:
        tree = json.load(open(f, encoding="utf-8"))
        vid = versions.get((BOARDS[tree["board"]], tree["syllabus_code"]))
        if not vid:
            print(f"{os.path.basename(f)}: no syllabus version in catalog, skipped")
            continue
        try:
            keys = sb.rpc("ingest_syllabus_tree", {"p_version": vid, "p_nodes": payload(tree), "p_force": force})
        except RuntimeError as e:
            print(f"{os.path.basename(f)}: REFUSED {str(e)[:160]}")
            continue
        stored = sb.rpc_get("syllabus_tree", {"p_version": vid})
        good = len(stored) == len(tree["nodes"]) == len(keys)
        ok += good
        print(f"{os.path.basename(f)}: {len(stored)} nodes stored {'OK' if good else 'MISMATCH'}")
    print(f"loaded {ok}/{len(files)}")


if __name__ == "__main__":
    main(sys.argv[1:])
