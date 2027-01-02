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
See the last section of this file.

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
- 33 approved questions have no topic. Data corrections and their undo files: `supabase/data-fixes/`.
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
- **Ready for the owner's Drive** (branch `claude/drive-source`, 26 Dec). It is the first source for showing, making and checking papers.
  - Names: `parse-name.ts` reads the boards' own file names, and names such as `Edexcel IGCSE Physics/2023/June/Paper 1P QP.pdf`. Only codes
    that are in `syllabuses` count (4BN1 is Bangladesh Studies, which we don't have). Modular papers are never mixed in.
  - Big folders: a look that doesn't fit in one run goes on in the next (`rest` in `library.sync`). A file deleted from the Drive
    only disappears here after a look that saw everything in one go (about 70 seconds), so very big collections get one link per board and level.
  - Importer: `ingest.py run --source <link>`, see `tools/ingest/README.md`. Same content in the bank: skipped. Different: only with `--replace`.
  - Examiner reports: `reports.py` makes notes per question for the marking AI. The table is a **draft that needs the owner's OK**:
    `supabase/migrations/20261226000052_examiner_notes.sql` (undo in `supabase/undo/`). Marking works the same without it.
- Paper viewer: brief `docs/viewer-brief.md` (wins), plan `docs/viewer-plan.md`. **All five steps are live and wait for the owner's
  check.** The viewer shows a pair: `doc` (the question paper) and `scheme`; a link to the mark scheme opens the
  same pair with it open. Both panes stay mounted, a hidden pane loads nothing until it is first shown. `split.ts` and `Divider.tsx` are
  the line, `remembered.ts` is what the device keeps. Migration 051 (six tables and their functions, for steps 3 to 5) is live since
  25 Dec with the owner's OK (`docs/viewer-database.md`). Any other database change for the viewer needs a new OK.
- **Viewer step 3 is live since 26 Dec** (grades, done, bookmark, report). 
  - `Bar.tsx` opens the windows (`ToolPanel.tsx`), `Viewer.tsx` holds done/saved with roll-back, `actions.ts` saves. Files without a paper key
    (booklets, unread names) get no grades, done, bookmark or annotate button.
  - **Grade boundaries are real since 26 Dec**: 7,709 tables from both boards' lists, sources and gaps in `docs/grade-boundaries.md`, readers in
    `tools/boundaries/`. Never invent any. Editors can still type one in on `/admin/papers`. `SCALED` in `grades.ts` lists the subjects where raw
    marks may not be added up. Check: `tools/checks/grades.js`. `viewer-tools.js` uses 2019 papers, so it can't touch real rows.
  - Public PDFs are cached for 5 minutes on Vercel's network, a hidden paper is gone at once (checked live). Check: `tools/checks/pdf-cache.sh`.
  - Problem reports: `/admin/reports`, "past papers" part.
  - Browser checks: `tools/checks/viewer.js` (step 2) and `viewer-tools.js` (step 3), `login.js` renews the sign-in. They read settings and
    bot passwords from files next to them that are not in git. Each run leaves one closed test report ("test: cannot read question 3").
- **Viewer step 4 (mock exams) is live since 26 Dec.**
  - `mock.ts` is the clock and the texts, `mock-actions.ts` talks to the database, `MockSetup.tsx` / `MockRun.tsx` / `MockResult.tsx` are before,
    during and after, `Dialog.tsx` is the window. While one runs, `MockRun` replaces the bar, and the mark scheme, `M` and `F` are locked.
  - The server owns the time (`mock_attempts.started_at`). The page asks it again after a refresh, after sleep and when the device's two clocks disagree.
  - A refresh drops full screen (the browser does that), so the 10-second "go back" window shows then too. No full screen (iPhone): runs without it.
  - Editors set time and total marks on `/admin/papers`, in the question paper's edit box (`paper_facts`).
  - Browser check: `tools/checks/viewer-mock.js` (one mock really runs out, about 80 seconds).
- **Viewer step 5 (annotate) is live since 26 Dec.** Everything is in `src/features/viewer/ink/`.
  - `marks.ts` is the maths (points from the top left of the page as shown, in PDF points), `store.ts` is what is on screen, saved and undone,
    `backend.ts` talks to `paper_annotations` straight from the browser, `useInk.ts` holds the mode, tool and keys, `InkPage.tsx` is the layer on
    a page, `Toolbar.tsx` the pill, `export.ts` the PDF with the drawings on it (a locked PDF becomes pictures of its pages).
  - Two tabs, or no internet: nothing is lost, both versions are put together (`merge`). Unsaved drawings wait in `localStorage` under the account's id.
  - Fingers draw until a stylus is used once; from then on fingers scroll. Two fingers always zoom and move.
  - Print still prints the original. To print drawings, download the PDF with them.
  - Limits are in migration 051: 200 kB a page, 60 drawn pages a paper, 4 MB a student, 80 MB for the whole site.
  - Browser check: `tools/checks/viewer-annotate.js` (needs `redbox.py` next to it and two sample PDFs, one locked, one turned and cropped).
- **At the end of every step give the owner the list of what is still dummy** (`docs/dummy-vs-real.md`, update it first).
- The owner said on 25 Dec not to restart by yourself after a session ends. Wait for their message.
- Old landing drafts of 19 Dec that were never used are kept on `claude/site-{chapters,demo,hero,quality}`.
- **Paused again on 31 Dec: the owner is making a plan. Wait for it.** Live = `aed0622`, healthy. Nothing runs, nothing is scheduled, nothing was changed that day.
  - `claude/drive-source` (`1fc50ae`), finished: reviewed on 31 Dec except `reports.py`, `drive_source.py` and the importer changes; no problem found. Still to do:
    run its tests again on top of `main`, merge, deploy the site and the `sync-drive` function (four files) together, check live. Draft migration
    `20261226000052_examiner_notes.sql` is **not applied** and needs the owner's OK; so does `ingest.py --replace`.
  - `claude/sorting` (data in `scratchpad/sorting`): rules are done, last result 2,184 clean, 6,080 need a look, 946 broken. Left: run `sort_unchecked.py` once
    more (it takes in `barcodes.json`), check a random sample of the clean ones by eye, write the flags for `/admin/review`. No question was changed.
  - **3,924 of the "need a look" are held back only by their mark scheme.** `ms_crops.py` skips unchecked questions on purpose (`wanted()`), so 2,166 of them
    were never tried. At the rate of the checked ones about 1,600 would pass. Worst: YMA01 27%, 4ET1 and YPS01 0%, those layouts need new rules.
    Storage: 764.5 MB used of our own 850 MB stop, a mark scheme picture is about 21 KB.
  - Needs the owner: the Drive link, an OK for the notes table, an OK before clean questions go live.

## PAUSED by the owner, 2 Jan 2027, 12:50 UTC. Start again only when the owner says so.
**Live and healthy:** commit `4b9f18a` (= `main`). Nothing of the work below is live yet, and no question was changed.

**Branches (all pushed):** `claude/final` = the lead's work, ahead of main. Helpers, stopped in the middle, all merge into `claude/final`:
`claude/fscheme` (real Pearson mark schemes, 7 commits + WIP; it was looking at a sign drawn as line art that gets cut in half),
`claude/fviewer` (paper viewer tested and fixed, 6 commits, nothing open), `claude/fgaps` (missing questions of the bank, 4 commits + WIP
in `tools/ingest/repair.py`; brings migration 056).

**Picture repair** (`tools/quality/redraw.py`, `lost_ink.py`, `page_edges.py`, `shared_stems.py`; results in `tools/quality/data/`):
4,152 pictures planned, drawn and checked on a sample, NOT applied. It adds lost labels, shared texts ("Questions 9 and 10 refer to"), the
key of chemistry questions 31 to 40, law and economics sources, business case studies, commerce extracts; it cuts data sheets and headings
of the next section. Order to go on:
1. Inserts: 1123 P2 (q1-2 need passage 1, later ones passage 2), 9609 Feb 2022 P3 q1,3,4,5 and 0450 Feb 2021 P2 q1-3 (insert is
   `0450_m21_in_22.pdf`) lack their insert pages; draw them as further blocks from the insert (meta `"doc": "in"`), drop the blank-page scraps.
2. 0455 Nov 2024 P22 q1 has a table removed by the board; 2281 Nov 2024 P22 q1 is the same question with the table: use its pages.
3. Back to "unchecked" (save the list in app_settings `restore.*` first), because the board removed the content: 9708 w22 42 q1, 9708 m23 22 q1,
   9708 w23 42 q1, 7094 s23 02 q2, 8291 s24 22 q3, 0455 and 2281 s21 22 q1, 1123 s22 22 q8, 1123 w22 22 q8-9, 1123 s23 22 q3-9.
4. WFM01 Jan 2025 q8 (18 marks) also held q9: after the cut set its own total.
5. `redraw.py draw`, look at sheets, `apply <work> approved` for what needs it now (ink, shared texts, sources, wrong endings: about 300
   pictures; barcodes and footers are already taken off when a PDF is made), the rest goes into the Drive packs.
6. When several questions of one paper share a source or insert, print it once (`src/features/pdf/render.ts`).
Then: dump and sort the unchecked questions again, look at a fresh sample, accept the clean ones (none accepted so far).

**Papers for the Drive:** 10,000 of 10,380 files of 2021-2026 downloaded to the scratchpad (3.2 GB); reports and 2000-2020 not yet.
`collect.py fetch` goes on where it stopped; after a lost container it starts again from `list.json`. Nothing was uploaded.
**Waiting for the owner:** a new free Google account for PapaWiz, the script from `papawiz-upload-door.txt` pasted there, and its link.
British Student Room can't be used automatically (bot check, and its terms forbid bulk downloads); Automate Papers was used as a list only.
Still to do at the end: trash the test folder "PapaWiz (temporary)" in the owner's Drive, deploy `sync-drive` (4 files), report with the dummy list.

