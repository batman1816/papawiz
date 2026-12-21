# Roadmap and development record

This is the progress tracker (never `plan.md`). Updated at the end of every work session.

## Current phase

**Launch push (Phases 1–4 together), started 2026-12-20.** The owner asked for the whole site to
work at once: live database, sign-in, the free paper builder with PDF download, premium requests,
admin panels, legal pages, and real past papers. Phase 2 is done as a one-off import script
rather than the full Drive pipeline; Phase 5 (AI) is on hold until a provider is approved
(decisions D-110, D-115).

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

- 2026-12-20: Supabase project `papawiz` live in Mumbai; migrations 001–021 applied (production
  RPCs, storage buckets, premium requests, contact messages, admin claim, reference data for 63
  syllabuses, security hardening). `npm run test:db`: 7 suites pass.
- 2026-12-20: Next.js app: Gen Z design system, sign-in with email confirmation and Google,
  password reset, home page with live subject list, legal pages (terms, privacy, refunds,
  copyright with takedown), 404, robots and sitemap.
- 2026-12-20 (in progress, helper branches): paper builder + PDF (`claude/app-generator`),
  pricing / upgrade / account / admin / contact (`claude/app-account-admin`), past-paper import
  (`claude/ingest`), syllabus topic trees and classifier (`claude/topics`).

## Remaining before launch

- [ ] Merge the four helper branches; run topic classification over the imported questions.
- [ ] Deploy to `papawiz.vercel.app` and test the whole flow on the live site.
- [ ] Owner: Supabase Auth settings (site URL, redirect URLs, custom SMTP, Google provider,
      leaked-password protection); claim admin; payment numbers and prices in `/admin/settings`.
- [ ] Owner reviews and approves `plan.md` (then it is frozen).

## Known issues

- Supabase's built-in email sender only delivers to project team members and is rate limited;
  sign-up confirmation emails need custom SMTP (free: Gmail app password or Brevo).
- Google sign-in button is shown disabled until the owner enables the Google provider.
- Vercel Hobby is non-commercial; Supabase Free has no guaranteed backups and pauses when idle.
- Copyright: see decision D-112.

## Next steps

1. Merge and deploy, then a full live walkthrough (sign up → build → download → premium request
   → admin approval).
2. Admin review queue for questions the importer flagged.
3. Drive sync (Phase 2 proper) once D-005 is answered.
4. AI engine once a provider and budget are approved.

## Planned features (owner requests)

- AI question making (Phase 5): after worked solutions are proven with the real key, build
  "similar question" and "remake for N marks" (text-only questions first; diagram questions wait for
  a picture-reading model). Needs a free AI key (D-120).
- Student answer checking (D-121): upload a solved paper (photo or scan), AI marks it against the
  mark scheme, per-question feedback and a total. Needs a vision-capable free model and a privacy
  decision first.
