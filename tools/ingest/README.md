# Past-paper importer

Takes the papers.xtremepape.rs manifest and for each paper: downloads it (2 parallel downloads at most,
≥0.4 s apart, with backoff), splits it into questions, makes one G4/JPEG crop PDF per question, parses the
mark scheme, uploads the crops to `question-assets/qa/<uuid>.pdf` and calls `rpc/ingest_paper`.
Each PDF is deleted once its paper is done. There are more details in `docs/question-ingestion.md`.

Run it with the scratchpad venv (pdfplumber, pypdfium2, img2pdf, numpy, Pillow) and always use `-I`,
because the downloaded PDFs are untrusted:

    PY=/tmp/claude-0/s/711542353282/scratchpad/ingest/venv/bin/python
    S=/tmp/claude-0/s/711542353282/scratchpad/ingest
    $PY -I tools/ingest/ingest.py plan                                      # job counts
    $PY -I tools/ingest/ingest.py run --dry-run --only 0580/2023/May/Jun/4/2 --out $S/dry
    setsid nohup $PY -I tools/ingest/ingest.py run --recent-first --retry-failed \
        --log-file $S/batch.log --status-file $S/status.txt > $S/batch.stdout 2>&1 < /dev/null &
    cat $S/status.txt; tail $S/batch.log                                      # check progress
    $PY -I tools/ingest/ingest.py status                                    # totals and skip reasons

- **Resume:** run the same command again. `$S/state.jsonl` records every job. Jobs recorded as
  ingested or skipped are not repeated. Add `--retry-failed` to retry failures, or `--redo` to re-ingest
  (the old crops are then deleted).
- **Budget:** the script stops itself once the database passes 400 MB or storage passes 850 MB. It checks
  `admin_overview` after each syllabus and every 40 jobs.
- **Order:** priority list from the brief. `--recent-first` does every syllabus's 2023-2025 papers
  before the 2021-2022 ones.
- **Credentials:** read from `$S/../sb/env.sh` and `$S/../sb/secrets.env`, and never printed.
- **Files:** `manifest.py` (jobs), `drive_source.py` and `list-source.ts` (the owner's Drive), `fetch.py`, `pdfmodel.py`, `segment.py` (questions, parts, marks),
  `crop.py`, `markscheme.py`, `build.py` (payload and heuristics), `sbclient.py`, `ingest.py`.

## Scrambled-font papers (OCR fallback)
`pdfmodel.load` detects pages whose text layer is garbage (halfwidth-katakana/`(cid:)` output, or a text-heavy
page with no ordinary English words) and replaces their words with tesseract OCR (`ocr.py`: 300 dpi, three
page-segmentation passes merged, edge-bar/barcode junk dropped). Crops still come from the PDF itself.
Needs `apt-get install -y tesseract-ocr` (free, local; already installed here). Costs about 40 s per paper.
Such papers mostly land as `needs_review` because OCR misses a few `[n]` marks, so the paper mark-sum check fails.
Re-run for papers skipped as "layout not recognised" (`--retry-skipped` takes optional reason text):

    $PY -I tools/ingest/ingest.py run --recent-first --retry-skipped \
        --log-file $S/ocr.log --status-file $S/status_ocr.txt > $S/ocr.stdout 2>&1 < /dev/null &

## The owner's Google Drive as the first source (`--source`)
Takes a public Drive folder link, or a folder on this computer with the same files. Only papers with a file in it are
done; that file is used first, and the index stays the fallback for what Drive lacks or won't hand out. Names are read by
the site's own code (`list-source.ts` runs `src/features/library/parse-name.ts` with Node 22.18 or newer), so a paper that
shows on the site is a paper the importer understands.

    $PY -I tools/ingest/ingest.py plan --source <link> --out $S/drive                 # what it can and can't use, downloads nothing
    $PY -I tools/ingest/ingest.py run --source <link> --dry-run --out $S/drive        # builds everything, uploads nothing
    $PY -I tools/ingest/ingest.py run --source <link> --recent-first                  # the real run

- **Report:** printed, and complete in `<out>/source-report.json`: names that don't say enough, other specifications (modular,
  double award), mark schemes without a question paper, second copies, two different files for one paper, zips.
- **Already in the bank:** the paper is built and compared (question numbers, marks, text, mark scheme there or not). The same: nothing
  is written. Different: it is reported and left alone, unless `--replace` is given. Replacing deletes the paper's questions and makes
  new ones, so approvals by hand, topics and mark scheme pictures start again (run the topic tagger and `ms_crops.py --missing`
  after it). Papers used in someone's own paper are never replaced.
- **Again and again:** the state file remembers which files were looked at; a second run only does new or changed ones.
- **Cambridge:** one variant per paper, like everywhere else (`--all-variants` takes them all; mind the storage limit).

## Examiner reports (`reports.py`)
Splits examiner reports into one short note per question (at most 1,200 characters: what went wrong and what helps first). An Edexcel
report is about one paper; a Cambridge report covers all variants of a syllabus in one file and gives notes for each.

    $PY -I tools/ingest/reports.py extract <pdf, folder or Drive link> --out $S/notes.json    # touches no database
    $PY -I tools/ingest/reports.py upload $S/notes.json                                       # needs migration 052

- What the file name and folders say and what the report says of itself must agree; else the file is left out and named.
- Tried on six real reports (4PH1 1P, 4MA1 1H, 4EC1 02, WMA11, 0625 and 9709 June 2024): 40 papers, 352 notes, all the questions of the
  written papers. Multiple choice reports only talk about some questions.
- Lost on purpose: sentences whose formula falls to pieces in the PDF, and comments printed next to pictures of students' work.
- The notes go to the marking AI only (`marking_notes()` → `buildMarkPrompt`). The mark scheme alone decides the marks.

## Source Booklets (owner's folder)
Edexcel IAL Accounting, Business and Economics and IGCSE English papers wait for a booklet. Put the PDFs in a
local folder (sub-folders fine), named like `WBS11 January 2024.pdf` or `4EA1 01R May 2024.pdf`, then:

    $PY -I tools/ingest/ingest.py run --booklets <folder> --dry-run --out $S/dry_bk    # matched / unused / still lacking
    $PY -I tools/ingest/ingest.py run --booklets <folder> --recent-first

Only papers with a matched booklet are processed. The booklet is the paper's insert: Business and Accounting
questions all get it, elsewhere the questions that point at it (all of them if none does).

## Layouts read on a second pass
Only when the first pass finds no questions, `segment.py` tries again: Cambridge English "Question N"
headings, font subset tags no longer mistaken for barcode fonts, a power near the top no longer taken for a
page number. Their old skips are final, so name them: `run --redo --only <job keys>` (only ever with keys of
papers that are not ingested yet).

## First lines that rise above the question number, and the repair of old crops
A fraction, matrix, root or power in a question's first line reaches above the line with the question number.
`crop.rise_above` follows that ink upwards from the line (gaps up to 3 pt, at most 60 pt) and gives the top edge that
holds all of it; the question before ends there. When it cannot tell whose ink it is, the question goes to
`needs_review` ("top edge unsure"). Papers imported before 25 Dec 2026 were cut without this. `fix_top_cuts.py` finds
and repairs them (`-h` explains it; everything it writes is in `$S/ingest/topcuts`):

    $PY -I tools/ingest/fix_top_cuts.py --sample 100 --out $S/topcuts_try      # dry run on 100 papers
    $PY -I tools/ingest/fix_top_cuts.py                                        # dry run on everything: report.json, pictures/
    $PY -I tools/ingest/fix_top_cuts.py --apply                                # uses that scan, then uploads and changes rows
    $PY -I tools/ingest/fix_top_cuts.py --undo                                 # puts the old values back

It changes only the top edge. Often the piece that was cut off also stands at the end of the question before
(`also_in` in the report); those crops are not changed.

## Difficulty (v2) and recompute
`difficulty.py` ranks questions inside each paper (0.6 position + 0.4 marks rank, percentiles ~30/40/30,
cut-offs moved by tier/A2), so each paper with 3+ questions has easy, medium and hard.
`rediff.py` applies it to questions already in the bank (REST + staff login; skips non-heuristic sources):

    $PY -I tools/ingest/rediff.py [--syllabus 0580]          # dry run: before/after counts per syllabus
    $PY -I tools/ingest/rediff.py --apply                    # writes (PATCH in chunks of 80)
Tests: `$PY -I -m unittest discover -s tools/ingest/tests`.

## Run everything (survives restarts)

`run_all.sh` resumes the import, then tags topics, then recalculates difficulty. It is safe to start twice.
After a container restart:

```bash
cd /home/user/papawiz-corpus && setsid nohup tools/ingest/run_all.sh > /dev/null 2>&1 < /dev/null &
```

Progress: `status_all.txt` and `run_all_ingest.log` in the ingest scratch folder.

## Real mark-scheme crops (`ms_crops.py`)

For every non-multiple-choice question already in the bank, `ms_crops.py` cuts the question's rows out of the REAL
mark scheme PDF and attaches them as a `question_assets` row of kind `mark_scheme_crop` (mime `application/pdf`,
`qa/<uuid>/ms.pdf`, one vector PDF per question, one page per segment, no question-number column, header row, margins
or site watermark; the shape of `meta` is the one agreed for the renderer). The papers come from `ingest/state.jsonl`
(read only); our own state is `ingest/ms_crops/state.jsonl`.

How it works: ruled tables are found from the vertical and horizontal rules (PyMuPDF), the label column is the first
column, header rows are recognised by their words, tables that continue over pages (repeated header or none) and rows
with no label are followed, and rows are mapped to questions by the printed number (`2(b)(i)` = question 2, part
`(b)(i)`; `(ii)` alone after `(d)(i)` is `(d)(ii)`). A question is accepted only when the scheme's total, its top-level
part labels and the marks of each part agree with `questions.total_marks` / `question_parts`; everything else is skipped
with a reason (`marks differ`, `part labels differ`, `question not found in a ruled mark-scheme table`, `columns differ
between pages`, `label not readable`, ...). Content outside the crop is removed from the page, TrueType hinting and
unused tables are stripped, so a crop is about 8 to 40 KB.

**Second reader (`ms_regions.py`).** Runs only for questions the first one turns down, so nothing it accepts changes. It reads each
ruled table as strips between the rules that start at the left border and follows a question from its printed number to its
printed total ("Total 5", "(5 marks)", "Total for question 3 = 12 marks"). That covers schemes that list other methods (the rows
add up to more), notes under the scheme (left out), a small table per part with its own columns, part letters in a second column,
tables without a header row, and essays (the top of the levels table is the mark). Accepted when the printed total and the part
letters agree with the database and no printed part mark says otherwise; without a printed total every part must have its mark and
agree. Question numbers only go up, so a number inside the scheme's text never starts a question. When the totals of the other
questions don't fit, the file belongs to another paper and nothing is accepted. Where the tables of one question have different
columns the heading is just "Mark scheme" and every table brings the board's own header row along.

Needs PyMuPDF and fontTools (free) in the interpreter, numpy for smaller pictures (without it they stay as they are), plus
pdfplumber/pypdfium2 only for the other importer scripts:

    python3 -m venv $S/ms_crops_venv && $S/ms_crops_venv/bin/pip install pymupdf fonttools requests numpy
    PY=$S/ms_crops_venv/bin/python
    $PY -I tools/ingest/ms_crops.py plan                                   # papers in scope
    $PY -I tools/ingest/ms_crops.py run --dry-run --sample 40 --out $S/ms_dry   # files + meta + coverage, no upload
    $PY -I tools/ingest/ms_crops.py run --dry-run --papers 0580/2023 4PH1/ --out $S/ms_dry
    $PY -I tools/ingest/ms_crops.py status                                 # coverage per subject (reads the state file)
    $PY -I tools/ingest/ms_crops.py run --budget-mb 200 --reserve-mb 300   # real run (needs migration 038)
    # second pass over earlier papers: only questions that still have no crop, at most 60 MB, storage stays under 780 MB
    $PY -I tools/ingest/ms_crops.py run --missing --max-kb 55 --budget-mb 60 --reserve-mb 70 --log-file $S/ms_crops_pass2.log

- **Upload mode refuses to run** until `asset_kind` has the value `mark_scheme_crop` (it probes the database; exit code 3).
  A dry run works without the migration.
- **Approved only:** questions in `needs_review` are never cut (their numbers cannot be trusted).
- **Resume:** run the same command again; papers recorded as done are not repeated. `--missing` goes over done papers
  again (once per `CUT_PASS`) and downloads only papers that still lack a crop. `--max-kb` leaves out very big crops. `--redo` replaces existing crops
  (old rows and files are deleted after the new ones are in). `--papers` takes job keys or key prefixes, `--syllabus` codes.
- **Budget:** `--budget-mb N` stops once N MB of crops have been produced (all runs counted). In upload mode the script also
  stops when storage reaches 850 MB minus `--reserve-mb` (room for the papers still being imported); it reads
  `admin_overview` every 40 papers.
- **Downloads:** mark schemes come through `fetch.py` (host check, 0.4 s gap, at most 2 at once) and are deleted after use
  (dry runs keep them in `ingest/ms_crops/pdf` so they can be repeated offline).
- **New papers:** `run_all.sh` runs the same command after the ingest step (see `PAPAWIZ_MSCROPS_PY` there).
- Tests: `$PY -I -m unittest discover -s tools/ingest/tests -p 'test_ms_*.py'`.
