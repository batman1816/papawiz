# Handoff

> Kept current by Claude (`/handoff`). The block at the bottom is refreshed automatically
> before every context compaction.

## Goal
PapaWiz: exam-paper generation platform. Free, unlimited paper builder over a structured,
syllabus-aware past-paper question bank (Engine 1); premium AI similar-question generation
(Engine 2); premium branding. Stack: Next.js 16 + TypeScript 5 + Tailwind 4 + GSAP + Supabase
(Postgres/Auth/Storage, free tier) on Vercel Hobby.
Owner's latest brief (2026-12-19), verbatim essentials: "full website ... database connect
supabase for logins create subciptions pannels terms and considtion do everything make it
function at once remove ai slop designs makw it classy download the first 5 years for every
paper both edxecel and cambridge ... papers commonly studied in bangladehs use automate papers
and see the subject past paper they have". Standing rules (CLAUDE.md): full autonomy for this
project; **only rule: no external charges** (free tiers + subscription only, buy nothing);
plan.md frozen; keep separate from the helmets repo; agents/swarm allowed.

## Current state
- Live: https://papawiz.vercel.app (old Gen Z landing, deploy `dpl_F1PcWhtVXekFfjwJYRWav9NrNBLg`).
  Owner called it "AI slop": replace with a classy editorial design (warm paper white, ink,
  hairline rules, one navy accent, serif display + Geist UI, no emoji/stickers/gradients).
- `main` @ a430436: Phase 1 database (15 migrations, RLS, seed of 128 sample questions, SQL tests
  `npm run test:db`, all pass) + exam engine (`src/services/exam-engine`, `npx vitest run`: 69 pass).
- Supabase project **papawiz** `brliiodjtrvjqpzlstxd` (ap-south-1, free org). Migrations NOT yet
  applied. Never touch the owner's other project `bkzlyvhtwaxnmmfhowzk`.
- Paper corpus manifest (2021-2025, the 63 subjects in AutomatePapers' public catalog):
  `/tmp/claude-0/s/711542353282/scratchpad/corpus/manifest_all.json` (9,092 files, 3.1 GB:
  Cambridge 6,644, Edexcel 2,448). Source: papers.xtremepape.rs (crawl with backoff; Cloudflare
  rate-limits). Not downloaded yet. Crawler: `.../scratchpad/corpus/crawl.py`.
- Storage budget: Supabase free = 1 GB files, 500 MB DB. Question images as CCITT G4 PDFs
  (~40-55% of original size). Mark schemes as text. Plan in docs once built.

## Files involved
- `plan.md` (frozen), `docs/*.md`, `CLAUDE.md`.
- `supabase/migrations/*.sql` (schema), `supabase/seed/`, `supabase/tests/`.
- `src/services/exam-engine/` (pure TS selection engine + tests).
- `src/features/landing/*` (old landing, to be replaced).

## Changes made
- a430436 merge Phase 1 database + exam engine; 09abc6f Gen Z landing; Phase 0 docs.

## What failed and why
- AutomatePapers is client-rendered; used Playwright to read its public catalog API (subjects only;
  never take their files).
- Edexcel crawl empty at first: Cloudflare error pages when too fast, and nested
  Question-paper/Mark-scheme folders. Fixed with retries, title check, 0.4 s sleep, 2 threads.
- TypeScript 7 broke tooling; pinned typescript@5.

## Dead ends and why
- Mobbin MCP: paid plan only (breaks the no-charges rule).
- 21st AI `create`: 0 credits on the free tier.
- Vercel Blob for corpus: Hobby quota too small. Free custom domains: none reputable.
- Gen Z site direction: rejected by owner.

## Next step
Apply the 15 migrations to `brliiodjtrvjqpzlstxd`, set Vercel env vars, build the classy design
system + app shell, then run parallel agents: corpus ingestion (Cambridge, Edexcel), syllabus
topic trees, auth/dashboard, generator + PDF, admin, pricing/legal/landing. Old worktrees
`../papawiz-{hero,demo,chapters,quality}` are obsolete (stopped Gen Z agents): do not merge.

<!-- AUTO-SNAPSHOT:START -->
## Auto snapshot (2026-12-20 02:30 UTC, manual run)

- Branch: `main` at `a430436`
- Transcript: `n/a`

**Recent commits**
```
a430436 Merge Phase 1 database (migrations, RLS, seed, SQL tests) and exam engine
ab10bc8 Merge branch 'claude/exam-engine'
b51337c Docs: database implementation notes and roadmap entry for Phase 1
5d654ef Database tests: local Postgres runner, integrity, trigger, entitlement, RLS and seed checks
a6663db Seed: deterministic generator and seed with 128 original sample questions
131ef5b Database: RLS policies, indexes incl. every FK, conditional content JSON Schema
761949d Database: entitlement and staff functions, integrity, ltree, totals and audit triggers
7d7ff14 Database: tables for academic structure, sources, question bank, users, AI, papers, ingestion, audit
12f7e58 Database: extensions, guarded Supabase-only extensions, enum types and helpers
b0f237b Docs: exam engine implementation notes and roadmap entry
9696d2f Exam engine: selection, ordering, editing operations and test suite
0f2f429 Exam engine: candidate pool, largest-remainder targets and feasibility report
af1217c Exam engine: types, request schema and seeded xoshiro128** PRNG
5bd03c1 Handoff: site live at papawiz.vercel.app
09abc6f Gen Z landing page: report-style chapters, GSAP scroll scenes, draggable 3D stickers, live paper demo
```

**Uncommitted changes**
```
(clean)
```

**Files changed in the last 5 commits**
```
docs/database.md                                   |   60 +
 docs/exam-engine.md                                |   27 +
 docs/roadmap.md                                    |    7 +
 handoff.md                                         |   63 +-
 next.config.ts                                     |    7 +
 package-lock.json                                  | 2732 ++++++++++++++++++++
 package.json                                       |   37 +
 postcss.config.mjs                                 |    1 +
 public/stickers/books.png                          |  Bin 0 -> 26332 bytes
 public/stickers/brain.png                          |  Bin 0 -> 37483 bytes
 public/stickers/bulb.png                           |  Bin 0 -> 22450 bytes
 public/stickers/cap.png                            |  Bin 0 -> 28922 bytes
 public/stickers/check.png                          |  Bin 0 -> 34052 bytes
 public/stickers/clock.png                          |  Bin 0 -> 42751 bytes
 public/stickers/crystal.png                        |  Bin 0 -> 35475 bytes
 public/stickers/dna.png                            |  Bin 0 -> 34653 bytes
 public/stickers/exploding.png                      |  Bin 0 -> 47230 bytes
 public/stickers/fire.png                           |  Bin 0 -> 26826 bytes
 public/stickers/gem.png                            |  Bin 0 -> 18806 bytes
 public/stickers/ghost.png                          |  Bin 0 -> 33215 bytes
 public/stickers/globe.png                          |  Bin 0 -> 42555 bytes
 public/stickers/hourglass.png                      |  Bin 0 -> 34124 bytes
 public/stickers/hundred.png                        |  Bin 0 -> 35871 bytes
 public/stickers/lock.png                           |  Bin 0 -> 30342 bytes
 public/stickers/melting.png                        |  Bin 0 -> 41542 bytes
 public/stickers/memo.png                           |  Bin 0 -> 30659 bytes
 public/stickers/money.png                          |  Bin 0 -> 35163 bytes
 public/stickers/owl.png                            |  Bin 0 -> 38126 bytes
 public/stickers/party.png                          |  Bin 0 -> 42512 bytes
 public/stickers/pencil.png                         |  Bin 0 -> 21796 bytes
 public/stickers/printer.png                        |  Bin 0 -> 31873 bytes
 public/stickers/robot.png                          |  Bin 0 -> 43362 bytes
 public/stickers/rocket.png                         |  Bin 0 -> 36274 bytes
 public/stickers/ruler.png                          |  Bin 0 -> 26232 bytes
 public/stickers/skull.png                          |  Bin 0 -> 32764 bytes
 public/stickers/sparkles.png                       |  Bin 0 -> 21948 bytes
 public/stickers/starstruck.png                     |  Bin 0 -> 45284 bytes
 public/stickers/target.png                         |  Bin 0 -> 42883 bytes
 public/stickers/testtube.png                       |  Bin 0 -> 24780 bytes
 public/stickers/wand.png                           |  Bin 0 -> 18117 bytes
 public/stickers/wave.png                           |  Bin 0 -> 34079 bytes
 src/app/globals.css                                |   79 +
 src/app/layout.tsx                                 |   43 +
 src/app/page.tsx                                   |   31 +
 src/features/landing/BoardsChapter.tsx             |   75 +
 src/features/landing/BuildDemo.tsx                 |  211 ++
 src/features/landing/ChapterHead.tsx               |   25 +
 src/features/landing/ChapterNav.tsx                |   89 +
 src/features/landing/FreeChapter.tsx               |   89 +
 src/features/landing/Hero.tsx                      |   61 +
 src/features/landing/Sticker.tsx                   |   39 +
 src/features/landing/StickerPlay.tsx               |   32 +
 src/features/landing/TabChaos.tsx                  |  122 +
 src/features/landing/WizardChapter.tsx             |   74 +
 src/features/landing/YourTurn.tsx                  |   90 +
 src/features/landing/chapters.ts                   |   16 +
 src/features/landing/demoBank.ts                   |  117 +
 src/lib/gsap.ts                                    |   19 +
 src/services/exam-engine/README.md                 |   50 +
 src/services/exam-engine/__tests__/edit.test.ts    |  111 +
 .../exam-engine/__tests__/feasibility.test.ts      |  115 +
 .../exam-engine/__tests__/generate.test.ts         |  112 +
 src/services/exam-engine/__tests__/helpers.ts      |  173 ++
 .../exam-engine/__tests__/performance.test.ts      |   42 +
 src/services/exam-engine/__tests__/pool.test.ts    |  140 +
 .../exam-engine/__tests__/properties.test.ts       |  157 ++
 src/services/exam-engine/__tests__/quality.test.ts |   66 +
 src/services/exam-engine/__tests__/rng.test.ts     |   67 +
 src/services/exam-engine/__tests__/schema.test.ts  |   56 +
 src/services/exam-engine/__tests__/targets.test.ts |   49 +
 src/services/exam-engine/context.ts                |  133 +
 src/services/exam-engine/edit.ts                   |  172 ++
 src/services/exam-engine/feasibility.ts            |  334 +++
 src/services/exam-engine/generate.ts               |   86 +
 src/services/exam-engine/index.ts                  |   13 +
 src/services/exam-engine/order.ts                  |   56 +
 src/services/exam-engine/paper.ts                  |  152 ++
 src/services/exam-engine/pool.ts                   |  234 ++
 src/services/exam-engine/rng.ts                    |  128 +
 src/services/exam-engine/schema.ts                 |  110 +
 src/services/exam-engine/select.ts                 |  451 ++++
 src/services/exam-engine/targets.ts                |   66 +
 src/services/exam-engine/topics.ts                 |   77 +
 src/services/exam-engine/types.ts                  |  213 ++
 supabase/migrations/20261219000001_extensions.sql  |    8 +
 .../20261219000002_supabase_only_extensions.sql    |   45 +
 .../20261219000003_types_and_helpers.sql           |   82 +
 .../20261219000004_academic_structure.sql          |  119 +
 .../20261219000005_papers_and_sources.sql          |   58 +
 .../migrations/20261219000006_question_bank.sql    |  199 ++
 .../20261219000007_users_and_entitlements.sql      |   67 +
 supabase/migrations/20261219000008_ai.sql          |   76 +
 .../migrations/20261219000009_generated_papers.sql |   85 +
 supabase/migrations/20261219000010_ingestion.sql   |   77 +
 supabase/migrations/20261219000011_audit.sql       |   35 +
 .../20261219000012_functions_and_triggers.sql      |  622 +++++
 supabase/migrations/20261219000013_rls.sql         |  213 ++
 supabase/migrations/20261219000014_indexes.sql     |   73 +
 .../20261219000015_content_json_schema.sql         |   65 +
 supabase/seed/generate_seed.mjs                    | 1044 ++++++++
 supabase/seed/seed.sql                             | 2005 ++++++++++++++
 supabase/tests/00_supabase_shim.sql                |   50 +
 supabase/tests/01_schema.sql                       |   71 +
 supabase/tests/02_integrity.sql                    |  228 ++
 supabase/tests/03_triggers.sql                     |  201 ++
 supabase/tests/04_entitlements.sql                 |   93 +
 supabase/tests/05_rls.sql                          |  193 ++
 supabase/tests/06_seed.sql                         |   71 +
 supabase/tests/_helpers.sql                        |   99 +
 supabase/tests/run.sh                              |   91 +
 tsconfig.json                                      |   43 +
 vitest.config.ts                                   |    7 +
 112 files changed, 13502 insertions(+), 27 deletions(-)
```
<!-- AUTO-SNAPSHOT:END -->
