"""The live questions in the form sort_unchecked.py works on, so that its rules can look over what students already see.

    PY -I tools/quality/live_rows.py rows <work>                 # importer's login -> <work>/live.json
    PY -I tools/quality/live_rows.py text <work> <pdf folder>..  # words inside each picture -> <work>/text.jsonl, resumable
    python3 -I tools/quality/sort_unchecked.py <work> <work>/live.json

The words of parts and mark schemes are left out: only their labels, marks and lengths matter here."""
from __future__ import annotations

import collections
import json
import os
import sys
from concurrent.futures import ProcessPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "drive"), os.path.join(HERE, "..", "ingest")]

SELECT = ("id,question_number,sort_order,total_marks,source_document_id,exam_paper_id,primary_type_id,status,"
          "question_parts(display_label,marks,sort_order),mark_schemes(marks,status),question_assets(kind,storage_path,meta),"
          "exam_papers(paper_number,variant,total_marks,exam_sessions(year,series)),syllabus_versions!questions_syllabus_version_id_fkey(syllabuses(code,exam_boards(name)))")


def cmd_rows(work: str) -> None:
    from pack import bank, rows
    sb = bank()
    types = {t["id"]: t["slug"] for t in rows(sb, "question_types?select=id,slug")}
    docs = {d["id"]: (d["provenance"] or {}).get("source_url") for d in rows(sb, "source_documents?select=id,provenance&kind=eq.question_paper")}
    nums = collections.defaultdict(list)
    psum = collections.Counter()
    for q in rows(sb, "questions?select=id,exam_paper_id,sort_order,total_marks&status=neq.rejected"):
        nums[q["exam_paper_id"]].append(q["sort_order"])
        psum[q["exam_paper_id"]] += q["total_marks"] or 0
    out = []
    for q in rows(sb, f"questions?select={SELECT}&status=eq.approved"):
        ep, sy = q["exam_papers"] or {}, q["syllabus_versions"]["syllabuses"]
        crop = next((a for a in q["question_assets"] if a["kind"] == "page_crop"), None)
        scheme = next((a for a in q["question_assets"] if a["kind"] == "mark_scheme_crop"), None)
        pid = q["exam_paper_id"]
        out.append({
            "id": q["id"], "n": q["question_number"], "so": q["sort_order"], "m": q["total_marks"] or 0, "board": sy["exam_boards"]["name"], "code": sy["code"],
            "yr": (ep.get("exam_sessions") or {}).get("year"), "ser": (ep.get("exam_sessions") or {}).get("series"), "pn": ep.get("paper_number"), "var": ep.get("variant"),
            "ptot": ep.get("total_marks"), "psum": psum[pid], "nq": len(nums[pid]), "nums": sorted(nums[pid]), "src": q["source_document_id"], "pid": pid,
            "type": types.get(q["primary_type_id"]), "duph": 0, "parts": [[p["display_label"], p["marks"], ""] for p in sorted(q["question_parts"], key=lambda p: p["sort_order"])],
            "ms": [[m["marks"], m["status"], "", 0, None] for m in q["mark_schemes"]] or None, "ans": None, "rv": None, "rep": 0,
            "crop": [crop["storage_path"], [[s["page"], s["bbox"], s.get("doc")] for s in crop["meta"]["segments"]], crop["meta"].get("bytes"), crop["meta"].get("number_x_pt")] if crop else None,
            "msc": scheme["storage_path"] if scheme else None})
    os.makedirs(work, exist_ok=True)
    with open(f"{work}/live.json", "w") as f:
        json.dump([{"questions": out, "documents": [[d, u, None] for d, u in docs.items()]}], f)
    print(len(out), "live questions")


def read(job: tuple) -> dict:
    import pypdfium2 as pdfium

    from crop_text import segment_text
    src, path, rows = job
    rec: dict = {"src": src, "q": {}}
    try:
        doc = pdfium.PdfDocument(path)
        for qid, segs in rows:
            rec["q"][qid] = [segment_text(doc, s[0], s[1]) for s in segs if not s[2]]
        doc.close()
    except Exception as e:  # noqa: BLE001
        rec["error"] = f"{type(e).__name__}: {e}"[:200]
    return rec


def cmd_text(work: str, *folders: str) -> None:
    from dump import load_docs, load_rows
    from lost_ink import find
    docs, by = load_docs([f"{work}/live.json"]), collections.defaultdict(list)
    for r in load_rows([f"{work}/live.json"]):
        if r["crop"]:
            by[r["src"]].append((r["id"], r["crop"][1]))
    done = set()
    if os.path.exists(f"{work}/text.jsonl"):
        with open(f"{work}/text.jsonl") as f:
            done = {json.loads(line)["src"] for line in f}
    jobs = [(s, p, rs) for s, rs in by.items() if s not in done and docs[s][0] and (p := find(docs[s][0], list(folders)))]
    with open(f"{work}/text.jsonl", "a") as f, ProcessPoolExecutor(2) as pool:
        for rec in pool.map(read, jobs, chunksize=8):
            f.write(json.dumps(rec) + "\n")
    print(len(done) + len(jobs), "of", len(by), "papers read")


if __name__ == "__main__":
    globals()["cmd_" + sys.argv[1]](*sys.argv[2:])
