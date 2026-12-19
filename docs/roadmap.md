# Roadmap and development record

This is the progress tracker (never `plan.md`). Updated at the end of every work session.

## Current phase

**Phase 0: Research and technical planning. Status: blueprint drafted, awaiting owner approval.**

## Phases, milestones and dependencies

| Phase | Deliverable | Depends on | Main milestones |
|---|---|---|---|
| 0 Planning | Approved blueprint | — | plan.md approved; open questions in `decisions.md` §Open answered |
| 1 Database | Testable question database | 0; a Supabase project | Migrations for all tables in `database.md`; RLS; `has_entitlement`; triggers; seed data (2 boards, 2 qualifications, 3 subjects, versioned syllabuses with topic trees, ~200 sample questions with parts, mark schemes, assets); pgTAP tests for constraints and RLS |
| 2 Ingestion | Document → question bank pipeline | 1; Google Cloud project + Drive connection; licensed source documents | Manual upload; Drive sync (watch + renewal + reconciliation); text extraction; segmentation for one board's layout; OCR path; mark scheme linking; duplicates; admin review UI |
| 3 Free engine | Working past-paper generator | 1 (can run on seed data in parallel with 2) | Generator UI (board → syllabus → topics → config); availability counts; selection algorithm; replace/regenerate/lock; paper history; engine test suite |
| 4 Rendering | Downloadable papers | 3 | HTML exam template (A4, numbering, marks, answer space, KaTeX); Chromium render worker; watermark layer; mark scheme PDF; preview = PDF; visual regression tests |
| 5 AI engine | Premium similar-question generation | 1, 3, 4; AI provider/gateway account | Entitlements + manual premium grants; AI service layer; prompt builder; validator; credits and metering; admin AI dashboard |
| 6 Branding | Customisable documents | 4, entitlements | Watermark removal/custom; logos; cover page; headers/footers; saved templates |
| 7 Production | Production-ready app | all | Load tests on engine and render; security review (RLS tests, endpoint authz); backups + restore drill; monitoring and alerts; paid hosting tiers; payments provider (separate decision) |

Phases 2 and 3 can overlap once Phase 1 is done, because the engine can be built on seed data.

## Completed

- 2026-12-19: Started from an empty project; no existing code or infrastructure.
- 2026-12-19: Inspected AP Engine public pages (builder itself is behind sign-in; see
  `architecture.md` §1).
- 2026-12-19: Drafted `plan.md`, `architecture.md`, `database.md`, `question-ingestion.md`,
  `exam-engine.md`, `ai-generation.md`, `decisions.md`, this roadmap.
- 2026-12-19: Phase 3 groundwork: pure TypeScript exam engine in `src/services/exam-engine`
  (seeded selection, feasibility/shortfall report, targets, ordering, replace/remove/move/
  regenerate) with property, quality and performance tests (5,000-unit pool in well under 300 ms).
- 2026-12-19: Phase 1 database (local, no Supabase project): migrations for every table in
  `database.md` with RLS, entitlement functions, integrity/audit triggers and indexes; seed with
  2 boards and 128 original sample questions; SQL test suite (`npm run test:db`). Supabase-only
  extensions (`pg_jsonschema`, `pgmq`, `pg_cron`) are skipped locally; see `database.md` §9.

## Remaining in Phase 0

- [ ] Owner reviews and approves `plan.md` (then it is frozen).
- [ ] Owner answers the open questions in `decisions.md`.
- [ ] Owner approves the architecture and roadmap.

## Known issues

- None yet.

## Next steps

1. Owner approval and answers to open questions.
2. Phase 1: create the Next.js + Supabase skeleton, then migrations and seed data.
