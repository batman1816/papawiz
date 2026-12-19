# Handoff

> Kept current by Claude (`/handoff`). The block at the bottom is refreshed automatically
> before every context compaction.

## Goal
PapaWiz: a global exam-paper generation platform. A free, unlimited paper builder that uses a
structured, syllabus-aware past-paper question bank (Engine 1); premium AI generation of
similar questions (Engine 2); premium document branding. Stack: Next.js + TypeScript +
Supabase (Postgres/Auth) + Google Drive for original PDFs + a Python worker. Owner's rules:
plan.md is frozen once approved; build phase by phase; explain decisions; ask before major ones;
buy nothing without asking ("see what you can find for free").

## Current state
- Phase 0 (planning) docs written, **awaiting owner approval**: `plan.md`, `docs/*.md`.
  Open questions D-002..D-008 are in `docs/decisions.md`. Mermaid diagrams were checked with mermaid-cli.
- Vercel project `papawiz` exists (team "batman's projects"), not yet connected to this repo,
  nothing deployed. `papawiz.vercel.app` was free (DEPLOYMENT_NOT_FOUND) on 2026-12-19.
- Domains: papawiz.com/.app/.io/.co/.ai/.xyz etc. were all available (papawiz.com $11.90/yr).
  The owner said **don't buy anything**; use the free vercel.app address.
- The owner wants a Gen Z-styled marketing website, inspired by https://manychat.com/report#engagement-gap,
  built with the gsap and 21st skills. That page is behind Cloudflare bot protection (headless
  browser and fetch both blocked), so we're waiting for the owner's screenshots.

## Files involved
- `plan.md`: permanent vision (draft until approved).
- `docs/architecture.md`: AP Engine research, stack evaluation, architecture, costs, risks.
- `docs/database.md`: schema, ER diagram, indexes, RLS. `docs/exam-engine.md`: selection algorithm.
- `docs/question-ingestion.md`: Drive sync and PDF pipeline. `docs/ai-generation.md`: premium AI.
- `docs/roadmap.md`: progress tracker. `docs/decisions.md`: decisions and open questions.

## Changes made
- Initial commit: Phase 0 docs, handoff tooling, CLAUDE.md.

## What failed and why
- Planning docs were first committed inside the `helmets` repo by mistake (that session started
  there). The owner objected; they were reverted from that branch and moved here.
- The ManyChat reference page returns a Cloudflare challenge / HTTP 403 to automated clients.
  Don't try to bypass it; ask for screenshots.

## Dead ends and why
- Free custom domains: no reputable free TLDs remain; use papawiz.vercel.app.

## Next step
Get the ManyChat screenshots, then build the Gen Z landing site (Next.js + GSAP), connect the
repo to the Vercel project `papawiz` and deploy. In parallel, get plan.md approved and the
open questions answered before Phase 1 (database).

<!-- AUTO-SNAPSHOT:START -->
## Auto snapshot (2026-12-19 18:27 UTC, manual run)

- Branch: `main` at `2d90c22`
- Transcript: `n/a`

**Recent commits**
```
2d90c22 PapaWiz Phase 0: plan.md draft, architecture, database, ingestion, exam engine, AI, roadmap and decision docs; handoff tooling
```

**Uncommitted changes**
```
(clean)
```

**Files changed in the last 5 commits**
```
(n/a)
```
<!-- AUTO-SNAPSHOT:END -->
