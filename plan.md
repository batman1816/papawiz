# plan.md: Permanent Project Blueprint

This file records the original vision of the product. Once approved by the project owner it is
never modified, overwritten, renamed, regenerated or used to track progress. Implementation
details, refinements and progress live in `docs/`. A requirement here can only change after an
explicit discussion with, and decision by, the project owner, recorded in `docs/decisions.md`.

---

## 1. Project name and description

**Working name:** Exam Paper Platform (final brand name to be chosen by the owner).

A web application that lets anyone build professional examination papers from a large,
structured, syllabus-aware bank of existing examination questions, and lets premium users
generate original, similar questions with AI.

## 2. Overall project objective

Build a globally accessible, professional examination paper generation platform in which:

- the **structured question bank** is the foundation of the product;
- an **unlimited free engine** assembles papers from existing past-paper questions;
- a **premium AI engine** generates original questions similar to a chosen existing question;
- **premium document customisation** (watermarks, logos, covers, headers, templates) is offered;
- the architecture grows to many boards, qualifications, subjects, countries, institutions and
  millions of questions without being rebuilt.

## 3. Product vision

A teacher, tutor, student or institution opens the generator, chooses an examination board,
qualification, subject, syllabus and topics, sets marks, duration, difficulty and question
types, and receives a paper that looks like a genuine examination document, with a mark scheme,
ready to preview, adjust and download as a PDF.

The experience is built around the examination creation process, not around a chatbot. The
platform is inspired by the workflow of AutomatePapers' AP Engine but is an independent product:
no proprietary source code, branding or protected assets are copied.

## 4. Target audience

- School teachers and heads of department preparing tests, mocks and homework.
- Private tutors and tuition centres.
- Students preparing for examinations who want topic-focused practice papers.
- Schools and institutions that want branded papers (premium).
- Internal administrators and content editors who maintain the question bank.

The audience is global: any country, any examination board.

## 5. Business model

Free-first subscription model.

- The past-paper paper generator is free and unlimited.
- Revenue comes from premium subscriptions that add AI question generation and document
  customisation.
- The payment system is not built at the start, but the architecture is built around
  subscription entitlements from day one so that payments can be added without restructuring.

## 6. Free and premium features

### 6.1 Free users

- Unlimited examination paper generation.
- Unlimited access to the available past-paper question bank.
- Unlimited subject and topic selection.
- Multiple examination board support.
- Difficulty, question type, total mark and duration selection.
- Paper preview and basic paper editing.
- PDF download.
- Randomised question selection and paper regeneration.

The **only** intentional restriction on free PDF export is the platform watermark. There are no
artificial daily, weekly or monthly generation quotas for the free past-paper engine.

### 6.2 Premium users

Everything free users get, plus:

- Complete platform watermark removal.
- Custom watermark upload, positioning, opacity, size and rotation.
- Custom institution logos.
- Custom examination cover pages.
- Custom headers and footers.
- Additional document formatting options.
- Saved examination templates.
- AI-powered similar question generation and AI-generated question variations.
- AI-generated answers and marking schemes.
- Advanced AI question customisation.

### 6.3 The essential distinction

Past-paper question retrieval is **free**. AI generation of similar questions is **premium**.
The two systems are separate and must never be confused. A free user can build a complete paper
from existing questions without paying.

## 7. Core examination generation functionality

Two independent engines:

1. **Engine 1: Past-Paper Question Engine (free).** Selects and assembles existing questions
   from the database. Never invents questions. Works without any AI provider.
2. **Engine 2: AI Question Generation Engine (premium).** Generates original questions that
   assess the same concepts as a selected existing question. Requires a valid premium
   entitlement checked on the server.

### 7.1 Generator workflow

Select board → qualification → subject → syllabus → chapters / topics / subtopics → configure the
examination → retrieve matching questions → apply the selection algorithm → calculate marks →
generate the paper → preview and edit → export PDF.

### 7.2 User controls

- **Examination information:** board, qualification, subject, syllabus, title, duration, total marks.
- **Topic selection:** all topics, individual chapters, multiple topics, individual subtopics,
  exclusion of topics.
- **Question types:** multiple choice, short answer, structured, essay, calculation, data
  response, diagram-based, and other available formats.
- **Difficulty:** easy, medium, difficult, or a custom percentage distribution.
- **Distribution:** questions per topic, marks per question, number of questions, total marks,
  question-type distribution.
- **Sources:** all years, specific years, specific sessions, specific paper variants.

### 7.3 Selection rules

The selection algorithm considers syllabus compatibility, topic compatibility, question type,
difficulty, marks, parent–child question relationships, duplicate prevention, topic coverage,
examination balance and the requested total marks.

- No duplicate questions within a paper.
- Optional exclusion of questions the user has used before.
- Randomised selection with reproducible seeds.
- Question replacement and paper regeneration.
- Saved paper history.
- If the bank cannot satisfy the request, explain why and let the user adjust.
- Never silently create missing questions in the free engine.
- Never exceed the requested total marks without the user's approval.

## 8. Past-paper question bank requirements

- Original documents are stored in Google Drive; extracted, categorised question records are
  stored in PostgreSQL. Papers are never built by searching full PDFs at request time.
- Each question records, where applicable: unique ID, parent question ID, question text,
  question type, board, qualification, subject, syllabus code, syllabus version, chapter, topic,
  subtopic, learning objective, assessment objective, difficulty, marks, examination year,
  session, paper number, paper variant, question number, original document ID, original page
  number, image and diagram references, mark scheme reference, answer reference, verification
  status, copyright/licensing status and source provenance.
- Nested questions such as 1(a), 1(b), 1(c)(i), 1(c)(ii) keep their parent–child relationships.
  A question is never split in a way that destroys its context.
- Mathematical and scientific content is preserved: equations, fractions, powers, roots,
  integration, differentiation, chemical equations, scientific notation, physics and circuit
  diagrams, graphs, tables, geometrical figures, images and special symbols. Content is stored as
  structured text with associated assets, not flattened into plain text.
- A question is not treated as valid for every syllabus year just because the subject matches.

## 9. AI generation requirements

- Premium-only, enforced on the server. Frontend requests can never bypass the entitlement check.
- The AI analyses the source question's learning objective, subject, syllabus, topic, structure,
  difficulty, marks, question type and expected answer format.
- Controls: number of questions; same, easier or harder difficulty; same or different marks;
  same or alternative format; include answers, worked solutions, marking schemes.
- Generated questions must be original, syllabus-relevant, test the same concepts, use proper
  examination language, have valid mark allocations, correct answers, coherent mark schemes and
  correct notation, and be clearly labelled as AI-generated.
- Generated questions are stored separately from verified past-paper questions, with the source
  question ID and generation metadata. They are never presented as authentic historical questions.
- A validation layer checks output, including computational verification of mathematical answers
  where possible.
- A provider-independent AI service layer: no provider is hard-coded into the generation logic.
- Usage is monitored and costs are managed. Unlimited AI processing is never promised without
  regard to real provider costs.
- The free engine keeps working when the AI provider is unavailable.

## 10. Database architecture principles

- Relational, normalised PostgreSQL schema (Supabase).
- Examination boards, qualifications, subjects and syllabuses are data, added through the admin
  dashboard without code changes. Nothing is hard-coded to Cambridge or any one board.
- Syllabuses support code, board, qualification, subject, version, academic year, effective
  dates, topic hierarchy, learning objectives, assessment objectives and associated documents.
  Versions are distinguishable.
- The schema supports multiple syllabus versions, multiple question types, nested question parts,
  multiple source documents, question images, original and AI-generated content, provenance,
  paper generation history and subscription entitlements.
- Foreign keys, constraints and indexes protect integrity and performance at millions of rows.
- Large binaries (PDFs) are not stored inside PostgreSQL.

## 11. Document storage strategy

- Google Drive is the initial repository for original source documents (examination papers,
  mark schemes, examiner reports, supporting resources).
- File storage is separate from structured records. The database stores references to files,
  not the files.
- Storage providers can be changed later without rewriting the application.
- Backups are in place for both the database and the documents.

## 12. Question extraction requirements

- Two ingestion methods: manual upload through the admin dashboard, and automatic
  synchronisation of designated Google Drive folders.
- Drive changes are detected without wasteful continuous polling, respecting API limits.
- Pipeline: register document → extract text and images → OCR when text extraction fails →
  identify questions and hierarchy → extract marks and metadata → classify syllabus and topics →
  link mark schemes and answers → validate confidence → publish or send to admin review.
- Detect duplicate documents and, where possible, duplicate questions.
- Preserve provenance, page numbers, original images and diagrams.
- Detect missing pages and extraction failures; flag uncertain classifications.
- Keep an ingestion log.
- Never silently invent missing content. Never automatically publish an incorrectly extracted
  question. Uncertain records go to an admin review queue.
- Record the source and licensing status of every imported document. Publicly accessible past
  papers are not assumed to be free to redistribute. Only authorised, licensed or appropriately
  permitted material is supported.

## 13. PDF generation requirements

- Output looks like a genuine, professional examination document.
- A4, professional typography, question and sub-question numbering, section headings, marks
  beside questions, instructions, candidate details, page numbers, total marks, duration,
  adequate answer space, diagrams, graphs, tables and mathematical notation.
- Preview and editing before download: remove, replace, rearrange and reorder questions, edit
  and add instructions, review totals. Changes update the preview and mark totals.
- Free papers carry a visible platform watermark applied during PDF rendering.
- The rendering architecture allows custom watermarks, covers, headers, footers, typography,
  margins, colours and saved templates to be added later without rebuilding the PDF system.

## 14. Admin dashboard requirements

- **Overview:** totals of questions, subjects, syllabuses, papers, source documents; processing
  queue; extraction failures.
- **Question bank:** search, edit, review, approve, reject, delete (where authorised), manage
  duplicates.
- **Academic structure:** boards, qualifications, subjects, syllabuses, chapters, topics, subtopics.
- **Document management:** Google Drive connection, manual upload, folder sync, processing status,
  extraction logs, source documents.
- **AI management:** provider configuration, generation monitoring, validation failures, costs.
- **Users and subscriptions:** accounts, subscription status, entitlements, account management.
- Role-based access control. Ordinary users can never access administrative functionality.

## 15. Security principles

- Supabase Row Level Security on every table exposed to clients.
- Secure authentication (Supabase Auth) and role-based authorisation.
- Server-side premium entitlement checks; hiding a button is never a security measure.
- Google Drive credentials, service-role keys and AI keys never reach client-side code.
- Protected administration endpoints, input validation, file validation, database constraints.
- Audit logs for administrative changes.

## 16. Technology architecture goals

Preferred stack (alternatives may be proposed with reasons before changing it):

| Component | Preference |
|---|---|
| Frontend | Next.js / React |
| Language | TypeScript |
| Database | Supabase PostgreSQL |
| Authentication | Supabase Auth |
| Original document storage | Google Drive |
| Backend | Next.js backend or Supabase Edge Functions |
| PDF processing | Python where appropriate |
| PDF rendering | A professional PDF generation library |
| Hosting | Free or affordable |
| AI | Pluggable provider |

Infrastructure principles: minimise recurring cost; avoid unnecessary paid services; no AI calls
for basic retrieval; modular code; file storage separate from records; no large binaries in
PostgreSQL; backups; database security; no exposed keys; providers replaceable without a rewrite.
No free tier is described as unlimited unless its terms say so.

## 17. Long-term development objectives

Phased delivery, each phase built on working foundations:

0. Research and technical planning (approved blueprint).
1. Database foundation (testable question database with sample data).
2. Document ingestion (document-to-question-bank pipeline with admin verification).
3. Free examination engine (working past-paper generator).
4. Paper rendering (downloadable papers with preview, editing and watermark).
5. Premium AI engine (working AI similar-question generation).
6. Premium branding (customisable documents and templates).
7. Production readiness (performance, security, backups, monitoring, deployment).

Long term: many boards, qualifications, subjects, countries and institutions; millions of
questions; a full premium document designer (cover page, watermark and document designers with
reusable templates).

## 18. Non-negotiable product requirements

1. The structured, relational question bank is the foundation of the product.
2. The free past-paper engine is unlimited; its only export restriction is the watermark.
3. The free engine never invents questions and works without any AI provider.
4. AI generation is premium-only and enforced on the server.
5. AI-generated questions are stored separately, labelled as AI-generated, linked to their
   source question, and never presented as authentic past-paper questions.
6. The platform is board-agnostic; new boards are added as data, not code.
7. Syllabus versions are distinct; question validity is per syllabus version.
8. Nested question structure and context are preserved.
9. Mathematical and scientific content is preserved as structured content with assets.
10. No incorrectly extracted question is published automatically; uncertain records are reviewed.
11. Source provenance and licensing status are recorded for every document and question.
12. Papers never exceed the requested total marks without user approval.
13. Original documents live outside PostgreSQL; secrets never reach the client.
14. Ordinary users never reach administrative functionality.
15. This file is never modified after approval.
