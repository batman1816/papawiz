# PapaWiz: short handoff (start here)

Read this first in any new session. Detailed history: `handoff.md` (auto-snapshot) and `docs/`.
Rules: `CLAUDE.md` (plan.md frozen; **no paid services, ever**; never touch the helmets repo or
Supabase project `bkzlyvhtwaxnmmfhowzk`; no personal data in external requests).

## Save usage (owner's rule, 2026-12-20)
- Bulk work = one script each, run in the background with a log. Never read PDFs/images into
  context; sample a few outputs.
- Routine subtasks (link checks, simple tests, tagging, file sorting) → Agent with the lightest
  model (haiku, else sonnet). Opus only for architecture, generator logic, auth, billing, hard bugs.
- Keep reports and tool output short. One focused session per area (below).

## Done
- Supabase `papawiz` (ref `brliiodjtrvjqpzlstxd`, Mumbai), migrations 001–021 live, RLS, RPC API
  (`docs/database.md` §10). Local DB tests: `npm run test:db` (7 pass).
- Next.js 16 app on `main`: Gen Z design, sign-in (email confirm + Google), home, legal pages, 404.
- Exam engine (pure TS, `src/services/exam-engine`, `npx vitest run`).
- Vercel project `papawiz` (team `team_J6L1K9jJVM0c3cDs5TD5UKvT`, region bom1); test build OK.
- Real past papers importing (0580 P42 2023, 4PH1 1P 2023 verified).

## Live (2026-12-20)
- https://papawiz.vercel.app = main @ 0ea73a2 (+ free premium admin, migration 023) (all 4 branches merged: generator + PDF, pricing/account/admin/contact, importer, topics).
  Production deploy: Vercel MCP `create_deployment` (target production, gitSource main sha), then
  `assign_alias` papawiz.vercel.app → the new deployment (it does not move by itself yet).
- Checked live: public pages 200, private pages redirect to /login, bot login → /generate, /papers, PDF download (200).
- Queued, no model needed: `scratchpad/ingest/after-batch.sh` (waits for the batch, then OCR re-run of skipped papers + topic tagging) and `after-ocr.sh` (then `rediff.py --apply`). Progress: `scratchpad/ingest/after-batch.log`.
- Import runs on its own (no model): status `/tmp/claude-0/s/711542353282/scratchpad/ingest/status.txt`,
  resume command in `tools/ingest/README.md`. After it finishes: `python3 -I tools/topics/classify.py --all`.
- Known gaps: 2025 + some late-2024 Cambridge PDFs skipped (scrambled fonts); essay/IAL mark-scheme
  matching weak (more needs_review); no easy-rated 0580 questions; iframe PDF preview untested.

## Next
1. Owner decision on board permissions (docs/past-paper-rules.md): both boards forbid web publishing/charging without written permission.
2. Admin review queue for needs_review questions; difficulty spread.
3. Owner actions: Supabase Auth site/redirect URLs, custom SMTP, Google provider, leaked-password
   protection; claim admin at /admin/claim; payment numbers + prices in /admin/settings.
4. Before charging: read `docs/past-paper-rules.md` (board rules on reusing past papers).

## Key decisions (full list: docs/decisions.md D-110..D-119)
Free tiers only · Gen Z look everywhere · sign in to build papers · one Premium plan paid manually
(bKash/Nagad/bank, admin approves) · PDFs from vector question crops with pdf-lib · licence
`owner_authorised` (copyright risk with owner) · AI engine on hold (no paid provider).

## File map
- `src/app/` routes (`(site)` group = header/footer; `(site)/(auth)` = sign-in pages; `auth/*` = callbacks)
- `src/features/` landing, auth, legal, billing · `src/components/{ui,site}` · `src/lib/` supabase clients, auth, public-data
- `src/services/exam-engine/` · `src/proxy.ts` session refresh
- `supabase/migrations/` · `supabase/tests/` · `supabase/reference/`
- `tools/ingest/`, `tools/topics/` (on their branches until merged)
- Secrets (never print): `/tmp/claude-0/s/711542353282/scratchpad/sb/secrets.env` (container-local)

## Session starters (paste into a new session with the papawiz repo)
- **Backend:** "Read HANDOFF.md. Area: Supabase schema, RPCs, RLS, migrations, advisors. Task: …"
- **Corpus pipeline:** "Read HANDOFF.md and tools/ingest/README.md. Area: import/crop/topics scripts. Task: …"
- **App UI:** "Read HANDOFF.md. Area: Next.js pages in the Gen Z design system (src/components/ui). Task: …"

## Update 2026-12-20 evening (worksheets, re-marking, solved copies, builder v2)
- Migration 024 (live): `generated_papers.kind` ('exam'|'worksheet'); `generated_paper_items.marks_override` + `natural_marks` (marks = override or board mark; paper total follows). `save_paper` takes `kind` and per-item `marks_override`; `paper_render_data` returns them. Tests in `supabase/tests/07_production.sql`.
- PDF route `/papers/[id]/pdf?copy=student|teacher|markscheme`. Teacher copy = each question followed by its mark scheme block (text from `mark_schemes.content`); markscheme copy is the standalone hand-out; worksheet kind has no cover (Name/Date/Score header). Override badge `[N marks]` above the crop (the crop image still shows the board's mark).
- Paper editor: exam/worksheet switch, per-question marks +/- with reset, three download buttons. Any code that calls `save_paper` must pass `marks_override` through or it is lost (see `overrideOf` in `src/features/papers/actions.ts`).
- Builder v2 (`src/features/generator`): random / pick questions / yearwise, exam vs worksheet, topic tree down to subtopics with counts, session/year/paper/type/difficulty filters, live estimate. Topic counts only fill once `tools/topics/classify.py --all` has run on new questions (re-run after imports).
- Syllabus picker opens on a qualification that has questions (Edexcel used to open on the empty A Level tab); labels via `qual-label.ts`.
- Admin review: "accept all" (confirm step; only questions with a crop and a cleared licence) and a "rejected" list with restore (`restoreQuestionAction`).
- Not done: real question rewriting for new marks and freshly written worked solutions need an AI provider (on hold: no paid services). Mark scheme "image" crops do not exist yet (only question crops); the importer would need to crop mark scheme regions. The pick list has no question text preview (`search_text` is staff-only under RLS).
- Import: after the main batch died at restart, the OCR/retry pass (`after-batch.sh`) is the live run (log `scratchpad/ingest/ocr.log`); papers in DB ~800 and rising. Restart commands are in the section above.

## Update 2026-12-21 (free AI)
- AI runs on a free OpenRouter key (`AI_API_KEY`, `AI_BASE_URL=https://openrouter.ai/api/v1` in Vercel). Migration 029: one model per job (`ai_provider_configs.purpose`: solution, generate, validate, grade); a job with no model uses the generate one. Admin page `/admin/ai` has a row per job with its own test button. Seeded: solution=nvidia/nemotron-3-ultra-550b-a55b:free, generate=z-ai/glm-5.3:free, validate=google/gemma-4-31b-it:free, grade=nvidia/nemotron-3.5-super-vl:free (untested guesses).
- Only `solution` is wired (worked solutions in the teacher copy). generate/validate/grade are for the next features (D-120, D-121). OpenRouter free models share one daily allowance (20/min, 50/day) so per-job models do not add capacity.
- Migration 028: accounts are private (staff cannot read other people's papers; profiles/AI usage admin-only). Papers list filters by user_id.
- Known risk: a premium user could call the AI RPCs directly and poison the shared solution cache for a question with no solution yet (needs a server-only key or edge function to close).
