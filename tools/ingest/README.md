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
- **Files:** `manifest.py` (jobs), `fetch.py`, `pdfmodel.py`, `segment.py` (questions, parts, marks),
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
