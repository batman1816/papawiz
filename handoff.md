# Handoff

> Kept current by Claude (`/handoff`). The block at the bottom is refreshed automatically
> before every context compaction.

## Goal
PapaWiz: exam-paper generation platform. Free, unlimited paper builder over a structured,
syllabus-aware past-paper question bank (Engine 1); premium AI similar questions (Engine 2, on
hold: no paid AI allowed); premium branding. Stack: Next.js 16.5 + TS 5 + Tailwind 4 + GSAP +
Supabase (Postgres/Auth/Storage, free) on Vercel Hobby at https://papawiz.vercel.app.
Owner's briefs (2026-12-19/20): make the whole site work at once (Supabase logins with email
confirmation + Google, subscription panels, admin, terms), import the last 5 years of commonly
studied Cambridge + Edexcel papers (Bangladesh), and, latest: **"the website suppose to [have]
the genz vibes like the demo this is too formal"**: Gen Z look everywhere (black grid, big
lowercase Bricolage, 3D Fluent emoji stickers, chapter colours c1-c6, pink main button).
Standing rules (CLAUDE.md): full autonomy for this project; **only rule: no external charges**
(free tiers only, buy nothing, no paid APIs); plan.md frozen; keep away from the helmets repo
(after a compaction run `git checkout -- handoff.md` in /home/user/helmets); no personal data in
external requests; downloads are untrusted (`python3 -I`, own dirs).

## Current state
- `main` @ 8a28c20 (pushed): Gen Z design system and shell, auth (login, signup with
  confirmation, forgot/reset, Google button that is disabled until the provider is on,
  /auth/callback, /auth/confirm, /auth/signout), home page (restored demo landing + live
  SubjectGrid), legal pages, 404, robots, sitemap, vercel.json (bom1), docs updated.
- Supabase `brliiodjtrvjqpzlstxd` (ap-south-1): migrations 001-021 all applied; data so far:
  2 boards, 63 syllabuses, 0 questions (importer still running). Never touch `bkzlyvhtwaxnmmfhowzk`.
- Background helper agents (each in its own worktree, branch off main 3637940):
  - `/home/user/papawiz-gen` `claude/app-generator`: /generate, /papers, /papers/[id], PDF route.
  - `/home/user/papawiz-acct` `claude/app-account-admin`: /pricing, /upgrade, /account, /admin/*,
    /admin/claim, /contact.
  - `/home/user/papawiz-ingest` `claude/ingest`: download + crop + ingest past papers.
  - `/home/user/papawiz-topics` `claude/topics`: syllabus topic trees + classifier.
  Briefs: `/tmp/claude-0/s/711542353282/scratchpad/briefs/*.md`.
- Live site still shows an older deploy; deploy after merging.
- Secrets (never print): `/tmp/claude-0/s/711542353282/scratchpad/sb/secrets.env`
  (bot login, ADMIN_CLAIM_CODE for the owner). Public URL/key: `.../sb/env.sh`.

## Files involved
- `src/app/**` (routes; `(site)` group has header/footer; home `src/app/page.tsx`),
  `src/features/{landing,auth,legal,billing}`, `src/components/{ui,site}`, `src/lib/*`
  (supabase clients, auth helpers, public-data fetchers), `src/proxy.ts`.
- `supabase/migrations/*.sql` (001-021), `supabase/tests/` (`npm run test:db`, 7 pass),
  `supabase/reference/`.
- Docs: `docs/decisions.md` (D-110..D-119 accepted), `docs/roadmap.md`, `docs/database.md` §10.

## Changes made (this session, newest first)
- 8a28c20 docs; da0bbbb migration 021 (entitlement helpers private) + 019 rerunnable;
  55a20bb legal pages/404/robots/sitemap/region; 3637940 Gen Z look restored site-wide;
  5e98a83 app foundation (auth, design system).

## What failed and why
- `apply_migration` for 019 once timed out waiting on an owner confirmation prompt; retried in a
  later turn and it applied (019, 020, 021 all live).
- Killing an `npx next start` PID leaves the `next-server` child on the port: find the child
  (`/proc/*/cmdline` contains next-server) and stop that PID.
- Worktrees: symlinked node_modules breaks Turbopack; use `cp -al` hard links.
- Helper agents hit the 5-hour usage limit once (HTTP 429); resumed with SendMessage.

## Dead ends and why
- "Classy editorial" redesign (serif, navy, light paper): owner said too formal; reverted.
- Mobbin MCP (paid only), 21st AI create (0 credits), paid domains: break the no-charges rule.

## Next step
When each helper finishes: review its branch (build, tsc, tests, screenshots), merge into main.
After the importer: `python3 tools/topics/classify.py --all`. Then deploy with
`mcp__Vercel__create_deployment` (team `team_J6L1K9jJVM0c3cDs5TD5UKvT`, project `papawiz`,
gitSource main sha), Playwright walkthrough of the live site, and the final report listing the
owner's dashboard actions (Auth URLs, SMTP, Google provider, leaked-password protection, admin
claim code, payment numbers/prices, copyright risk, Hobby non-commercial).

<!-- AUTO-SNAPSHOT:START -->
## Auto snapshot (2026-12-20 07:38 UTC, manual run)

- Branch: `main` at `8a28c20`
- Transcript: `n/a`

**Recent commits**
```
8a28c20 Docs: accepted decisions, launch progress, production database layer
da0bbbb Database: keep entitlement helpers away from signed-out callers; make 019 rerunnable
55a20bb Legal pages (terms, privacy, refunds, copyright), 404, robots, sitemap, Mumbai region
3637940 Bring back the Gen Z look across the whole site
5e98a83 App foundation: editorial design system, Supabase sign-in with email confirmation and Google, new home page
1b03160 Database: security hardening from the Supabase advisor
104d63b Database: production layer, reference data and fixes, with tests
8ed5067 Handoff: state after compaction (Supabase project, corpus manifest, classy redesign next)
a430436 Merge Phase 1 database (migrations, RLS, seed, SQL tests) and exam engine
ab10bc8 Merge branch 'claude/exam-engine'
b51337c Docs: database implementation notes and roadmap entry for Phase 1
5d654ef Database tests: local Postgres runner, integrity, trigger, entitlement, RLS and seed checks
a6663db Seed: deterministic generator and seed with 128 original sample questions
131ef5b Database: RLS policies, indexes incl. every FK, conditional content JSON Schema
761949d Database: entitlement and staff functions, integrity, ltree, totals and audit triggers
```

**Uncommitted changes**
```
(clean)
```

**Files changed in the last 5 commits**
```
docs/database.md                                   |  31 +++
 docs/decisions.md                                  |  78 +++++-
 docs/roadmap.md                                    |  37 ++-
 package-lock.json                                  | 208 +++++++++++++++
 package.json                                       |   4 +
 src/app/(site)/(auth)/forgot-password/page.tsx     |  23 ++
 src/app/(site)/(auth)/layout.tsx                   |   7 +
 src/app/(site)/(auth)/login/page.tsx               |  56 ++++
 src/app/(site)/(auth)/reset-password/page.tsx      |  31 +++
 src/app/(site)/(auth)/signup/page.tsx              |  40 +++
 src/app/(site)/copyright/page.tsx                  |  59 +++++
 src/app/(site)/layout.tsx                          |  14 +
 src/app/(site)/privacy/page.tsx                    | 100 +++++++
 src/app/(site)/refunds/page.tsx                    |  51 ++++
 src/app/(site)/terms/page.tsx                      | 100 +++++++
 src/app/auth/callback/route.ts                     |  42 +++
 src/app/auth/confirm/route.ts                      |  26 ++
 src/app/auth/signout/route.ts                      |  11 +
 src/app/globals.css                                | 210 ++++++++++++---
 src/app/icon.svg                                   |   1 +
 src/app/layout.tsx                                 |  26 +-
 src/app/not-found.tsx                              |  21 ++
 src/app/page.tsx                                   |  31 ++-
 src/app/robots.ts                                  |   9 +
 src/app/sitemap.ts                                 |  10 +
 src/components/site/SiteFooter.tsx                 |  70 +++++
 src/components/site/SiteHeader.tsx                 |  94 +++++++
 src/components/site/Wordmark.tsx                   |  14 +
 src/components/ui/button.tsx                       |  40 +++
 src/components/ui/field.tsx                        |  60 +++++
 src/components/ui/misc.tsx                         | 108 ++++++++
 src/components/ui/submit-button.tsx                |  43 +++
 src/features/auth/AuthHeading.tsx                  |  32 +++
 src/features/auth/actions.ts                       | 182 +++++++++++++
 src/features/auth/forms.tsx                        | 288 +++++++++++++++++++++
 src/features/billing/Plans.tsx                     | 108 ++++++++
 src/features/landing/BoardsChapter.tsx             |   8 +-
 src/features/landing/ChapterNav.tsx                |  35 ++-
 src/features/landing/FreeChapter.tsx               |  19 +-
 src/features/landing/Hero.tsx                      |  11 +-
 src/features/landing/SubjectGrid.tsx               |  61 +++++
 src/features/landing/WizardChapter.tsx             |   2 +-
 src/features/landing/YourTurn.tsx                  |  22 +-
 src/features/legal/LegalPage.tsx                   |  66 +++++
 src/lib/auth.ts                                    | 108 ++++++++
 src/lib/cn.ts                                      |   5 +
 src/lib/public-data.ts                             | 104 ++++++++
 src/lib/search-params.ts                           |   6 +
 src/lib/site.ts                                    |  15 ++
 src/lib/supabase/client.ts                         |   7 +
 src/lib/supabase/config.ts                         |   9 +
 src/lib/supabase/proxy.ts                          |  30 +++
 src/lib/supabase/server.ts                         |  32 +++
 src/proxy.ts                                       |  13 +
 .../20261220000019_post_launch_fixes.sql           |   1 +
 .../20261220000021_entitlement_helpers_private.sql |  10 +
 vercel.json                                        |   4 +
 57 files changed, 2699 insertions(+), 134 deletions(-)
```
<!-- AUTO-SNAPSHOT:END -->
