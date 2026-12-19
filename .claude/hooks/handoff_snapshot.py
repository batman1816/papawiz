#!/usr/bin/env python3
"""Refresh the auto-snapshot block of handoff.md with hard facts from git.

Run by the PreCompact hook (before every compaction, auto or manual) and by the /handoff
skill. It only rewrites the block between the AUTO-SNAPSHOT markers; the narrative that
Claude writes above it (goal, state, failures, dead ends, next step) is left untouched.
Reads the hook's JSON from stdin when there is one (for the trigger and transcript path).
"""
import json
import os
import subprocess
import sys
from datetime import datetime, timezone

ROOT = os.environ.get("CLAUDE_PROJECT_DIR") or os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PATH = os.path.join(ROOT, "handoff.md")
START, END = "<!-- AUTO-SNAPSHOT:START -->", "<!-- AUTO-SNAPSHOT:END -->"

TEMPLATE = """# Handoff

> Kept current by Claude (`/handoff`). The block at the bottom is refreshed automatically
> before every context compaction.

## Goal
_(not written yet: run /handoff)_

## Current state

## Files involved

## Changes made

## What failed and why

## Dead ends and why

## Next step

"""


def git(*args: str) -> str:
    try:
        return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True, timeout=20).stdout.strip()
    except Exception as e:  # never let the hook break compaction
        return f"(git {' '.join(args)} failed: {e})"


def main() -> None:
    hook = {}
    if not sys.stdin.isatty():
        try:
            raw = sys.stdin.read()
            hook = json.loads(raw) if raw.strip() else {}
        except Exception:
            hook = {}
    now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    trigger = hook.get("trigger") or hook.get("hook_event_name") or "manual run"
    status = git("status", "--short") or "(clean)"
    snap = f"""{START}
## Auto snapshot ({now}, {trigger})

- Branch: `{git("rev-parse", "--abbrev-ref", "HEAD")}` at `{git("rev-parse", "--short", "HEAD")}`
- Transcript: `{hook.get("transcript_path", "n/a")}`

**Recent commits**
```
{git("log", "--oneline", "-15")}
```

**Uncommitted changes**
```
{status}
```

**Files changed in the last 5 commits**
```
{git("diff", "--stat", "HEAD~5", "HEAD") or "(n/a)"}
```
{END}
"""
    body = open(PATH, encoding="utf-8").read() if os.path.exists(PATH) else TEMPLATE
    if START in body and END in body:
        a, b = body.index(START), body.index(END) + len(END)
        body = body[:a] + snap.rstrip("\n") + body[b:]
    else:
        body = body.rstrip("\n") + "\n\n" + snap
    with open(PATH, "w", encoding="utf-8") as fh:
        fh.write(body if body.endswith("\n") else body + "\n")
    # Shown to the compaction step: ask the summary to carry the handoff essentials.
    print("Before summarising, keep: the goal, current state, files involved, changes made, "
          "what failed and why, dead ends and why, and the exact next step. handoff.md in the "
          "project root holds the last written handoff; its snapshot was just refreshed.")


if __name__ == "__main__":
    main()
