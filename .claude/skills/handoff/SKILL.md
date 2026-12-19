---
name: handoff
description: Write or refresh handoff.md in the project root, a hand-over another session (or you after a context compaction) can pick up cold. Covers the goal, current state, files involved, changes, what failed and why, dead ends and why, and the next step. Use when the user types /handoff, right after a compaction, after finishing a task, or before a long pause.
---

# /handoff

Write `handoff.md` at the project root so someone with no memory of this conversation can
carry on without repeating mistakes.

## Steps

1. Refresh the facts block first:
   `python3 .claude/hooks/handoff_snapshot.py < /dev/null`
   It rewrites only the part between `<!-- AUTO-SNAPSHOT:START -->` and `<!-- AUTO-SNAPSHOT:END -->`
   (commits, uncommitted files, recently changed files). Never edit that block by hand.
2. Read the current `handoff.md`, then rewrite everything **above** the snapshot block with
   the sections below. Keep what is still true, update what changed, drop what is obsolete.
3. If the repository is pushed as part of the current work, include `handoff.md` in the commit.

## Sections (all required, in this order)

- **Goal**: what the user is building and the standing preferences that shape it (quote the
  user's own rules where they matter).
- **Current state**: what is done and verified (say how it was verified), what is live and
  where, and anything half-finished.
- **Files involved**: the paths that matter, one line each on what lives there.
- **Changes made**: recent changes, newest first, with commit hashes where they exist.
- **What failed and why**: each failure with the symptom, the root cause, and the fix (or
  that it is still open).
- **Dead ends and why**: approaches tried and abandoned, and the reason, so nobody retries them.
- **Next step**: the single most useful next action, specific enough to start immediately,
  then any open follow-ups.

## Rules

- Concrete over vague: file paths, commands, numbers, error text, commit hashes.
- Under about 200 lines above the snapshot; link to files instead of pasting code.
- Never write secrets, tokens, API keys or the user's personal details (email, name).
- Write it for a stranger: no "as discussed above".
