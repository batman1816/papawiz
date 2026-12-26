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

## Live (2026-12-22)
- https://papawiz.vercel.app = `main`. Deploy: Vercel MCP `create_deployment` (target production, gitSource main sha); the
  address follows by itself in about a minute. **Every version and how to go back: `docs/RESTORE.md`** (add a row per deploy).
- Built and live: account menu + hub, `/solve`, AI questions (`/ai-questions`, "ai remake" in the editor), photo marking
  (`/check`, premium, photos gone within 7 days), own branding (`/account/branding`), worksheets, real-looking papers and
  mark schemes (`src/features/pdf/{cover,frame,layout,scheme*}.ts`), "report" on every question, `/admin/reports`,
  `/admin/review` with filters, typed confirmation and undo.
- Migrations 001–034, 037–039, 041, 043 are live (033, 035, 036, 040, 042 unused).
- AI: free OpenRouter models only (`:free`), one per job on `/admin/ai`; busy models fall back to other free ones
  (`freeStandIns`). Site cap 45 a day because the key allows 50. Never pick a model without `:free`.
- Test login state for Playwright: `scratchpad/login.js` → `scratchpad/live7/state.json`.

## Running without a model (container-local, restart after a container restart; commands in `tools/ingest/README.md`)
- Import: `tools/ingest/run_all.sh` from `/home/user/papawiz-corpus`. Status `scratchpad/ingest/status_all.txt`. It ends with
  topic tagging and difficulty.
- Mark scheme rows: `tools/ingest/ms_crops.py` from `/home/user/papawiz-mscrops`. Log `scratchpad/ingest/ms_crops.log`.
  Run it once more after the import so new papers get their rows.

## Next
1. Merge `claude/msquality` (more real mark scheme rows, cleaner text fallback; WIP) and `claude/edxcrops` (Edexcel pictures
   still print the original "Total for Question N" line; long empty answer areas in worksheets).
2. Owner: go through `/admin/review` (thousands of doubtful questions wait there on purpose), SMTP sender, leaked-password
   protection, payment details and prices in /admin/settings, permission emails to the boards (`docs/permission-requests.md`)
   before charging anyone.
3. Small gaps: contact form has only a global rate limit; asking for more AI questions than the AI returns still charges in full.

## Key decisions (full list: docs/decisions.md D-110..D-119)
Free tiers only · Gen Z look everywhere · sign in to build papers · one Premium plan paid manually
(bKash/Nagad/bank, admin approves) · PDFs from vector question crops with pdf-lib · licence
`owner_authorised` (copyright risk with owner) · AI on free models only.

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

## State, 25 Dec 2026

The easier site is LIVE (plan: `docs/easy-plan.md`). The site before it: branch `old-site-2026-12-25` (never delete), `docs/RESTORE.md`.

- Past papers (owner, 25 Dec): show the paper as it is, no options such as practise or make a paper. Only subjects with original PDFs
  are listed, so the section is empty until the owner sends the Drive link. On the home page a subject without PDFs opens the paper maker.
- Slow public lists (subjects, topics, paper lists, counts) are answered from `read_cache` (migration 050). pg_cron job
  `refresh-read-cache` rebuilds it every 10 minutes when the question bank changed: new approvals show up after up to 15 minutes.
- Written questions with real mark scheme rows: 6,806 of 9,060. `ms_crops.py run --missing` continues.
- Sliced first lines: done, 818 question pictures cut again (undo list in `tools/ingest/undo/`). Files 765 MB of 1 GB.
- Booklets: `tools/ingest/ingest.py run --booklets <folder> --recent-first` once the owner has shared them (dry run first).
  181 papers need about 220 MB; only about 60 MB is left before the 850 MB stop, so start with `--syllabus YEC11`.
- Photo marking: the free image models are often down (Nvidia's image checker, Google's limits). One stand-in per company.
- 3204 Bengali paper 1 questions carry 60 marks each: check whether that is right. About 190 approved questions have no topic.
- Test accounts: `student-bot-1` and `student-bot-2` `@papawiz.vercel.app` (free students).
- Test scripts to rebuild if the scratchpad is gone: full student journey on laptop and phone, phone overflow scan (compare with
  `screen.width`, not `innerWidth`: a phone browser stretches `innerWidth` to fit overflowing content).
- Waiting on the owner: Google Drive folder link (add it on `/admin/papers`), booklets (`docs/booklets-to-upload.md`), payment
  details, email sender, leaked-password protection, exam board permission.
- **Drive papers appear by themselves** (owner, 25 Dec: "no admin panel stuff"). `supabase/functions/sync-drive` (copies of
  `src/features/library/{drive,parse-name,sync}.ts`, deploy all four together) runs from the pg_cron job `sync-drive` every 10 minutes and
  checks each row of `library_folders` every 10, 30 or 60 minutes by size. Result per folder, with file names it couldn't read:
  `app_settings` key `library.sync`. When the owner sends a link: `insert into library_folders (drive_id, name)`, then check that key.
  A file without a readable subject, year and session stays hidden from students.
- Paper viewer: brief `docs/viewer-brief.md` (wins), plan `docs/viewer-plan.md`. **Steps 1 and 2 are live and wait for the owner's
  check. Stop after every step.** The viewer shows a pair: `doc` (the question paper) and `scheme`; a link to the mark scheme opens the
  same pair with it open. Both panes stay mounted, a hidden pane loads nothing until it is first shown. `split.ts` and `Divider.tsx` are
  the line, `remembered.ts` is what the device keeps. Migration 051 (six tables and their functions, for steps 3 to 5) is live since
  25 Dec with the owner's OK; nothing on the site uses it yet (`docs/viewer-database.md`).
- **PAUSED on 25 Dec at the owner's request. Do not restart by yourself: wait for the owner's message in the morning.** This replaces the
  earlier "carry on after a usage limit". No scheduled task or background job of ours is left; only the website's own database timers run.
- **Viewer step 3 is half built on branch `claude/viewer-step-3`** (owner said "Build step 3 now"). It does not build yet, nothing is live,
  and no database change is needed. To go on: `git switch claude/viewer-step-3`, finish, merge into `main`, deploy, then stop for the owner's check.
  - Written, never run: `grades.ts` (which grade a mark gets, reading pasted grades), `actions.ts` (save done/bookmark, send a report), `Grades.tsx`,
    `ReportForm.tsx`, `ToolPanel.tsx` (the window under a button), new icons, `paper.ts` and `data.ts` (now one call to `paper_view`).
  - Left in the viewer: `Bar.tsx` (the `LATER` list was taken out but is still used; put in report, grades, done, bookmark, and the same items in
    "more" when the bar is narrow; mock and annotate stay greyed for staff), `Viewer.tsx` (which window is open, done/saved with
    roll-back and a message, page numbers of both panes, which pane was touched last, sign-in link back to the same paper and page), `?page=` in
    `page.tsx`. Files without a paper key get no grades, done or bookmark button.
  - Left elsewhere: a check beside done papers and a "saved" row in `PaperBrowser.tsx` (`my_papers` function, a `paperKey` helper in
    `merge.ts`), paper reports on `/admin/reports` (`paper_reports_resolve`), a grade boundaries box in the paper's edit box on `/admin/papers`,
    one line about ticks and reports on the privacy page, unit tests (`paper.test.ts` must follow the new `viewerPaper(view)`), browser check.
  - `tools/checks/viewer.js` on that branch is the browser check of step 2, `login.js` renews its sign-in. Both read their settings from
    files next to them that are not in git; a new container needs new bot passwords.
- Old landing drafts of 19 Dec that were never used are kept on `claude/site-{chapters,demo,hero,quality}`.
