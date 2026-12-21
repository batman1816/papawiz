# Decisions

Format: ID, date, status (`proposed` | `accepted` | `rejected` | `superseded`), decision, reasons,
alternatives considered. Anything that would change `plan.md`'s vision needs the owner's explicit
decision recorded here; `plan.md` itself is never edited after approval.

---

## Open questions for the owner

| ID | Question | Why it matters |
|---|---|---|
| D-005 | Personal Google account or Google Workspace for Drive? | Decides OAuth vs service account + Shared Drive (see `question-ingestion.md` §1.1). Drive sync is not built yet; papers are imported by a script for now. |
| D-007 | How should difficulty be set long term: admins label it, the heuristic proposes and admins confirm, or both? | Past papers don't print difficulty. For now a heuristic sets it (see D-117). |

Answered on 2026-12-20 (see Accepted decisions): D-002 (D-112), D-003 (D-113), D-004 (D-114),
D-006 (D-110), D-008 (D-118).

## Proposed decisions (awaiting approval)

### D-101 Next.js App Router + TypeScript + Supabase (proposed)
Matches the owner's preferred stack. No reason found to change it.

### D-102 Separate worker service for ingestion and rendering (proposed; deferred by D-110)
Reason: PDF extraction, OCR and Chromium rendering are CPU-heavy and slow; serverless request
handlers have time and size limits. A container (Google Cloud Run suggested: scales to zero, has a
monthly free allowance, near Google Drive) consumes jobs from Postgres queues (`pgmq`).
Alternatives: Supabase Edge Functions (too constrained for Python/OCR/Chromium), Vercel functions
with large bundles (possible for rendering; kept as an option), a small VPS (always-on cost, more ops).

### D-103 PDF rendering with headless Chromium from our own HTML/CSS templates (proposed; deferred by D-116)
Reason: preview and PDF come from the same HTML, so what users see is what they get; KaTeX covers
maths and `mhchem` chemistry; watermark, cover and header/footer are template layers, so premium
branding is added later without rebuilding the renderer.
Alternatives: Typst (fast, beautiful; needs content conversion and a second preview path), LaTeX
(heavy, slow), react-pdf (weak maths).

### D-104 One tree table for chapters/topics/subtopics (proposed)
Reason: boards use different depths and names; `ltree` makes subtree filters fast.
Alternative: three fixed tables (rigid; breaks for boards with 2 or 4 levels).

### D-105 Question content as versioned JSON blocks with LaTeX, diagrams as cropped images (proposed)
Reason: preserves maths and structure without flattening; diagrams stay exactly as published.
Alternatives: HTML strings (hard to validate, XSS risk), plain text (loses maths), MathML (verbose,
poor authoring).

### D-106 No direct client access to question content (proposed)
Reason: protects the main asset from bulk scraping and centralises licensing rules; questions are
served by server routes with pagination and rate limits. Structure tables stay publicly readable.

### D-107 AI through a provider-independent interface, first adapter via an AI gateway (proposed; on hold by D-110)
Reason: plan requires a pluggable provider; a gateway gives multiple providers and failover behind
one server-side key. Model choices live in the database (`ai_provider_configs`).

### D-108 Monthly AI credits for premium plans (proposed)
Reason: the plan forbids promising unlimited AI without regard to cost. Credits apply only to AI;
the free engine stays unlimited.

### D-109 Avoid AGPL dependencies in the worker (proposed)
Reason: PyMuPDF is AGPL; using it in a network service could oblige us to publish our source.
Use `pypdfium2` + `pdfplumber` unless a commercial licence is bought. Check every new
dependency's licence (including OCR models' weights).

## Accepted decisions

### D-001 Own repository and Vercel project (accepted, 2026-12-19)
The platform lives in its own repository `papawiz` and Vercel project `papawiz`, fully separate from any other project.

### D-110 Free tiers only, no paid services (accepted, 2026-12-20)
Owner's rule: use only what the existing subscriptions and free tiers cover; never buy domains,
plans, credits or API usage. Consequences: hosting on Vercel Hobby at `papawiz.vercel.app`
(Hobby is for non-commercial use; a paid Vercel plan is needed before charging money at scale),
Supabase Free (pauses after a week without activity, 500 MB database, 1 GB storage, no
guaranteed backups), no separate worker (D-102 deferred), no paid AI provider (Phase 5 on hold).

### D-111 Supabase project in Mumbai, Vercel functions in Mumbai (accepted, 2026-12-20)
Supabase project `papawiz` (ref `brliiodjtrvjqpzlstxd`) in `ap-south-1`, the closest region to
Bangladesh. `vercel.json` sets `regions: ["bom1"]` so server code runs next to the database.

### D-112 Past papers imported under owner authorisation (accepted, 2026-12-20)
The owner asked for the last five years of commonly studied Cambridge and Edexcel papers to be
imported. Documents are recorded with licence status `owner_authorised` (migration 016), which
truthfully says the owner, not the boards, authorised publishing. Risk stays with the owner:
exam boards hold the copyright; the site states it is not affiliated, credits every source, and
has a takedown process (`/copyright`). Legal advice is still recommended before charging money.

### D-113 Pilot scope: subjects commonly taken in Bangladesh (accepted, 2026-12-20)
Cambridge IGCSE / O Level / AS & A Level and Pearson Edexcel International GCSE / International
A Level, the syllabuses most used by Bangladeshi students, years 2021–2025. Reference data for 63
syllabuses is in migration 018 (`supabase/reference/`).

### D-114 Derived assets in Supabase Storage (accepted, 2026-12-20)
Question crops are stored as one small vector PDF per question in the public `question-assets`
bucket (`qa/<uuid>.pdf`); user logos in the private `user-assets` bucket. Original documents are
not republished. Drive stays the planned home for originals once Drive sync is built.

### D-115 One premium plan, paid manually by bKash, Nagad or bank (accepted, 2026-12-20)
No payment provider yet. A user sends money, submits the transaction ID (`request_premium`), and
an admin approves it (`admin_decide_premium_request`), which creates a 30- or 365-day
subscription. Prices (৳299/month, ৳2,499/year) and account numbers live in `app_settings` and
are editable in `/admin/settings`; the owner must confirm the prices and add the numbers. Feature
keys: `pdf.no_platform_watermark`, `pdf.custom_watermark`, `pdf.custom_branding`,
`templates.save`, `ai.generate`, `ai.answers`, `ai.mark_schemes`, `ai.monthly_credits`. AI
features are listed as "soon" until a provider is approved.

### D-116 PDFs built from question crops with pdf-lib (accepted, 2026-12-20)
Papers are assembled in a Vercel function by placing each question's vector crop on A4 pages
with numbering, marks, header/footer and the watermark layer. No Chromium worker is needed
(D-110), the output looks like the original papers, and maths/diagrams are exact because they are
the originals. D-103 (HTML templates) remains the path for AI questions and custom layouts later.

### D-117 Difficulty from a heuristic for now (accepted, 2026-12-20)
Imported questions get a difficulty from marks and position in the paper; admins can change it in
review. Revisit with D-007.

### D-118 Sign in to build and download papers (accepted, 2026-12-20)
Anyone can browse boards and syllabuses; building, saving and downloading need a free account,
which gives paper history, "skip questions I have used", and abuse protection. Sign-in is email +
password with email confirmation, or Google (Supabase Auth). Server code uses `getClaims()`,
never `getSession()`.

### D-119 Gen Z visual design across the whole site (accepted, 2026-12-20)
The owner asked for the ManyChat-inspired Gen Z look (black grid, big lowercase Bricolage type,
3D Fluent emoji stickers, chapter colours, pink main button) on every page, after rejecting a
formal "editorial" redesign as too formal. The app pages keep the same look but stay plain and
usable: clear labels, visible focus, no motion needed to use anything.


### D-120 Free AI provider for question making (open, 2026-12-21)
The AI engine runs on a free-tier key from the owner's own account (no paid services). The service
layer is provider-independent (any OpenAI-compatible API: base URL, key and model are settings), so
switching provider is a settings change. Google AI Studio's free tier is the first choice. Open
risks: free quotas are small and can be cut without notice; Google's free tier may use submitted
content to improve its products. Mitigations: every solution is cached once per question, premium
credits cap usage, diagram questions are never sent. Revisit if quotas hurt or a provider with a
no-training free tier is found.

### D-121 Student answer checking with AI (proposed, 2026-12-21, owner request)
Students (or teachers) upload photos or scans of a solved paper, either a past paper or one made by
PapaWiz, and an AI marks it against the board mark scheme. Not built yet. Design sketch:
- Multiple-choice answers are marked without AI (answer grid), which is free and exact.
- Written answers need a vision-capable model that reads the photo, matches answers to question
  numbers (a PapaWiz-made paper already knows its questions), then awards marks per part by the
  mark scheme's M/A/B points, with a short reason for each mark and a "needs a teacher look" flag
  when it is unsure. Totals and feedback are shown per question.
- Every result is labelled an AI estimate. Handwriting, working inside diagrams and graph answers
  are the weak spots.
- Uploads are private (RLS storage bucket), deleted after a short period, with a clear consent
  notice. Open privacy issue: students may be minors and a free tier that trains on submitted
  content is a poor fit for their work; prefer a provider whose free tier does not, or ask for
  explicit consent.
- Cost: images use many tokens, so a submission costs credits (suggest per page or per question),
  premium only unless the owner decides otherwise (new entitlement `ai.grading`).
Owner decisions (2026-12-21): the feature is premium only. Uploaded papers are kept at most 7 days,
then deleted (images should be deleted as soon as grading finishes where possible; only the grade
text may stay). Users must be told before uploading that their work is sent to the AI provider and
may be used to improve its AI, and that uploads are deleted within 7 days. Wording must be accurate:
PapaWiz does not train its own model; the provider's free tier may use submitted content. The privacy
policy and the upload screen both need this text, and under-18s need a parent or teacher consent
line. Space plan: compress photos in the browser (about 1600 px, JPEG), cap pages per submission,
per-user upload cap, a scheduled job that deletes expired uploads, and keep images out of the
database. If Supabase file storage gets tight, move uploads to Cloudflare R2 (free tier, no egress
fees, expiry rule) behind the same upload code.
