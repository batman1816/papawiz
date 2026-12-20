"""Minimal Supabase REST client for the topic tools. Reads SB_URL / SB_ANON from the
environment (or from $PAPAWIZ_SB_ENV, default the scratchpad env.sh) and the staff login from
$PAPAWIZ_SB_SECRETS (BOT_EMAIL / BOT_PASSWORD). Never prints credentials or tokens."""
import json
import os
import re
import time

import requests

SCRATCH = "/tmp/claude-0/s/711542353282/scratchpad/sb"


def _read_env_file(path):
    out = {}
    if path and os.path.exists(path):
        for line in open(path, encoding="utf-8"):
            m = re.match(r'\s*(?:export\s+)?([A-Z_][A-Z0-9_]*)=(.*)$', line.strip())
            if m:
                out[m.group(1)] = m.group(2).strip().strip('"').strip("'")
    return out


class Supabase:
    def __init__(self):
        env = _read_env_file(os.environ.get("PAPAWIZ_SB_ENV", os.path.join(SCRATCH, "env.sh")))
        sec = _read_env_file(os.environ.get("PAPAWIZ_SB_SECRETS", os.path.join(SCRATCH, "secrets.env")))
        self.url = os.environ.get("SB_URL") or env.get("SB_URL")
        self.anon = os.environ.get("SB_ANON") or env.get("SB_ANON")
        self._email = os.environ.get("BOT_EMAIL") or sec.get("BOT_EMAIL")
        self._password = os.environ.get("BOT_PASSWORD") or sec.get("BOT_PASSWORD")
        if not self.url or not self.anon:
            raise SystemExit("SB_URL / SB_ANON not configured")
        self.s = requests.Session()
        self._token = None
        self._refresh = None
        self._expires = 0

    # -- auth -------------------------------------------------------------------------------
    def _auth(self, grant, body):
        r = self.s.post(f"{self.url}/auth/v1/token?grant_type={grant}",
                        headers={"apikey": self.anon, "Content-Type": "application/json"},
                        data=json.dumps(body), timeout=60)
        if r.status_code != 200:
            raise SystemExit(f"sign-in failed ({grant}): HTTP {r.status_code}")
        d = r.json()
        self._token, self._refresh = d["access_token"], d.get("refresh_token")
        self._expires = time.time() + int(d.get("expires_in", 3600))

    def token(self):
        if self._token and time.time() < self._expires - 300:
            return self._token
        if self._refresh:
            try:
                self._auth("refresh_token", {"refresh_token": self._refresh})
                return self._token
            except SystemExit:
                pass
        if not self._email or not self._password:
            raise SystemExit("staff login not configured")
        self._auth("password", {"email": self._email, "password": self._password})
        return self._token

    def headers(self, signed=True, extra=None):
        h = {"apikey": self.anon, "Content-Type": "application/json"}
        if signed:
            h["Authorization"] = "Bearer " + self.token()
        if extra:
            h.update(extra)
        return h

    # -- calls ------------------------------------------------------------------------------
    def _request(self, method, path, signed=True, params=None, body=None, extra=None, tries=5):
        last = None
        for attempt in range(tries):
            try:
                r = self.s.request(method, f"{self.url}{path}", headers=self.headers(signed, extra),
                                   params=params, data=None if body is None else json.dumps(body), timeout=180)
            except requests.RequestException as e:
                last = str(e)[:200]
                time.sleep(2 * (attempt + 1))
                continue
            if r.status_code in (429, 500, 502, 503, 504, 520, 522, 524):
                last = f"HTTP {r.status_code}: {r.text[:200]}"
                time.sleep(3 * (attempt + 1))
                continue
            if r.status_code == 401 and attempt == 0:
                self._token = None
                continue
            if r.status_code >= 400:
                raise RuntimeError(f"{method} {path}: HTTP {r.status_code}: {r.text[:500]}")
            return r
        raise RuntimeError(f"{method} {path}: gave up: {last}")

    def rpc(self, name, args=None, signed=True):
        r = self._request("POST", f"/rest/v1/rpc/{name}", signed, body=args or {})
        return r.json() if r.content else None

    def rpc_get(self, name, params=None, signed=False):
        return self._request("GET", f"/rest/v1/rpc/{name}", signed, params=params).json()

    def select(self, table, params, page=1000):
        """GET /rest/v1/<table> with PostgREST params, paging with limit/offset until exhausted."""
        out, offset = [], 0
        while True:
            p = dict(params)
            p["limit"], p["offset"] = page, offset
            rows = self._request("GET", f"/rest/v1/{table}", True, params=p).json()
            out.extend(rows)
            if len(rows) < page:
                return out
            offset += page
