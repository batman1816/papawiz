#!/usr/bin/env bash
# Database test runner: throwaway local PostgreSQL 16 cluster → shim + migrations + seed → tests.
# Usage: bash supabase/tests/run.sh   (or: npm run test:db)
# Env:   PG_BIN       PostgreSQL binaries      (default /usr/lib/postgresql/16/bin)
#        PGTEST_BASE  parent dir for the cluster (default $TMPDIR or /tmp)
#        KEEP_DB=1    leave the cluster running for inspection
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
PG_BIN="${PG_BIN:-/usr/lib/postgresql/16/bin}"
BASE="${PGTEST_BASE:-${TMPDIR:-/tmp}}"
PORT="${PGTEST_PORT:-$(( 54000 + RANDOM % 1000 ))}"

[ -x "$PG_BIN/initdb" ] || { echo "PostgreSQL binaries not found in $PG_BIN" >&2; exit 1; }

DATA_ROOT="$(mktemp -d "$BASE/pgdb-XXXXXX")"
DATA="$DATA_ROOT/data"
SOCK="$DATA_ROOT"
LOG="$DATA_ROOT/server.log"

# initdb/postgres refuse to run as root: run the server as the "postgres" OS user then.
RUN_AS=()
if [ "$(id -u)" = "0" ]; then
  id postgres >/dev/null 2>&1 || { echo "running as root and no 'postgres' OS user exists" >&2; exit 1; }
  chown postgres "$DATA_ROOT"
  chmod 755 "$DATA_ROOT"
  RUN_AS=(runuser -u postgres --)
fi

cleanup() {
  local status=$?
  if [ -z "${KEEP_DB:-}" ]; then
    "${RUN_AS[@]}" "$PG_BIN/pg_ctl" -D "$DATA" -m immediate stop >/dev/null 2>&1 || true
    case "$DATA_ROOT" in
      */pgdb-*) find "$DATA_ROOT" -depth -delete 2>/dev/null || true ;;
    esac
  else
    echo "KEEP_DB set: cluster left running; connect with: $PG_BIN/psql -h $SOCK -p $PORT -U postgres"
  fi
  exit $status
}
trap cleanup EXIT

"${RUN_AS[@]}" "$PG_BIN/initdb" -D "$DATA" -U postgres --auth=trust --encoding=UTF8 --locale=C.UTF-8 >/dev/null
"${RUN_AS[@]}" "$PG_BIN/pg_ctl" -D "$DATA" -l "$LOG" -w \
  -o "-p $PORT -k $SOCK -c listen_addresses='' -c fsync=off" start >/dev/null

PSQL=("$PG_BIN/psql" -h "$SOCK" -p "$PORT" -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 --no-psqlrc)

apply() {
  local file="$1"
  if ! out="$("${PSQL[@]}" -f "$file" 2>&1)"; then
    echo "FAILED: ${file#$ROOT/}" >&2
    echo "$out" >&2
    exit 1
  fi
  if [ -n "${VERBOSE:-}" ] && [ -n "$out" ]; then echo "$out"; fi
}

echo "== shim"
apply "$ROOT/supabase/tests/00_supabase_shim.sql"

echo "== migrations"
for f in "$ROOT"/supabase/migrations/*.sql; do
  apply "$f"
  echo "   ok  $(basename "$f")"
done

echo "== seed"
apply "$ROOT/supabase/seed/seed.sql"
"${PSQL[@]}" -At -c "select '   questions=' || count(*) filter (where status = 'approved') || ' approved, parts=' || (select count(*) from question_parts) from questions"

echo "== tests"
pass=0
fail=0
for f in "$ROOT"/supabase/tests/[0-9][0-9]_*.sql; do
  name="$(basename "$f")"
  [ "$name" = "00_supabase_shim.sql" ] && continue
  if out="$("${PSQL[@]}" -f "$f" 2>&1)"; then
    pass=$((pass + 1))
    echo "   PASS $name"
    if [ -n "${VERBOSE:-}" ] && [ -n "$out" ]; then echo "$out" | sed 's/^/        /'; fi
  else
    fail=$((fail + 1))
    echo "   FAIL $name"
    echo "$out" | sed 's/^/        /'
  fi
done

echo "== $pass passed, $fail failed"
[ "$fail" -eq 0 ]
