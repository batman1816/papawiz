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
- Phase 0 docs written, **awaiting owner approval**: `plan.md`, `docs/*.md`; open questions
  D-002..D-008 in `docs/decisions.md`.
- **Landing site LIVE at https://papawiz.vercel.app** (production deploy `dpl_F1PcWhtVXekFfjwJYRWav9NrNBLg`
  from `main` @ `09abc6f`, Hobby plan, public: ssoProtection only covers non-custom URLs).
  The Vercel project has no Git link (create_git_project won't re-link an existing project), so push does
  NOT auto-deploy: redeploy with Vercel MCP `create_deployment` (gitSource github batman1816/papawiz, ref main,
  sha, target production, project papawiz, team team_J6L1K9jJVM0c3cDs5TD5UKvT). Owner can link it in the
  dashboard (Project → Settings → Git) to get auto-deploys.
- Style: from Manychat report's public Webby screenshot (page itself is Cloudflare-blocked): black grid,
  giant lowercase chrome type, numbered coloured chapter nav, Fluent Emoji 3D stickers (MIT), GSAP scroll scenes.
- Parallel work in git worktrees: `../papawiz-db` (branch `claude/database`, SQL migrations/seed/tests) and
  `../papawiz-engine` (branch `claude/exam-engine`, selection engine + Vitest) — background agents; review,
  test and merge into main when done.
- Owner rules (CLAUDE.md): full permission for this project, **no external charges** (subscription/free tiers
  only, buy nothing), keep separate from helmets.
- 21st: free tier, 0 AI credits → `21st-ai`/`create` not usable without paying; 2 free code fetches/day.

## Files involved
- `plan.md`, `docs/*.md` (see above). Site: `src/app/{layout,page}.tsx`, `src/app/globals.css`,
  `src/lib/gsap.ts`, `src/features/landing/*` (Hero, TabChaos, BuildDemo + demoBank, FreeChapter,
  WizardChapter, BoardsChapter, YourTurn, ChapterNav, Sticker, StickerPlay), `public/stickers/`.

## Changes made
- Phase 0 docs; Next.js 16 scaffold (TS 5 pinned, Tailwind 4, GSAP 3.15, Zod, Vitest); landing site; deploy.

## What failed and why
- Planning docs first landed in the helmets repo by mistake; reverted there and moved here.
- ManyChat page blocks automated clients (Cloudflare); not bypassed.
- SplitText + `background-clip:text` made hero text invisible; animate whole words in masks instead.
- TypeScript 7 installed by default and broke tooling; pinned typescript@5.

## Dead ends and why
- Free custom domains: none reputable; use papawiz.vercel.app.
- `create_git_project` for an existing unlinked project: not supported.

## Next step
Merge the database and engine agents' branches after review and tests; update `docs/roadmap.md`.
Then wait for plan.md approval + D-002..D-008 answers before wiring real Supabase (free tier).

<!-- AUTO-SNAPSHOT:START -->
## Auto snapshot (2026-12-19 18:46 UTC, manual run)

- Branch: `main` at `09abc6f`
- Transcript: `n/a`

**Recent commits**
```
09abc6f Gen Z landing page: report-style chapters, GSAP scroll scenes, draggable 3D stickers, live paper demo
b309cdf Scaffold Next.js 16 app: TypeScript, Tailwind 4, GSAP, Zod, Vitest
dbdea37 Owner rule: no external charges; work autonomously
3bcbc8c Record the owner's standing permission for this project
283a11b PapaWiz Phase 0: plan.md draft, architecture, database, ingestion, exam engine, AI, roadmap and decision docs; handoff tooling
```

**Uncommitted changes**
```
M handoff.md
```

**Files changed in the last 5 commits**
```
(n/a)
```
<!-- AUTO-SNAPSHOT:END -->
