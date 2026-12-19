# Project notes for Claude

## Handoff
- `handoff.md` (project root) is the hand-over for the next session. Keep it current: run the
  `/handoff` skill after finishing each task the user asked for, and whenever context is
  compacted (a SessionStart hook reminds you). A PreCompact hook refreshes its auto-snapshot
  block before every compaction; never edit that block by hand.
- Start of a new session: read `handoff.md` first.

## PapaWiz rules
- `plan.md` is the permanent project vision. Never modify, overwrite, rename or regenerate it
  once the owner has approved it. Progress goes in `docs/roadmap.md`, decisions in
  `docs/decisions.md`, design detail in the other `docs/` files.
- Work phase by phase (see `docs/roadmap.md`); ask the owner before decisions that change
  scope, business model, database strategy or architecture.
- This project is completely separate from any other repository (e.g. the owner's helmet store).

## Standing permission (owner, 2026-12-19)
- For this project only, the owner has given Claude full permission to act without asking and to
  use credits: 21st AI generations and component code fetches, free tiers, AI usage.
- Still ask before anything that spends real money (buying domains, paid plans, top-ups):
  the owner said "don't buy anything, see what you can find for free".
