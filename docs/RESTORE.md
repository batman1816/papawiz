# Restore points

How to go back, newest first. Every version of the site stays on Vercel, so going back takes a minute and loses no data.

**Website:** Vercel → papawiz → Deployments → pick the deployment below → "Promote to Production" (or ask Claude:
"go back to <name>"). The code of each version is the commit in the table (`git checkout <commit>` to look at it).

| Name | When (UTC) | Commit | Vercel deployment | What it was |
|---|---|---|---|---|
| security | 2027-01-02 11:59 | 4b9f18a | dpl_ANisbng3quyF6HeP3u3ZnjTjdFiW | One address per past paper PDF, AI steps of a check are counted, limits against filling up the database |
| fast-maker | 2027-01-01 16:50 | 68c06de | dpl_GJGZWJEcQJ44EFQyznpQ3B76phYc | Making and editing a paper is fast (the question list is kept ready), all questions of big subjects, pictures under /pic/ |
| drive-source | 2027-01-01 15:54 | a25d770 | dpl_E8Bxru1eujERvbmu4DbZSz2ecAwB | Reads names typed by hand and big Drive folders; ready for notes from examiner reports |
| grade-boundaries | 2026-12-26 14:19 | aed0622 | dpl_Amsd7883MUMa9Uxk3V117tbnN9NJ | Official grade boundaries of both boards, for one paper or all papers together; past paper PDFs load from a cache |
| viewer-step-5 | 2026-12-26 09:15 | 03930dc | dpl_Ev9Mjkj5xjoW97VLipb5qPDaBwfr | Paper viewer step 5: draw and write on papers and mark schemes, download the PDF with it |
| viewer-step-4 | 2026-12-26 04:26 | 6cbe29b | dpl_8GC9D8DFNzN7TFFnsUk7E8g5H1fb | Paper viewer step 4: mock exams with a timer the server owns; editors can set time and total marks |
| viewer-step-3 | 2026-12-26 04:10 | 1b12ffe | dpl_CZnDUqEYNQBRSuFCt5T8zwG3jyhV | Paper viewer step 3: grade boundaries with "your mark", done, bookmark, report a problem; editors read reports and type in boundaries |
| viewer-step-2 | 2026-12-25 19:44 | b8f5cf4 | dpl_9jUW322aMkMyPdKaGhAJv4UWcb1g | Paper viewer step 2: the mark scheme opens beside the paper, with a switch on phones |
| viewer-step-1 | 2026-12-25 19:23 | c075af0 | dpl_JYqYKp25T6LB3pgopbEfaxJaQSNa | Paper viewer step 1 (full-screen paper with one slim bar), the old jokes back (chill, balanced, sweaty), Drive folders checked by themselves |
| papers-as-they-are | 2026-12-25 | 6b0fab9 | dpl_Ds931F7rhKVYFM2aeRTqRLEiSXk7 | Past papers show only original PDFs, no practise or make-a-paper buttons. To get those buttons back, restore marking-backup |
| marking-backup | 2026-12-25 10:54 | de89985 | dpl_5LWfKs3f6rs8fHxjdPKf9SxZWbYk | Easier site plus a third free image model for photo marking |
| easy-site | 2026-12-25 10:28 | 39cc269 | dpl_Bw4PELU9brn5YywuTRaX8rmdjYgA | The easier site: new home page and menu, past papers library with Google Drive, one-page paper maker, simple account, AI help page, cleaner prints (migrations 045, 048, 049, 050) |
| past-papers | 2026-12-22 18:02 | 8cabdcc | dpl_DjPGAYDRFFPpf7XY8H6jVjnMQjfg | Past papers section, fast subject list (migration 044) |
| my-account | 2026-12-22 17:48 | 5fbd7fb | dpl_Ezm13U8KonqUs9cQGuNimFR9TAJA | My papers moved into my account, instant press feedback, topics load on pick |
| ai-retry | 2026-12-22 17:31 | 06b8dbc | dpl_HkAKq25myGHxJpvKB1ojazuxrwvP | Free AI retries with other free models |
| review-fast | 2026-12-22 17:28 | 90bbf81 | dpl_6xjDmhJhHEpU3JnX7Vmcfz9SgJyX | Fast review queue with plain labels, phone layout fix |
| reports | 2026-12-22 17:09 | fc7d1e0 | dpl_EXa9WhQtGnWi4absoqxXB2piy2st | Report button, review filters with undo, stricter photo marking |
| stand-ins | 2026-12-22 14:17 | 87f34ee | dpl_3A6rVYqgSdR1qnZkRtMZohqmPJiU | Free backup AI models |
| real-look | 2026-12-22 14:11 | 679aca2 | dpl_24hGu41HxVQDahz6jFgC1LYrs1qu | Real-looking papers and mark schemes |
| ai-tools | 2026-12-22 14:03 | f89f646 | dpl_DPpXPBnKk1vonrNDAKRJ4gQEkrT7 | Account hub, AI tools and branding, old PDF look |
| before-swarm | 2026-12-21 18:00 | 342eb10 | dpl_5X5D35c3N3dRY49dMVZL5XQUH8v9 | Worked solutions only, before the account hub |

**The site before the December redesign** (what was live until 25 Dec 2026) is also kept as its own GitHub branch,
`old-site-2026-12-25`. Never delete or change that branch. To go back, ask Claude "go back to the old site", or promote
the `past-papers` deployment above.

**Database:** the migrations only added things, so older versions of the site keep working with today's database.
Changes to existing data are listed here with the way back:

| When | Change | Undo |
|---|---|---|
| 2027-01-02 | Migration 053: room per account, contact form, staff rules asked once per query, steps of an AI check. | `supabase/undo/20270101000053_security.sql` |
| 2027-01-01 | Migration 055: `engine_pool_json`, the questions of a syllabus in one answer. | Put a version before fast-maker back first, then `supabase/undo/20270101000055_engine_pool_json.sql` |
| 2027-01-01 | Migration 054: tables for question pictures in packs on Google Drive (`packs`, `packed_pictures`, `picture_place`). | `supabase/undo/20270101000054_packed_pictures.sql`, only while the pictures are still in Supabase storage |
| 2027-01-01 | Migration 052: table `examiner_notes` and `marking_notes()`. | `supabase/undo/20261226000052_examiner_notes.sql` |
| 2027-01-01 | Edge function `sync-drive` version 2 (reads big folders in parts). | Deploy the four files of commit aed0622 (`supabase/functions/sync-drive/index.ts`, `src/features/library/{drive,parse-name,sync}.ts`) |
| 2026-12-26 | 7,709 official grade boundary tables added (`docs/grade-boundaries.md`). The table was empty before. | `delete from public.grade_boundaries;` |
| 2026-12-26 | Bangla (Edexcel IGCSE) has its real code 4BA0. It was 4BN1, which is Bangladesh Studies. | `supabase/data-fixes/2026-12-26_bangla_code_undo.sql` |
| 2026-12-26 | Total marks of 11 papers corrected to the official maximum. | `supabase/data-fixes/2026-12-26_total_marks_undo.sql` |
| 2026-12-26 | Time added to the 15 papers that had none, read from their own front pages. | `supabase/data-fixes/2026-12-26_durations_undo.sql` |
| 2026-12-26 | Bangla paper 1, question 6: 26 marks instead of 78 (9 questions: the student picks one of three tasks). | `supabase/data-fixes/2026-12-26_bengali_undo.sql` |
| 2026-12-26 | A topic added to 194 live questions that had none. | `supabase/data-fixes/2026-12-26_topics_undo.sql` |
| 2026-12-25 19:33 | Six new tables for the paper viewer (migration 051: paper times and marks, grade boundaries, done and bookmarks, mocks, drawings, paper reports). Nothing that existed was changed. | `supabase/undo/20261226000051_paper_viewer.sql`. It deletes what students saved in the viewer. |
| 2026-12-25 | Edge function `sync-drive` and the pg_cron job `sync-drive` (every 10 minutes): new PDFs in the shared Drive folders show up by themselves. No tables added or changed. | `select cron.unschedule('sync-drive');` |
| 2026-12-25 | 8 approved "questions" that were really badly split papers (74 to 80 marks) moved back to the review queue. The list is saved in `app_settings` key `restore.bad_splits_dec25`. | Same query as below with that key. |
| 2026-12-25 | Question pictures with a sliced first line cut again (`tools/ingest/fix_top_cuts.py --apply`). The old pictures stay in storage. | `gunzip -c tools/ingest/undo/topcuts-2026-12-25.jsonl.gz > <folder>/changes.jsonl`, then run the script with `--undo --out <folder>` (818 pictures). |
| 2026-12-22 | Unsure questions (importer confidence under 80%, let in by "accept all", not used in any paper) moved back to the review queue. The list is saved in `app_settings` key `restore.unsure_questions_dec`. | `update public.questions set status = 'approved' where status = 'needs_review' and id in (select (jsonb_array_elements_text(value -> 'ids'))::uuid from public.app_settings where key = 'restore.unsure_questions_dec');` |
| 2026-12-22 | AI model for worked solutions set to Nemotron Ultra (was Super VL, which never answered in time). | Pick another on /admin/ai. |
| 2026-12-22 | AI model for photo marking set to Gemma 4 31B free (was Super VL, which was down). | Pick another on /admin/ai. |
| any | Bulk approve or reject in the review queue | "undo this batch" on /admin/review (last 10). |
