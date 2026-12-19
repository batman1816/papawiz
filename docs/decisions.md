# Decisions

Format: ID, date, status (`proposed` | `accepted` | `rejected` | `superseded`), decision, reasons,
alternatives considered. Anything that would change `plan.md`'s vision needs the owner's explicit
decision recorded here; `plan.md` itself is never edited after approval.

---

## Open questions for the owner

| ID | Question | Why it matters |
|---|---|---|
| D-002 | For which boards/syllabuses do you hold rights (or a licence / permission) to republish past-paper questions? | Copyright is the biggest launch risk. The engine will only publish questions from `permitted`/`licensed` documents. Legal advice per board is recommended. |
| D-003 | Which board + qualification + subject should be the pilot? | Extraction needs per-board layout rules; one well-done pilot beats many half-done boards. |
| D-004 | Approve storing **derived** assets (cropped diagrams, page images, rendered PDFs) in object storage (Supabase Storage, later Cloudflare R2), with originals staying in Google Drive? | Drive is not designed to serve images to every visitor (quotas, sharing, speed). This doesn't change the plan: originals remain in Drive. |
| D-005 | Personal Google account or Google Workspace for Drive? | Decides OAuth vs service account + Shared Drive (see `question-ingestion.md` §1.1). |
| D-006 | Budget: OK to develop on free tiers and move to roughly $45–60/month (Supabase Pro + Vercel Pro + worker) before launch or before charging? | Vercel Hobby is non-commercial only; Supabase Free pauses after a week idle and lacks guaranteed backups. |
| D-007 | How should difficulty be set initially: admins label it, a heuristic proposes it and admins confirm, or both? | Past papers don't print difficulty; the difficulty filter is only as good as this data. |
| D-008 | Must users sign in to generate/download papers, or can anonymous visitors generate too? | Sign-in gives history, "exclude used questions", abuse protection; anonymous lowers friction. Proposed: browse anonymously, sign in to generate. |

## Proposed decisions (awaiting approval)

### D-101 Next.js App Router + TypeScript + Supabase (proposed)
Matches the owner's preferred stack. No reason found to change it.

### D-102 Separate worker service for ingestion and rendering (proposed)
Reason: PDF extraction, OCR and Chromium rendering are CPU-heavy and slow; serverless request
handlers have time and size limits. A container (Google Cloud Run suggested: scales to zero, has a
monthly free allowance, near Google Drive) consumes jobs from Postgres queues (`pgmq`).
Alternatives: Supabase Edge Functions (too constrained for Python/OCR/Chromium), Vercel functions
with large bundles (possible for rendering; kept as an option), a small VPS (always-on cost, more ops).

### D-103 PDF rendering with headless Chromium from our own HTML/CSS templates (proposed)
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

### D-107 AI through a provider-independent interface, first adapter via an AI gateway (proposed)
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
