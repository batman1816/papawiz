"""Moves the question pictures from Supabase storage into packs on the owner's Google Drive.

    PY -I tools/drive/pack.py list      # which pictures aren't packed yet (database, importer's login) -> <work>/list.json
    PY -I tools/drive/pack.py download  # from Supabase storage into <work>/pics, every file checked against its sha256
    PY -I tools/drive/pack.py build     # <work>/packs/<code>-<n>.zip, without compression, and <work>/packs.json
    PY -I tools/drive/pack.py upload    # through the door (door.gs) into the pictures folder on Drive
    PY -I tools/drive/pack.py verify    # reads every picture back out of Drive by its byte range and compares the sha256
    PY -I tools/drive/pack.py register  # only packs that passed: rows in packs and packed_pictures, from then on the site reads Drive

Every step can be repeated: it goes on where it stopped. Nothing is ever deleted here (tools/drive/free_space.py does that, later)."""
from __future__ import annotations

import collections
import hashlib
import json
import os
import re
import sys
import time
import zipfile
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path[:0] = [HERE, os.path.join(HERE, "..", "ingest")]

import requests  # noqa: E402

SCRATCH = os.environ.get("PAPAWIZ_SCRATCH", "/tmp/claude-0/s/711542353282/scratchpad")
WORK = os.environ.get("PACK_WORK", f"{SCRATCH}/drivepack/work")
PACK_BYTES = int(os.environ.get("PACK_BYTES", 16_000_000))
ID = re.compile(r"^qa/([0-9a-f-]{36})(?:\.pdf|/ms\.pdf)$")
HTTP = requests.Session()
HTTP.mount("https://", requests.adapters.HTTPAdapter(pool_connections=48, pool_maxsize=48))


def load(name: str, default=None):
    path = f"{WORK}/{name}"
    if not os.path.exists(path):
        return default
    with open(path) as f:
        return json.load(f)


def save(name: str, data) -> None:
    os.makedirs(WORK, exist_ok=True)
    with open(f"{WORK}/{name}.tmp", "w") as f:
        json.dump(data, f)
    os.replace(f"{WORK}/{name}.tmp", f"{WORK}/{name}")


def bank():
    from sbclient import Supabase
    return Supabase(f"{SCRATCH}/sb/env.sh", f"{SCRATCH}/sb/secrets.env")


def rows(sb, path: str) -> list:
    """Every row of a REST query by id, 1,000 at a time (after the last id, so late pages are as fast as the first)."""
    out: list = []
    while True:
        after = f"&id=gt.{out[-1]['id']}" if out else ""
        r = sb._request_simple("GET", f"{sb.url}/rest/v1/{path}&order=id&limit=1000{after}", "read")
        if r.status_code >= 300:
            raise SystemExit(f"HTTP {r.status_code} {r.text[:200]}")
        page = r.json()
        out += page
        if len(page) < 1000:
            return out


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def cmd_list() -> None:
    sb = bank()
    done = {r["id"] for r in rows(sb, "packed_pictures?select=id")}
    codes = {r["id"]: r["syllabuses"]["code"] for r in rows(sb, "syllabus_versions?select=id,syllabuses(code)")}
    out = []
    for a in rows(sb, "question_assets?select=id,storage_path,sha256,questions(syllabus_version_id)"):
        m = ID.match(a["storage_path"])
        if not m:
            raise SystemExit(f"unexpected path {a['storage_path']}")
        if m[1] not in done:
            out.append([m[1], a["storage_path"], a["sha256"], codes[a["questions"]["syllabus_version_id"]]])
    save("list.json", out)
    print(f"{len(done)} packed already, {len(out)} to do")


def cmd_download() -> None:
    base = bank().url + "/storage/v1/object/public/question-assets/"
    os.makedirs(f"{WORK}/pics", exist_ok=True)

    def one(p: list) -> str:
        to = f"{WORK}/pics/{p[0]}"
        if os.path.exists(to):
            return "there"
        for attempt in range(5):
            try:
                r = HTTP.get(base + p[1], timeout=40)
                if r.status_code == 200 and sha(r.content) == p[2]:
                    with open(to + ".part", "wb") as f:
                        f.write(r.content)
                    os.replace(to + ".part", to)
                    return "ok"
                why = f"HTTP {r.status_code}" if r.status_code != 200 else "other content than the database says"
            except requests.RequestException as e:
                why = type(e).__name__
            time.sleep(1.5 * (attempt + 1))
        return f"FAILED {p[1]}: {why}"

    todo = load("list.json")
    bad = []
    with ThreadPoolExecutor(40) as pool:
        for n, r in enumerate(pool.map(one, todo), 1):
            if r.startswith("FAILED"):
                bad.append(r)
                print(r, flush=True)
            if n % 2000 == 0 or n == len(todo):
                print(f"{time.strftime('%H:%M:%S')} {n}/{len(todo)}", flush=True)
    print(f"downloaded, {len(bad)} failed")


def cmd_build() -> None:
    """A zip without compression: after the 30 bytes of an entry's head and its name come the plain bytes of the file."""
    os.makedirs(f"{WORK}/packs", exist_ok=True)
    packs = load("packs.json", [])
    taken = {e[0] for p in packs for e in p["pictures"]}
    groups = collections.defaultdict(list)
    for pid, _, digest, code in load("list.json"):
        if pid not in taken and os.path.exists(f"{WORK}/pics/{pid}"):
            groups[code].append((pid, digest))
    for code, pics in sorted(groups.items()):
        n = max([int(p["name"].split("-")[1].split(".")[0]) for p in packs if p["name"].startswith(code + "-")], default=0)
        while pics:
            n += 1
            name = f"{code}-{n:03d}.zip"
            path, size, here = f"{WORK}/packs/{name}", 0, []
            with zipfile.ZipFile(path, "w", zipfile.ZIP_STORED) as z:
                while pics and (not here or size + os.path.getsize(f"{WORK}/pics/{pics[0][0]}") <= PACK_BYTES):
                    pid, digest = pics.pop(0)
                    with open(f"{WORK}/pics/{pid}", "rb") as f:
                        data = f.read()
                    z.writestr(zipfile.ZipInfo(f"{pid}.pdf", (2027, 1, 1, 0, 0, 0)), data)
                    size += len(data)
                    here.append((pid, digest, len(data)))
                heads = {i.filename: i.header_offset for i in z.infolist()}
            with open(path, "rb") as f:
                whole = f.read()
            entries = []
            for pid, digest, length in here:
                h = heads[f"{pid}.pdf"]
                start = h + 30 + int.from_bytes(whole[h + 26:h + 28], "little") + int.from_bytes(whole[h + 28:h + 30], "little")
                if sha(whole[start:start + length]) != digest:
                    raise SystemExit(f"{name}: {pid} is not where it should be")
                entries.append([pid, start, length, digest])
            packs.append({"name": name, "bytes": len(whole), "sha256": sha(whole), "drive_ids": [], "checked": False, "pictures": entries})
            save("packs.json", packs)
    print(f"{len(packs)} packs, {sum(len(p['pictures']) for p in packs)} pictures, {sum(p['bytes'] for p in packs) / 1e6:.0f} MB")


def cmd_upload() -> None:
    from door import Door, DoorError
    door = Door()
    parent = next(iter(door.folders(["_pictures of the questions (do not change)"]).values()))
    packs = load("packs.json")
    for attempt in range(6):
        there = {(f["name"], f["size"]): f["id"] for f in door.list(parent)}       # an answer can get lost: look before sending again
        for p in packs:
            if not p["drive_ids"] and (p["name"], p["bytes"]) in there:
                p["drive_ids"] = [there[(p["name"], p["bytes"])]]
        save("packs.json", packs)
        todo = [p for p in packs if not p["drive_ids"]]
        if not todo:
            break

        def send(p: dict) -> None:
            with open(f"{WORK}/packs/{p['name']}", "rb") as src:
                data = src.read()
            try:
                p["drive_ids"] = [door.put([(parent, p["name"], "application/zip", data)])[0]["id"]]
                print(time.strftime("%H:%M:%S"), p["name"], flush=True)
            except DoorError as e:
                print(time.strftime("%H:%M:%S"), p["name"], "again later:", e, flush=True)
        with ThreadPoolExecutor(6) as pool:
            list(pool.map(send, todo))
        save("packs.json", packs)
    print(sum(bool(p["drive_ids"]) for p in packs), "of", len(packs), "packs are on the Drive")


def cmd_verify() -> None:
    packs = load("packs.json")
    for p in packs:
        if p["checked"] or not p["drive_ids"]:
            continue

        def one(e: list) -> bool:
            _, start, length, digest = e
            for attempt in range(4):
                try:
                    r = HTTP.get(f"https://drive.usercontent.google.com/download?id={p['drive_ids'][0]}&export=download&confirm=t",
                                 headers={"Range": f"bytes={start}-{start + length - 1}", "Accept-Encoding": "identity"}, timeout=30)
                    if r.status_code == 206 and sha(r.content) == digest:
                        return True
                    why[r.status_code] += 1
                except requests.RequestException as ex:
                    why[type(ex).__name__] += 1
                time.sleep(2 * (attempt + 1))
            return False

        why: collections.Counter = collections.Counter()
        t = time.time()
        with ThreadPoolExecutor(16) as pool:
            good = sum(pool.map(one, p["pictures"]))
        p["checked"] = good == len(p["pictures"])
        save("packs.json", packs)
        print(f"{time.strftime('%H:%M:%S')} {p['name']}: {good} of {len(p['pictures'])} right, {time.time() - t:.0f}s {dict(why) or ''}", flush=True)
        if why:
            time.sleep(10)


def cmd_register() -> None:
    sb = bank()
    known = {r["name"]: r["id"] for r in rows(sb, "packs?select=id,name")}
    n = 0
    for p in load("packs.json"):
        if not p["checked"]:
            continue
        if p["name"] not in known:
            r = sb._request_simple("POST", f"{sb.url}/rest/v1/packs", "add pack", ctype="application/json", extra={"Prefer": "return=representation"},
                                   data=json.dumps({k: p[k] for k in ("name", "drive_ids", "bytes", "sha256")}))
            if r.status_code >= 300:
                raise SystemExit(f"HTTP {r.status_code} {r.text[:200]}")
            known[p["name"]] = r.json()[0]["id"]
        sb.upsert("packed_pictures", [{"id": e[0], "pack": known[p["name"]], "start": e[1], "size": e[2]} for e in p["pictures"]], "id")
        n += len(p["pictures"])
    print(f"{n} pictures are read from Drive now")


if __name__ == "__main__":
    globals()["cmd_" + sys.argv[1]]()
