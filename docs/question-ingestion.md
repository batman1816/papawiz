# Question ingestion

Status: **Phase 0 proposal.** Built in Phase 2.

Goal: turn original PDFs (question papers, mark schemes, examiner reports, inserts) into
verified, structured question records, without ever inventing content or publishing an
uncertain extraction.

---

## 1. Google Drive integration

### 1.1 Account model (owner decision D-005)

| Option | How | Pros | Cons |
|---|---|---|---|
| **A. OAuth as the owner's Google account** (recommended to start) | Admin clicks "Connect Google Drive", grants `drive` scope (or `drive.file` + picked folders); we store the refresh token in Supabase Vault. | Works with a personal Gmail account; files stay in the owner's Drive and quota (15 GB free). | If the owner revokes access or changes password policies, sync stops until reconnected. |
| B. Service account + Shared Drive | Service account is a member of a Workspace Shared Drive. | No personal tokens; clean for a company. | Needs Google Workspace (paid). Service accounts have no storage quota of their own, so they must write into a Shared Drive. |

Scopes: the narrowest that works. `drive.file` only sees files the app created or the user picked,
which breaks automatic sync of files uploaded by hand into Drive, so folder sync needs
`drive.readonly` (read) plus `drive.file` (our own uploads). Google treats `drive.readonly` as a
restricted scope: an app used by the public needs Google's verification, but an app used only by
our own admins in "internal"/testing mode does not. Only admins ever connect Drive.

### 1.2 Folder layout

```
<Root>/
  _inbox/                      manual drop zone, classified later
  <board>/<qualification>/<syllabus code>/<year>/<session>/
      question-papers/
      mark-schemes/
      examiner-reports/
      inserts/
```

`drive_folders` maps watched folders to a purpose and default hints (board, syllabus). Folder
names are hints only; the database record is authoritative.

### 1.3 Detecting new files without wasteful polling

1. **Push notifications:** `changes.watch` opens a channel to our HTTPS webhook
   (`/api/webhooks/drive`). Drive POSTs a tiny notification when something changes. Notifications
   don't count against API quota.
2. On a notification we call `changes.list` from the saved `page_token`, keep only PDFs inside
   watched folders, and register them. The new `newStartPageToken` is saved.
3. **Channel renewal:** channels expire. A `pg_cron` job renews channels a day before
   `expires_at` (exact maximum lifetime to be confirmed against Google's docs during Phase 2).
4. **Reconciliation:** once a day a job calls `changes.list` from the stored token anyway, so a
   missed or failed notification is caught within 24 hours. This is one cheap API call when
   nothing changed.
5. The webhook verifies `X-Goog-Channel-ID` / `X-Goog-Channel-Token` against our stored channel
   and returns `200` immediately; work happens in a queued job.

### 1.4 Manual upload (Method A)

Serverless request bodies are limited (about 4.5 MB on Vercel by default), and papers can be
larger, so files do not pass through our web function:

1. Admin picks a file and fills in known metadata (board, syllabus, year, session, paper,
   variant, kind, **licence status and provenance — required**).
2. The server creates a Drive **resumable upload session** in the right folder and returns the
   session URL; the browser uploads straight to Drive.
3. The server confirms the file, computes/reads its checksum, registers `source_documents`, and
   enqueues ingestion. The same path is used for files found by sync.

## 2. Processing pipeline

Runs in the Python worker, one `ingestion_job` per document, each stage logged in
`ingestion_events`. Every stage is idempotent so a job can be retried safely.

```mermaid
flowchart TD
  A[Document registered] --> B[Validate file: PDF magic bytes, size, page count, not encrypted]
  B --> C[SHA-256: duplicate document?]
  C -->|duplicate| C1[Link to existing record, stop]
  C -->|new| D[Extract text layer with positions + render page images]
  D --> E{Text layer usable?}
  E -->|yes| G[Segment questions]
  E -->|no / garbled| F[OCR page images]
  F --> G
  G --> H[Build part tree: 1, a, i]
  H --> I[Extract marks per part]
  I --> J[Crop diagrams, graphs, tables as assets]
  J --> K[Convert maths to LaTeX where recognisable]
  K --> L[Checks: page sequence, mark totals vs paper total]
  L --> M[Classify topics]
  M --> N[Link mark scheme parts and answers]
  N --> O[Duplicate question check]
  O --> P{All checks pass and confidence high?}
  P -->|no| Q[Review queue, status needs_review]
  P -->|yes| R[status draft, ready for one-click approval]
  Q --> S[Admin corrects / approves]
  R --> S
  S --> T[approved: available to the engine]
```

Note: even a "pass" lands as `draft` awaiting approval in the early phases. Automatic approval
can be enabled per board/syllabus later, only after measured accuracy is high, and never for
documents whose licence status is not `permitted` or `licensed` (enforced by a DB CHECK).

### 2.1 Stages in detail

| Stage | Method | Failure handling |
|---|---|---|
| Validate | Magic bytes `%PDF`, max size, page count, reject encrypted / malformed. | `failed` with reason. |
| Text extraction | `pypdfium2` / `pdfplumber` for words with coordinates and fonts. (PyMuPDF is AGPL; only with a commercial licence.) | Garbled text (high ratio of unknown glyphs) → OCR. |
| OCR | Tesseract for text; maths-capable OCR (paid service or a vision model) **only** for scanned pages, admin-triggered, with cost shown. | Low OCR confidence → review. |
| Segmentation | Per-board **layout profiles**: regexes and positional rules for question numbers (`1`, `1 (a)`, `(ii)`), mark brackets (`[3]`, `(3 marks)`), "BLANK PAGE", headers/footers, answer lines. | Missing numbers, numbering jumps, unbalanced marks → review. |
| Marks | Read from brackets next to parts; compare sum with the paper total from the cover page. | Mismatch → review; never guessed. |
| Assets | Crop figure regions (vector drawings and embedded images) to PNG/SVG with the bounding box saved, stored in object storage. | Uncropped figure detected → review. |
| Maths | Text-layer maths kept as text with symbols; LaTeX conversion where confident; otherwise the region is kept as an image so nothing is lost. | Low confidence → keep as image + review flag. |
| Missing pages | Page numbers printed on pages vs PDF page sequence; question numbering continuity. | Gap → `failed` + review item. |
| Classification | Match question text against syllabus node titles and learning objectives (keyword + text similarity, optionally embeddings). An LLM classifier may be added as an admin-side option (cost-tracked), never in the user path. | Top-2 scores close or low → `classification_uncertain`. |
| Mark scheme linking | Parse the MS document with its own layout profile into (question number, part label, answer, mark points, guidance) and join on `display_label`. | Unmatched parts → review. |
| Duplicate questions | Normalised text hash for exact duplicates (same question in variants / reprints); trigram similarity for near duplicates. | Near duplicate → `possible_duplicate` review item; admin merges or keeps. |

## 3. Admin review

The review screen shows the original PDF page (rendered image with the detected boxes drawn on
it) next to the structured record, so an admin can:

- adjust boundaries, part tree, labels and marks;
- fix text / LaTeX with a live preview;
- attach or re-crop images;
- confirm or change topics, type and difficulty;
- link or fix the mark scheme;
- approve, reject or mark as duplicate.

Every change is written to `audit_log`.

## 4. Provenance and copyright

- Upload and sync cannot finish registering a document without `licence_status` (default
  `unknown`) and provenance; `unknown` documents can be processed but their questions cannot be
  approved.
- Questions copy the document's licence status; admins can override per question with a note.
- Withdrawing a document (`withdrawn`) retires its questions from the engine at once while
  keeping history.

## 5. Volumes and limits

- Drive API quota (about 12,000 queries/minute) is far above what sync needs.
- One typical 20-page paper: seconds of CPU for text extraction; OCR is the slow path.
- Jobs run one or a few at a time per worker; the queue absorbs bulk imports.

## Live importer (2026-12)

Code: `tools/ingest/` (see its README for run/resume). Source: the public papers.xtremepape.rs index
(manifest of 9,092 files → 2,401 paper jobs: Cambridge one variant per syllabus/year/series/paper,
variant 2 when present; Edexcel all papers, R/A/unused papers as variants "R"/"A"/"U").

Pipeline per paper: download (≤2 parallel, ≥0.4 s gap, backoff) → pdfplumber words → question numbers
(bold left-margin run 1..N) → regions per page → parts from (a)/(i) labels with marks [n] / (n) →
validation against the cover total → crops → mark scheme table parse → `rpc/ingest_paper` → PDF deleted.

Asset contract (one `page_crop` asset per question, `qa/<uuid4>.pdf`): page i = segment i, page size =
segment size in PDF points. Crop runs from just right of the question number to the right content edge
(if content reaches further left, e.g. an axis label, the segment starts there and the number is
whited out); headers, footers, barcodes, margin text, "Turn over", "BLANK PAGE" removed; answer lines and
totals kept. Encoding: 1-bit CCITT G4 at 250 dpi (gray fills as a horizontal line screen, gray hairlines
thinned to 1 px, photos error-diffused at half resolution); segments >30% photo as grayscale JPEG q60 at
200 dpi. Measured size vs original PDF: Cambridge 0580 P42 0.33, Edexcel 4PH1 1P 0.62.
`meta` = {segments:[{page,bbox,w_pt,h_pt,dpi,encoding,doc?}], dpi, encoding, bytes, number_x_pt}; insert
pages (Cambridge `in` files) are appended as extra segments with `doc:"in"`.

Status: approved only when numbering is 1..N without gaps, every question has ≥1 mark, the marks add to the
cover total (choice papers: a valid choice adds up) and the crop is non-empty; otherwise needs_review with
the reason. Mark schemes: one row per question (compact text ≤900 chars), approved when its marks equal the
question's; MCQ keys stored as `mcq_key` answers. Type and difficulty are keyword/position heuristics
(recorded in provenance). Question text is capped at 500 chars (search only) because the trigram index on
`questions.search_text` dominates database size (~7 KB/question at 1,500 chars).

Skipped: computer practicals (0417 P2/P3, 9618 P4, 4IT1 P2), listening papers, papers needing a source
booklet not in the index, and PDFs whose text cannot be read (2025 and some late-2024 Cambridge PDFs use
an obfuscated per-document font encoding, so question numbers cannot be found: "layout not recognised").
Libraries: pdfplumber, pypdfium2, img2pdf, numpy, Pillow (PyMuPDF avoided: AGPL).
