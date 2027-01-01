"""The way into the owner's Drive: talks to door.gs, the small script in their Google account. It can only add files below
the PapaWiz folder. Its address (DRIVE_DOOR_URL) and key (DRIVE_DOOR_KEY) are in the scratchpad's secrets.env."""
from __future__ import annotations

import base64
import os
import time

import requests

SECRETS = os.environ.get("PAPAWIZ_SECRETS", "/tmp/claude-0/s/711542353282/scratchpad/sb/secrets.env")


class DoorError(Exception):
    pass


class Door:
    def __init__(self):
        with open(SECRETS) as f:
            env = dict(line.rstrip("\n").split("=", 1) for line in f if "=" in line)
        self.url, self.key = env.get("DRIVE_DOOR_URL", ""), env.get("DRIVE_DOOR_KEY", "")
        if not self.url.startswith("https://script.google.com/macros/s/"):
            raise SystemExit("no DRIVE_DOOR_URL yet: the owner has to deploy door.gs first")

    def ask(self, op: str, tries: int = 5, **more) -> dict:
        why = ""
        for attempt in range(tries):
            try:
                # Google answers with a redirect to where the result is; requests follows it with a GET, as it should
                r = requests.post(self.url, json={"key": self.key, "op": op, **more}, timeout=330)
                if r.status_code == 200 and r.headers.get("content-type", "").startswith("application/json"):
                    out = r.json()
                    if "error" not in out:
                        return out
                    why = out["error"]
                    if "wrong key" in why or "not ours" in why:
                        break
                else:
                    why = f"HTTP {r.status_code} {r.headers.get('content-type')}"
            except requests.RequestException as e:
                why = type(e).__name__
            time.sleep(4 * (attempt + 1))
        raise DoorError(f"{op}: {why}")

    def info(self) -> dict:
        return self.ask("info")

    def folders(self, paths: list) -> dict:
        ids = {}
        for i in range(0, len(paths), 20):
            ids |= self.ask("folders", paths=paths[i:i + 20])["ids"]
        return ids

    def list(self, folder: str | None = None) -> list:
        return self.ask("list", folder=folder)["files"]

    def put(self, files: list) -> list:
        """[(folder id, name, mime type, bytes)] -> [{name, id, size}]. A repeated try can leave a second copy: compare with list()."""
        out = self.ask("put", tries=1, files=[{"folder": f, "name": n, "type": t, "data": base64.b64encode(d).decode()} for f, n, t, d in files])["files"]
        for (_, name, _, data), got in zip(files, out):
            if got["name"] != name or got["size"] != len(data):
                raise DoorError(f"{name}: {got['size']} bytes arrived instead of {len(data)}")
        return out
