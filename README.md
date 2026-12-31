# Exam Paper Platform

Build professional examination papers from a structured, syllabus-aware bank of past-paper
questions (free, unlimited), with premium AI generation of original similar questions and
premium document branding.

**Status:** Phase 0, planning. No application code yet.

**Smoke test:** `node tests/smoke.mjs <base-url> [signed-in-state.json]` checks every public page on laptop and phone.

## Documents

| File | Purpose |
|---|---|
| [`plan.md`](plan.md) | Permanent project vision. Never edited after approval. |
| [`docs/architecture.md`](docs/architecture.md) | Reference research, stack evaluation, system architecture, costs, risks. |
| [`docs/database.md`](docs/database.md) | Tables, relationships, ER diagram, indexes, integrity rules, RLS. |
| [`docs/question-ingestion.md`](docs/question-ingestion.md) | Google Drive integration and the PDF → question pipeline. |
| [`docs/exam-engine.md`](docs/exam-engine.md) | Question selection algorithm and paper editing. |
| [`docs/ai-generation.md`](docs/ai-generation.md) | Premium AI generation, validation and cost control. |
| [`docs/roadmap.md`](docs/roadmap.md) | Phases, progress, known issues, next steps. |
| [`docs/decisions.md`](docs/decisions.md) | Decisions, reasons, alternatives, open questions. |

## Planned layout (created phase by phase, not in advance)

```
plan.md
docs/
src/app/          Next.js routes (landing, dashboard, generator, preview, account, upgrade, admin)
src/components/   shared UI
src/features/     generator, admin, account
src/services/     exam-engine, entitlements, ai, storage
src/lib/          Supabase clients, validation schemas, content renderer
worker/           Python ingestion + PDF render service
supabase/migrations/  SQL schema, RLS, functions
supabase/seed/        sample academic structure and questions
tests/
```'
