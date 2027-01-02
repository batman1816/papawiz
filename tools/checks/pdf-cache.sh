#!/usr/bin/env bash
# What Vercel's CDN does with one past paper on the live site. Run after a deploy:
#   tools/checks/pdf-cache.sh <file id> [site]      (the id is in the paper's address: /past-papers/file/<id>)
# Use a paper students can see. Run it from one place: the CDN keeps a copy per region.
set -euo pipefail
[[ $# -ge 1 ]] || { echo "usage: $0 <file id> [site]" >&2; exit 2; }
site="${2:-https://papawiz.vercel.app}"
url="$site/past-papers/file/$1/pdf"
body=$(mktemp)
trap 'rm -f "$body"' EXIT

show() { # title, then curl arguments
  echo "== $1"; shift
  local head
  : > "$body"
  head=$(curl -sS --max-time 90 -D - -o "$body" "$@")
  printf '%s\n' "$head" | tr -d '\r' | grep -iE '^(HTTP/|x-vercel-cache|age:|cache-control|etag|content-type|content-range|content-disposition|set-cookie|x-frame-options|location)' || true
  echo "bytes received: $(wc -c < "$body")"
}

show "first request (MISS, or HIT if someone opened it in the last 5 minutes)" "$url"
etag=$(curl -sSI --max-time 90 "$url" | tr -d '\r' | awk 'tolower($1)=="etag:"{print $2}')
sleep 3
show "second request (want HIT and an age; a paper over 10 MB stays MISS)" "$url"
show "Range: first 100 bytes (200 = whole file, 206 = the CDN cut it out; both are fine)" -H "Range: bytes=0-99" "$url"
if [[ -n "$etag" ]]; then
  show "browser asking again (want 304 and 0 bytes)" -H "If-None-Match: $etag" "$url"
else
  echo "== no ETag: the store says nothing about versions, so browsers keep the paper for an hour instead"
fi
show "a made-up query (want 308 and the plain address, never the PDF)" "$url?x=$RANDOM"
unknown="$site/past-papers/file/00000000-0000-4000-8000-000000000000/pdf"
show "unknown id (want 404, private, no-store)" "$unknown"
show "unknown id again (want MISS again, never HIT)" "$unknown"
