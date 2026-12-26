"""Minimal Supabase client for the importer: password sign-in with refresh, RPC calls,
storage upload/delete. Credentials come from files outside the repository; they are never
printed or logged."""
from __future__ import annotations

import json
import os
import time
import urllib.parse

import requests


def _read_env_file(path: str) -> dict:
    out = {}
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            if line.startswith("export "):
                line = line[len("export "):]
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip().strip('"').strip("'")
    return out


def strip_nul(x):
    """Removes U+0000 from every string (keys and values) of a JSON-like structure: Postgres
    rejects it in text/jsonb (22P05, "unsupported Unicode escape sequence")."""
    if isinstance(x, str):
        return x.replace("\x00", "") if "\x00" in x else x
    if isinstance(x, list):
        return [strip_nul(v) for v in x]
    if isinstance(x, dict):
        return {strip_nul(k): strip_nul(v) for k, v in x.items()}
    return x


class SupabaseError(RuntimeError):
    def __init__(self, status: int, body: str, what: str):
        super().__init__(f"{what}: HTTP {status}: {body[:500]}")
        self.status = status
        self.body = body


class Supabase:
    """Signed-in session as the importer account (content_editor + reviewer)."""

    def __init__(self, env_file: str, secrets_file: str):
        env = _read_env_file(env_file)
        sec = _read_env_file(secrets_file)
        self.url = env["SB_URL"].rstrip("/")
        self.anon = env["SB_ANON"]
        self._email = sec["BOT_EMAIL"]
        self._password = sec["BOT_PASSWORD"]
        self.http = requests.Session()
        self.http.headers.update({"apikey": self.anon, "User-Agent": "papawiz-importer/1"})
        self._token = None
        self._refresh = None
        self._expires = 0.0

    # -- auth ---------------------------------------------------------------------------
    def _auth(self, grant: str, body: dict) -> None:
        for attempt in range(5):
            try:
                r = self.http.post(f"{self.url}/auth/v1/token?grant_type={grant}", json=body, timeout=60)
            except requests.RequestException:
                time.sleep(2 ** attempt)
                continue
            if r.status_code == 200:
                j = r.json()
                self._token = j["access_token"]
                self._refresh = j.get("refresh_token")
                self._expires = time.time() + int(j.get("expires_in", 3600))
                return
            if r.status_code in (429, 500, 502, 503, 504):
                time.sleep(2 ** attempt)
                continue
            raise SupabaseError(r.status_code, "sign-in refused", "auth")
        raise SupabaseError(0, "sign-in failed after retries", "auth")

    def token(self) -> str:
        if self._token is None:
            self._auth("password", {"email": self._email, "password": self._password})
        elif time.time() > self._expires - 300:
            try:
                self._auth("refresh_token", {"refresh_token": self._refresh})
            except SupabaseError:
                self._auth("password", {"email": self._email, "password": self._password})
        return self._token

    # -- requests with retry ------------------------------------------------------------
    def rpc(self, name: str, args: dict | None = None, method: str = "POST"):
        url = f"{self.url}/rest/v1/rpc/{name}"
        if method == "GET":
            r = self._request_simple("GET", url, f"rpc {name}")
        else:
            r = self._request_simple("POST", url, f"rpc {name}", data=json.dumps(strip_nul(args or {})),
                                     ctype="application/json")
        if r.status_code >= 300:
            raise SupabaseError(r.status_code, r.text, f"rpc {name}")
        return r.json() if r.text else None

    def select(self, table: str, params: dict) -> list:
        """Rows of a table (at most 1,000), with PostgREST filters as parameters."""
        r = self._request_simple("GET", f"{self.url}/rest/v1/{table}?{urllib.parse.urlencode(params)}", f"select {table}")
        if r.status_code >= 300:
            raise SupabaseError(r.status_code, r.text, f"select {table}")
        return r.json()

    def upsert(self, table: str, rows: list, on_conflict: str) -> None:
        """Adds rows; one with the same `on_conflict` columns is replaced."""
        r = self._request_simple("POST", f"{self.url}/rest/v1/{table}?{urllib.parse.urlencode({'on_conflict': on_conflict})}", f"upsert {table}",
                                 data=json.dumps(strip_nul(rows)), ctype="application/json",
                                 extra={"Prefer": "resolution=merge-duplicates,return=minimal"})
        if r.status_code >= 300:
            raise SupabaseError(r.status_code, r.text, f"upsert {table}")

    def _request_simple(self, method: str, url: str, what: str, data=None, ctype: str | None = None,
                        extra: dict | None = None, retries: int = 6, timeout: int = 180):
        last = None
        for attempt in range(retries):
            h = {"Authorization": f"Bearer {self.token()}"}
            if ctype:
                h["Content-Type"] = ctype
            if extra:
                h.update(extra)
            try:
                r = self.http.request(method, url, headers=h, data=data, timeout=timeout)
            except requests.RequestException as e:
                last = e
                time.sleep(min(60, 2 ** attempt * 2))
                continue
            if r.status_code == 401 and attempt < retries - 1:
                self._token = None
                continue
            if r.status_code in (429, 500, 502, 503, 504, 520, 522, 524) and attempt < retries - 1:
                last = f"HTTP {r.status_code}"
                time.sleep(min(60, 2 ** attempt * 2))
                continue
            return r
        raise SupabaseError(0, repr(last), what)

    # -- storage --------------------------------------------------------------------------
    def upload(self, bucket: str, path: str, data: bytes, mime: str) -> None:
        url = f"{self.url}/storage/v1/object/{bucket}/{path}"
        r = self._request_simple("POST", url, f"upload {path}", data=data, ctype=mime,
                                 extra={"x-upsert": "true", "cache-control": "max-age=31536000"})
        if r.status_code >= 300:
            raise SupabaseError(r.status_code, r.text, f"upload {path}")

    def delete_objects(self, bucket: str, paths: list[str]) -> int:
        """Deletes the given object paths (files this importer created). Returns the count."""
        n = 0
        for i in range(0, len(paths), 100):
            chunk = paths[i:i + 100]
            r = self._request_simple("DELETE", f"{self.url}/storage/v1/object/{bucket}", f"delete {len(chunk)}",
                                     data=json.dumps({"prefixes": chunk}), ctype="application/json")
            if r.status_code >= 300:
                raise SupabaseError(r.status_code, r.text, "storage delete")
            n += len(r.json() or [])
        return n

    def public_url(self, bucket: str, path: str) -> str:
        return f"{self.url}/storage/v1/object/public/{bucket}/{path}"
