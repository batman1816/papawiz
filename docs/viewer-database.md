# Paper viewer: what the database would keep

**Status: live since 25 December 2026, with your OK. Viewer step 3 uses the parts for grades, done, bookmarks and reports, step 4 the mocks, step 5 the drawings.**
File: `supabase/migrations/20261226000051_paper_viewer.sql`. It has only been tested on a throwaway copy.

It adds six new tables. **No existing table, function or paper changes.**

| New table | What it keeps | Why |
|---|---|---|
| `paper_facts` | time and total marks of a paper, typed in by an editor | the mock needs them. Without them we use what the question bank knows, and if that is empty the student is asked |
| `grade_boundaries` | max mark and the lowest mark for each grade, for one paper or for all papers of an entry option together | the grades button. We never estimate: no numbers means "no grade boundaries yet" |
| `paper_progress` | which papers a student ticked as done or bookmarked, and when | the done and bookmark buttons, and the ticks in the list |
| `mock_attempts` | when a mock started, its length, how it ended, the student's own mark | our server keeps the start time, so a refresh or a wrong device clock changes nothing |
| `paper_annotations` | drawings, one row per page | the pens. Two open tabs cannot overwrite each other |
| `paper_reports` | "wrong file", "blurry" and so on, with the page and a short note | so you can fix papers. Staff see the report, not who sent it |

Everything is saved under the paper itself (0625, 2023, May/Jun, paper 4, variant 2), because refreshing a Drive folder can swap the PDFs. A PDF with no paper number opens fine, but nothing can be saved on it until the number is filled in.

**Privacy.** Students see and change only their own things. Visitors can read, not save. Deleting an account deletes all of this with it. Hidden papers and the "show original PDFs" switch work here too.

## Space

The free plan holds 500 MB and about 334 MB is used. So the database itself stops at:

- one page: 200 kB of drawing, more than a page packed with handwriting. One paper: 60 drawn pages
- one student: 4 MB of drawings (about 2 MB on disk), roughly 28 packed pages, 55 normal ones or 250 light ones
- the whole site: 80 MB for drawings. After that, new drawings are refused with a message and erasing still works
- 2,000 ticked or saved papers, 20 mocks a day (the newest 300 are kept) and 20 paper reports a day per student

## How to undo it

Put the older version of the site back first, then run `supabase/undo/20261226000051_paper_viewer.sql`. The database is then exactly as before (tested). It also deletes the ticks, mocks, drawings, reports and boundaries saved by then.

## What the admin pages cannot do yet

1. **Time, marks and grade boundaries:** there is nowhere to type them in.
2. **Mark schemes:** they are linked by matching details only (same subject, year, session, paper and variant). Nothing shows you which papers have none, or have the wrong one.
3. **Paper reports:** there is nowhere to read them.

**Proposal,** all on the past papers admin page, with no further database change:

1. In each paper's "edit" box, add time, total marks, and a box where you paste the grades ("A* 72, A 60, ...").
2. Show the linked mark scheme beside each paper, and add a "no mark scheme" filter. You fix a link by correcting the PDF's details.
3. Add a "reports" tab: open the page, then press "fixed" or "dismiss".

**26 Dec:** 1 and 3 are built. The boards' official grade boundaries are loaded (`grade-boundaries.md`), so typing them in is only for exceptions.
