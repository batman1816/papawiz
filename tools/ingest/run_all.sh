#!/bin/bash
# Resumes the whole past-paper import, then tags topics and recalculates difficulty.
#   1. ingest.py run --recent-first --retry-failed --retry-skipped   (OCR fallback is built in; papers
#      done earlier are never repeated, state is in $S/state.jsonl)
#   1b. tools/ingest/ms_crops.py run   (real mark-scheme crops of the new papers; skipped without PyMuPDF / migration 038)
#   2. tools/topics/classify.py --all
#   3. tools/ingest/rediff.py --apply
# Safe to start twice: a lock file holding our PID is checked against the live process, a stale lock
# (container restart, crash) is taken over. Budget stops (400 MB database, 850 MB files) stay inside ingest.py.
#
# Start (survives the terminal closing, not a container restart; just run it again after one):
#   cd <worktree> && setsid nohup tools/ingest/run_all.sh > /dev/null 2>&1 < /dev/null &
# Watch:  tail -f $S/run_all.log ; cat $S/status_all.txt
set -u
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
S="${PAPAWIZ_INGEST_DIR:-/tmp/claude-0/s/711542353282/scratchpad/ingest}"
PY="$S/venv/bin/python"
LOCK="$S/run_all.lock"
LOG="$S/run_all.log"
mkdir -p "$S"

say() { echo "$(date -u +%FT%TZ) $*" >> "$LOG"; }

# ---- lock with live-process check
if ! ( set -o noclobber; echo "$$" > "$LOCK" ) 2>/dev/null; then
  old="$(cat "$LOCK" 2>/dev/null)"
  if [ -n "$old" ] && kill -0 "$old" 2>/dev/null && tr '\0' ' ' < "/proc/$old/cmdline" 2>/dev/null | grep -q run_all.sh; then
    say "already running as pid $old; this start (pid $$) exits"
    echo "run_all.sh is already running (pid $old)"
    exit 0
  fi
  say "stale lock from pid ${old:-?}; taking over"
  echo "$$" > "$LOCK"
fi
trap 'rm -f "$LOCK"' EXIT
trap 'say "signal received; stopping"; exit 143' INT TERM

cd "$ROOT" || exit 1
say "start (pid $$, worktree $ROOT)"

# nothing else may be ingesting at the same time (e.g. an older manual run)
if pgrep -f "tools/ingest/ingest.py run" > /dev/null; then
  say "another ingest.py run is active; waiting for it to finish"
  while pgrep -f "tools/ingest/ingest.py run" > /dev/null; do sleep 60; done
fi

say "step 1: ingest"
"$PY" -I tools/ingest/ingest.py run --recent-first --retry-failed --retry-skipped \
  --log-file "$S/run_all_ingest.log" --status-file "$S/status_all.txt" >> "$S/run_all.stdout" 2>&1 < /dev/null
say "ingest exit $? ($(cat "$S/status_all.txt" 2>/dev/null))"

# Real mark-scheme crops for the papers just ingested (needs PyMuPDF: PAPAWIZ_MSCROPS_PY points at an interpreter that has it).
# Does nothing until migration 038 is applied (the script exits with code 3 then) or when the interpreter is missing.
MSPY="${PAPAWIZ_MSCROPS_PY:-$S/ms_crops_venv/bin/python}"
if [ -x "$MSPY" ]; then
  say "step 1b: mark-scheme crops"
  "$MSPY" -I tools/ingest/ms_crops.py run --budget-mb "${PAPAWIZ_MSCROPS_BUDGET_MB:-200}" --reserve-mb "${PAPAWIZ_MSCROPS_RESERVE_MB:-0}" \
    --log-file "$S/ms_crops.log" >> "$S/ms_crops.stdout" 2>&1 < /dev/null
  say "ms_crops exit $?"
fi

say "step 2: topic tagging"
python3 -I tools/topics/classify.py --all >> "$S/classify.log" 2>&1 < /dev/null
say "classify exit $?"

say "step 3: difficulty recalculation"
"$PY" -I tools/ingest/rediff.py --apply >> "$S/rediff.log" 2>&1 < /dev/null
say "rediff exit $?"

say "all done"
