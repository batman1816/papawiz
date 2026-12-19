# Architecture

Status: **Phase 0 proposal, awaiting owner approval.** This document may evolve; the original
vision lives in `../plan.md`.

Contents:
1. Reference research (AP Engine)
2. Stack evaluation
3. System architecture
4. Component responsibilities
5. Key flows
6. Costs and limits of the proposed infrastructure
7. Technical risks and dependencies

---

## 1. Reference research: AutomatePapers AP Engine

Inspected on 2026-12-19 with a headless browser, **public pages only, without signing in**.

What I could see:

| Source | Finding |
|---|---|
| `automatepapers.com/dashboard/ap-engine` | Redirects (signed out) to the public marketing page `automatepapers.com/ap-engine`. The builder itself is behind Google sign-in. |
| AP Engine page | Three-step flow: choose subject (board, qualification, subject) → choose questions → build and print paper **with its mark scheme**. "Everything sits on one screen: your filters, the questions, and the paper as it will print." Marks are counted as you go. |
| AP Engine page | Three build modes: **Random Build** (set chapters, marks, difficulty; builder drafts the whole paper; swap any question) with six strategies named *Quick Random, Yearwise Random, Chapter-Weighted, Difficulty Mix, Progressive, Full Coverage*; **Topicwise Build** (browse questions chapter by chapter and pick each); **Yearwise Build** (open a year and session, take questions from that paper). |
| AP Engine page | "Not an AI wrapper": every question comes from their own bank of real past papers, sorted by chapter, with the original mark scheme. |
| AP Engine page / FAQ | Free trial: 15 days, **1 paper a day**, ৳0. Free papers carry their watermark. Built papers are kept in "My Papers" and can be reprinted; a paper is counted once, when built. |
| Home page | Covers Cambridge and Edexcel past papers, mark schemes, examiner reports and grade thresholds. |
| Terms (`/terms`, AP Engine section) | Paid plans are bought **per subject** for a number of days, in Bangladeshi taka via SSLCommerz. States that past-paper questions belong to the exam boards (Cambridge, Pearson Edexcel) while sorting, tagging and layout are theirs. Fair use: one person per account, no reselling, no automated collection. Advises checking each paper before use. |

What I could **not** see: the builder UI itself, the exact filters (difficulty scale, question
types, year filters), how the six random strategies behave, PDF layout, prices of paid plans,
and any AI features. None of these were inferred into our design as fact.

Lessons taken (ideas, not assets):
- Offer three entry points: automatic build, manual pick by topic, and pick from a specific paper.
- Keep filters, candidate questions and the live paper on one screen.
- Always pair a paper with its mark scheme.
- Our differences: free engine with **no daily quota**, board-agnostic data model, syllabus
  versioning, premium AI generation.

## 2. Stack evaluation

| Component | Owner's preference | Assessment | Recommendation |
|---|---|---|---|
| Frontend | Next.js / React | Good fit: server components for data, route handlers for APIs, large ecosystem. | **Keep.** Next.js App Router, TypeScript strict. |
| Database | Supabase Postgres | Real Postgres (FKs, constraints, full-text search, JSONB, RLS, `pgmq` queues, `pg_cron`). | **Keep.** |
| Auth | Supabase Auth | Integrates with RLS through `auth.uid()`. Email + Google sign-in. | **Keep.** |
| Original documents | Google Drive | Fine as an archive of originals and as the sync source. **Not** suitable for serving question images to every visitor (not a CDN, per-user API quotas, sharing complexity). | **Keep for originals.** Put derived assets (cropped diagrams, page renders) in object storage: Supabase Storage first, Cloudflare R2 later if egress grows. Needs owner approval (D-004). |
| Backend | Next.js or Edge Functions | Request/response logic (generator, entitlement checks, admin APIs) fits Next.js route handlers / server actions. Long CPU-heavy jobs (PDF extraction, OCR) do **not** fit serverless request limits. | Next.js for the web API; a separate **worker service** for ingestion and rendering. Edge Functions only for small webhooks if useful. |
| PDF processing | Python | Python has the best PDF and OCR tooling and SymPy for maths validation. | **Keep**, as a containerised worker. Beware licences: PyMuPDF is AGPL; prefer `pypdfium2` (Apache/BSD) + `pdfplumber` (MIT), or buy a PyMuPDF commercial licence. |
| PDF rendering | "Professional library" | Options: headless Chromium (HTML/CSS + KaTeX), Typst, LaTeX, react-pdf. Chromium renders the **same HTML** as the browser preview, so preview = PDF; KaTeX + `mhchem` cover maths and chemistry; CSS paged media handles A4, page numbers, watermarks. Typst is faster and beautiful but needs a LaTeX→Typst conversion of all content. react-pdf has weak maths support. | **Headless Chromium** (Playwright) rendering our own HTML templates, in the worker. Revisit Typst only if render cost becomes a problem. |
| Hosting | Free or affordable | Vercel Hobby is **personal, non-commercial use only**; a paid product must be on Pro (or another host). | Develop on free tiers; move to paid tiers **before taking payments** (see §6). |
| AI | Pluggable | Must be provider-independent. | An internal `AiProvider` interface; first implementation through Vercel AI SDK / AI Gateway (one key, many providers, fallbacks), swappable. |

## 3. System architecture

```mermaid
flowchart LR
  subgraph Client
    B[Browser: Next.js UI]
  end
  subgraph Web["Web app (Next.js on Vercel)"]
    UI[Pages & server components]
    API[Route handlers / server actions]
    ENG[Exam engine module]
    ENT[Entitlement service]
    AIS[AI service layer]
  end
  subgraph Supabase
    PG[(Postgres + RLS)]
    AUTH[Auth]
    Q[[pgmq job queues]]
    ST[(Storage: derived assets, rendered PDFs)]
  end
  subgraph Worker["Worker service (container, e.g. Cloud Run)"]
    ING[Ingestion pipeline - Python]
    REN[PDF renderer - Chromium]
    VAL[Maths validator - SymPy]
  end
  GD[(Google Drive: original documents)]
  AIP[(AI provider via gateway)]

  B --> UI --> API
  API --> ENG --> PG
  API --> ENT --> PG
  API --> AIS --> AIP
  AIS --> VAL
  B <-->|session| AUTH
  API -->|enqueue| Q
  Q --> ING
  Q --> REN
  ING <--> GD
  ING --> PG
  ING --> ST
  REN --> ST
  GD -->|changes.watch webhook| API
```

Principles:
- **The free path never touches AI.** Generator → engine → Postgres → renderer.
- **Modules with interfaces** (`StorageProvider`, `DocumentSource`, `AiProvider`, `Renderer`) so
  Drive, Storage, the AI provider and the renderer can each be replaced.
- **Jobs, not long requests.** Anything slow (ingestion, OCR, PDF render, AI generation) is a
  job in a Postgres queue; the UI polls or subscribes to job status.
- **The database is the source of truth**; Drive holds originals, Storage holds derived files.

## 4. Component responsibilities

| Component | Responsibility |
|---|---|
| `src/app` | Routes: landing, dashboard, generator, paper preview, account, upgrade, admin. |
| `src/features/generator` | Generator UI state, filters, candidate list, live paper. |
| `src/features/admin` | Review queue, academic structure CRUD, documents, AI monitoring, users. |
| `src/services/exam-engine` | Pure TypeScript selection algorithm (see `exam-engine.md`), fully unit-tested, no I/O inside the core. |
| `src/services/entitlements` | `can(user, feature)` server-side checks, backed by SQL function `has_entitlement`. |
| `src/services/ai` | Provider-agnostic AI layer, prompt builder, output schema, cost metering (see `ai-generation.md`). |
| `src/services/storage` | Drive and object-storage adapters. |
| `src/lib` | Supabase clients (browser client with anon key; server client with user session; service-role client **only** in server/worker code), validation schemas (Zod), content renderer. |
| `worker/ingest` (Python) | Drive sync, PDF extraction, OCR, segmentation, classification, mark-scheme linking. |
| `worker/render` | HTML → PDF with Chromium; watermark and template layers. |
| `supabase/migrations` | Versioned SQL: schema, RLS policies, functions, indexes. |
| `supabase/seed` | Sample boards, qualifications, subjects, syllabuses, questions for tests and demos. |

## 5. Key flows

### 5.1 Free paper generation
1. User picks filters; the UI asks the API for availability counts (how many questions/marks
   exist per topic and difficulty) so impossible requests are caught early.
2. `POST /api/papers/generate` validates input, loads the candidate pool from Postgres (one
   indexed query), runs the engine with a seed, stores a `generated_papers` row with its
   questions and seed, and returns the paper.
3. Preview renders the same HTML used for the PDF.
4. Edits (remove/replace/reorder/instructions) update `generated_paper_items`; totals recompute.
5. `POST /api/papers/:id/pdf` enqueues a render job; the worker renders, applies the watermark
   policy decided **on the server** from the user's entitlements, and stores the PDF; the user
   downloads through a short-lived signed URL.

### 5.2 Premium AI generation
See `ai-generation.md`. Entitlement is checked inside the API handler before any provider call.

### 5.3 Ingestion
See `question-ingestion.md`.

## 6. Costs and limits of the proposed infrastructure

Figures are from providers' public pages as found on 2026-12-19 and **must be re-checked before
committing**; free tiers change.

| Service | Free tier (key limits) | First paid step |
|---|---|---|
| Supabase | 500 MB database per project, 2 active projects, projects **pause after 1 week of inactivity**, no automated backups guaranteed on Free. | Pro from **$25/month**: includes $10 compute credit (Micro), 8 GB disk per project, projects don't pause, daily backups. |
| Vercel | Hobby: **personal, non-commercial use only** (Fair Use Guidelines / Terms). | Pro **$20/user/month**. Alternatives allowing commercial use on a free tier exist (e.g. Cloudflare, Netlify); can be chosen later. |
| Google Drive API | Free; quota about 12,000 queries per 60 s per project and per user; push notifications delivered to our webhook don't count against quota; exceeding quota is not billed. | n/a. Storage: 15 GB on a personal Google account (shared with Gmail), more with Google One / Workspace. |
| Worker (Google Cloud Run suggested) | Has a monthly free allowance of requests and vCPU/memory-seconds; scales to zero. | Pay per use beyond the allowance. Alternatives: Fly.io, Render, a small VPS (~$5/month). |
| AI provider | None that is useful at scale. | Pay per token; see `ai-generation.md` §8. Paid only by premium usage. |
| OCR | Tesseract is free (weak on maths). | Maths-capable OCR (e.g. Mathpix) or a vision model is paid per page; only used on scanned papers. |

**Database size estimate.** One question with parts, content JSON, metadata and indexes ≈ 3–8 KB.
- Pilot (≈ 20,000 questions): ~100–160 MB → fits the Free tier.
- 1,000,000 questions: ~3–8 GB → needs Pro (8 GB disk) or more disk.

**Suggested budget:** development on free tiers ($0). Public launch with payments: roughly
**$45–60/month** (Supabase Pro + Vercel Pro + worker usage) plus AI costs that scale with paid
premium usage.

## 7. Technical risks and dependencies

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| R1 | **Copyright of past papers.** Boards (e.g. Cambridge/UCLES, Pearson) own their papers; publishing them in a public product may need a licence. | Legal: could block launch. | Licensing status recorded per document and enforced by the engine (only `licensed`/`permitted` sources are selectable publicly). Owner to get legal advice per board before launch. Start with a pilot set whose rights are clear. |
| R2 | **Extraction accuracy** of question boundaries, sub-parts, maths and diagrams. | Bad questions in papers. | Confidence scores, mandatory human review for anything uncertain, crop diagrams as images instead of re-drawing them, per-board layout profiles. |
| R3 | **Difficulty is not printed on past papers.** | Difficulty filters would be guesses. | Explicit `difficulty_source` (admin, heuristic, statistics); heuristic start (position in paper, marks, command words), admin correction, later learn from usage. |
| R4 | Topic classification across syllabus versions. | Wrong topic filters. | Per-version topic trees; classification suggestions with confidence; admin confirms; version mapping table. |
| R5 | AI output errors (wrong answers, bad mark schemes). | Trust and refunds. | Structured output, SymPy verification for maths, second-pass self-check, user review before adding, clear labelling. |
| R6 | AI cost overrun. | Margin loss. | Metering per request, monthly AI allowance per premium plan, caching, budgets at the gateway. |
| R7 | Free-tier pauses / limits (Supabase pause after a week idle; Vercel Hobby non-commercial). | Downtime, terms breach. | Paid tiers before launch. |
| R8 | Drive webhook channels expire. | Missed new files. | Scheduled renewal + daily reconciliation using `changes.list` page tokens. |
| R9 | Watermark removal from free output. | Lost premium value. | Watermark applied server-side in the PDF; HTML preview also watermarked; accepted that no visible watermark is tamper-proof. |
| R10 | Library licences (PyMuPDF AGPL, some OCR models with non-commercial weights). | Legal. | Licence check before adding any dependency; recorded in `decisions.md`. |

External dependencies the owner must provide: Supabase project(s), a Google account or Workspace
for Drive (and a Google Cloud project for the Drive API), a hosting account, an AI provider or
gateway key (Phase 5), and the source documents with their licensing information.
