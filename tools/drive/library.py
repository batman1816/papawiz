"""Sorts the collected papers, puts them into the owner's Drive and lists them on the site.

    PY -I tools/drive/library.py sort       # every file in the mirror: what is it, which name, which folder -> <work>/sorted.json
    PY -I tools/drive/library.py upload     # through the door (door.gs), newest first, resumable -> <work>/uploaded.jsonl
    PY -I tools/drive/library.py register   # rows in library_files for everything uploaded, and the folder for the automatic check

A file is only used when its course, session and paper are certain: from its name, or from the code printed on its cover.
What isn't is in <work>/left_out.json with the reason."""
from __future__ import annotations

import collections
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor, as_completed

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "ingest")]

SCRATCH = os.environ.get("PAPAWIZ_SCRATCH", "/tmp/claude-0/s/711542353282/scratchpad")
WORK = os.environ.get("LIBRARY_WORK", f"{SCRATCH}/collect")
MIRROR = f"{WORK}/mirror"
LEVELS = {"Cambridge IGCSE": "Cambridge IGCSE", "Cambridge O Level": "Cambridge O Level", "Cambridge International AS & A Level": "Cambridge A Level",
          "Pearson Edexcel International GCSE": "Edexcel IGCSE", "Pearson Edexcel International AS & A Level": "Edexcel International A Level"}
ORDER = {"question_paper": 0, "mark_scheme": 0, "insert": 0, "grade_thresholds": 1, "examiner_report": 2}
MAX_BYTES = 40 * 1024 * 1024          # the site doesn't open bigger ones (pdf-source.ts)


def load(name: str, default=None):
    path = f"{WORK}/{name}"
    if not os.path.exists(path):
        return default
    with open(path) as f:
        return json.load(f)


def save(name: str, data) -> None:
    with open(f"{WORK}/{name}.tmp", "w") as f:
        json.dump(data, f, ensure_ascii=False)
    os.replace(f"{WORK}/{name}.tmp", f"{WORK}/{name}")


def bank():
    from sbclient import Supabase
    return Supabase(f"{SCRATCH}/sb/env.sh", f"{SCRATCH}/sb/secrets.env")


def catalogue() -> dict:
    """code -> {id, level, subject} of the subjects on the site."""
    out = load("catalogue.json")
    if not out:
        rows = bank().select("syllabuses", {"select": "id,code,subjects(name),qualifications(name)"})
        out = {r["code"]: {"id": r["id"], "subject": r["subjects"]["name"], "level": LEVELS[r["qualifications"]["name"]]} for r in rows}
        save("catalogue.json", out)
    return out


# ---------------------------------------------------------------- what is it

CODE = re.compile(r"(?<![A-Z0-9])(4[A-Z]{2}[01]|W[A-Z]{2}[01]\d|6[A-Z]{2}0\d|66[6-9]\d|YLA1)(?![0-9])")


def cover_codes(path: str) -> list:
    """Course codes printed on the first two pages, the most frequent first."""
    import pypdfium2 as pdfium
    try:
        doc = pdfium.PdfDocument(f"{MIRROR}/{path}")
        text = ""
        for i in range(min(2, len(doc))):
            page = doc[i]
            tp = page.get_textpage()
            text += tp.get_text_bounded() + "\n"
            tp.close()
        doc.close()
    except Exception:  # noqa: BLE001 - a broken file has no code
        return []
    text = re.sub(r"(?<![A-Z0-9])K([A-Z]{2}0)", r"4\1", text.upper())          # KEA0: the same paper for UK schools
    return [c for c, _ in collections.Counter(CODE.findall(text)).most_common()]


def named(rows: list) -> list:
    r = subprocess.run(["node", "--no-warnings", os.path.join(HERE, "names.ts"), f"{WORK}/catalogue.json"], input=json.dumps(rows),
                       capture_output=True, text=True, timeout=300)
    if r.returncode:
        raise SystemExit(r.stderr[-800:])
    return json.loads(r.stdout)


def cmd_sort() -> None:
    from collect import kind_of
    catalogue()
    with open(f"{WORK}/list.json") as f:
        every = [r["path"] for r in json.load(f)]
    here = [p for p in every if kind_of(p) and os.path.exists(f"{MIRROR}/{p}")]
    first = named([{"path": p} for p in here])
    unsure = [r["path"] for r in first if "why" in r and r["path"].startswith("Edexcel") and r["why"] in ("no course code", "no paper number")]
    hints = load("covers.json", {})
    todo = [p for p in unsure if p not in hints]
    with ProcessPoolExecutor(2) as pool:
        hints |= dict(zip(todo, pool.map(cover_codes, todo, chunksize=20)))
    save("covers.json", hints)
    # one code of the cover that leads to an answer, or codes that all lead to the same one
    tries = [{"path": p, "hint": c} for p in unsure for c in hints[p][:3]]
    found = collections.defaultdict(list)
    for r in named(tries):
        if "why" not in r:
            found[r["path"]].append(r)
    out = {r["path"]: r for r in first}
    for p, rs in found.items():
        if len({r["name"] for r in rs}) == 1:
            out[p] = rs[0]
        else:
            out[p] = {"path": p, "why": "more than one course on the cover: " + ", ".join(hints[p][:3])}

    # one file per paper and kind: not the provisional or withdrawn one, and never the same bytes twice
    good = collections.defaultdict(list)
    left = [r for r in out.values() if "why" in r]
    for r in out.values():
        if "why" not in r:
            good[f"{r['folder']}/{r['name']}"].append(r)
    chosen = []
    for rs in good.values():
        rs.sort(key=lambda r: (bool(re.search(r"provisional|withdrawn|unused|large|modified|old", r["path"], re.I)), len(r["path"]), r["path"]))
        chosen.append(rs[0])
        left += [{"path": r["path"], "why": "another file for " + rs[0]["name"]} for r in rs[1:]]
    for r in list(chosen):
        r["size"] = os.path.getsize(f"{MIRROR}/{r['path']}")
        if r["size"] > MAX_BYTES:
            chosen.remove(r)
            left.append({"path": r["path"], "why": "over 40 MB"})
    chosen.sort(key=lambda r: (ORDER[r["kind"]], -r["year"], r["folder"], r["name"]))
    save("sorted.json", chosen)
    save("left_out.json", left)
    why = collections.Counter(re.sub(r'".*|: .*|another file for .*', lambda m: "another file for the same paper" if m[0].startswith("another") else "", r["why"]).strip() for r in left)
    print(f"{len(here)} files, {len(chosen)} sorted ({sum(r['size'] for r in chosen) / 1e9:.2f} GB), {len(left)} left out: {dict(why.most_common(12))}")
    print(dict(collections.Counter(r["kind"] for r in chosen)))


# ---------------------------------------------------------------- onto the Drive

def uploaded() -> dict:
    out = {}
    path = f"{WORK}/uploaded.jsonl"
    if os.path.exists(path):
        with open(path) as f:
            for line in f:
                r = json.loads(line)
                out[f"{r['folder']}/{r['name']}"] = r
    return out


def cmd_upload() -> None:
    """Small files travel together (about 8 MB a parcel). Before a folder is filled, what is in it already is asked, so a broken-off
    run never leaves second copies."""
    from door import Door
    door = Door()
    limit = float(os.environ.get("LEAVE_GB", "0.3")) * 1e9
    info = door.info()
    room = info["limit"] - info["used"] - limit
    done = uploaded()
    todo = [r for r in load("sorted.json") if f"{r['folder']}/{r['name']}" not in done]
    print(f"{len(done)} there, {len(todo)} to go; {info['used'] / 1e9:.1f} of {info['limit'] / 1e9:.1f} GB used", flush=True)
    folders = door.folders(sorted({r["folder"] for r in todo}))
    log = open(f"{WORK}/uploaded.jsonl", "a", buffering=1)

    def note(r: dict, drive_id: str) -> None:
        log.write(json.dumps({k: r[k] for k in ("path", "folder", "name", "code", "year", "series", "kind", "paper", "variant", "size")} | {"drive_id": drive_id}) + "\n")

    there = {}
    with ThreadPoolExecutor(6) as pool:
        for path, files in zip(folders, pool.map(lambda p: door.list(folders[p]), folders)):
            there[path] = {(f["name"], f["size"]): f["id"] for f in files}
    parcels, now, size = [], [], 0
    for r in todo:
        got = there[r["folder"]].get((r["name"], r["size"]))
        if got:
            note(r, got)
            continue
        if room < r["size"]:
            continue
        room -= r["size"]
        if now and (size + r["size"] > 8_000_000 or len(now) >= 12):
            parcels.append(now)
            now, size = [], 0
        now.append(r)
        size += r["size"]
    if now:
        parcels.append(now)

    def send(parcel: list) -> tuple[int, str]:
        files = []
        for r in parcel:
            with open(f"{MIRROR}/{r['path']}", "rb") as f:
                files.append((folders[r["folder"]], r["name"], "application/pdf", f.read()))
        why = ""
        for attempt in range(4):
            try:
                for r, got in zip(parcel, door.put(files)):
                    note(r, got["id"])
                return len(parcel), ""
            except Exception as e:  # noqa: BLE001 - some of it may have arrived: look before trying again
                why = str(e)[:160]
                time.sleep(10 * (attempt + 1))
                try:
                    have = {(f["name"], f["size"]): f["id"] for p in {r["folder"] for r in parcel} for f in door.list(folders[p])}
                except Exception:  # noqa: BLE001
                    continue
                rest = [(r, f) for r, f in zip(parcel, files) if (r["name"], r["size"]) not in have]
                for r in parcel:
                    if (r["name"], r["size"]) in have:
                        note(r, have[(r["name"], r["size"])])
                parcel, files = [r for r, _ in rest], [f for _, f in rest]
                if not parcel:
                    return 0, ""
        return 0, f"{parcel[0]['name']}: {why}"

    t, n = time.time(), 0
    with ThreadPoolExecutor(int(os.environ.get("DOORS", "10"))) as pool:
        jobs = [pool.submit(send, p) for p in parcels]
        for i, job in enumerate(as_completed(jobs), 1):
            k, why = job.result()
            n += k
            if why:
                print("FAILED", why, flush=True)
            if i % 20 == 0 or i == len(jobs):
                print(f"{time.strftime('%H:%M:%S')} {i}/{len(jobs)} parcels, {n} files, {n / (time.time() - t):.1f} a second", flush=True)


def cmd_register() -> None:
    """The root and every subject folder get an entry of their own: the automatic check reads a few at a time."""
    from door import Door
    door = Door()
    sb, codes, files = bank(), catalogue(), uploaded()
    places = door.folders(sorted({r["folder"] for r in files.values()}))
    count = collections.Counter(r["folder"] for r in files.values())
    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    rows = [{"drive_id": door.info()["folder"], "name": "PapaWiz papers", "last_synced_at": now, "last_found": 0}]
    rows += [{"drive_id": d, "name": p.split("/")[-1], "last_synced_at": now, "last_found": count[p]} for p, d in places.items()]
    sb.upsert("library_folders", rows, "drive_id")
    ids = {r["drive_id"]: r["id"] for r in sb.select("library_folders", {"select": "id,drive_id"})}
    rows = [{"provider": "gdrive", "drive_id": r["drive_id"], "folder_id": ids[places[r["folder"]]], "file_name": r["name"], "kind": r["kind"],
             "syllabus_id": codes[r["code"]]["id"], "year": r["year"], "series": r["series"], "paper_number": r["paper"], "variant": r["variant"]}
            for r in files.values()]
    for i in range(0, len(rows), 500):
        sb.upsert("library_files", rows[i:i + 500], "drive_id")
    print(f"{len(rows)} files of {len(places)} subjects are on the site")


if __name__ == "__main__":
    globals()["cmd_" + sys.argv[1]]()
