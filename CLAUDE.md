# Project notes for Claude

## Handoff
- `handoff.md` (project root) is the hand-over for the next session. Keep it current: run the
  `/handoff` skill after finishing each task the user asked for, and whenever context is
  compacted (a SessionStart hook reminds you). A PreCompact hook refreshes its auto-snapshot
  block before every compaction; never edit that block by hand.
- Start of a new session: read `HANDOFF.md` (short) first; `handoff.md` has the detailed snapshot.

## PapaWiz rules
- `plan.md` is the permanent project vision. Never modify, overwrite, rename or regenerate it
  once the owner has approved it. Progress goes in `docs/roadmap.md`, decisions in
  `docs/decisions.md`, design detail in the other `docs/` files.
- Work phase by phase (see `docs/roadmap.md`); ask the owner before decisions that change
  scope, business model, database strategy or architecture.
- This project is completely separate from any other repository (e.g. the owner's helmet store).

## Standing permission (owner, 2026-12-19)
- For this project only, Claude works autonomously for long stretches without asking.
- **The only rule: no external charges.** Use only what the owner's subscription and free tiers
  already include (Claude subscription, Vercel Hobby, Supabase Free, free 21st allowance, free
  GitHub). Never buy domains, plans, credits or top-ups; never call paid APIs (e.g. paid AI
  provider / AI Gateway usage) that would bill the owner. If a step needs money, skip it, build
  the free path, and note it in `docs/roadmap.md`.

## Save usage (owner, 2026-12-20)
- Bulk work (crawl, download, upload, extract) = background scripts with logs; never read PDFs into context, only sample outputs.
- Routine subtasks go to Agent with the lightest model (haiku, else sonnet); keep Opus for architecture, generator, auth, billing, hard bugs.
- Keep sessions focused (backend / corpus pipeline / app UI) and start from `HANDOFF.md`.
- Owner, 2026-12-25 (newer than the older rule to start again by itself): don't restart by yourself after a session ends. Save
  everything and wait for the owner's message. No scheduled restarts.

## Say what is dummy (owner, 2026-12-26)
- At the end of every step or task, end the report with a short list of what on the site is still dummy, empty or untested and
  has to become real, and who has to do it (owner or Claude). Keep the full list in `docs/dummy-vs-real.md` and update it first.
