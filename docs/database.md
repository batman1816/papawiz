# Database design

Status: **Phase 0 proposal, awaiting owner approval.** SQL migrations are written in Phase 1
from this document. Target: Supabase PostgreSQL 15+, extensions `ltree`, `pg_trgm`,
`pg_jsonschema`, `pgmq`, `pg_cron`, `pgcrypto`.

Conventions: `uuid` primary keys (`gen_random_uuid()`), `created_at`/`updated_at timestamptz`,
`snake_case`, enums as Postgres enum types where the set is fixed by the platform and as lookup
tables where admins must be able to add values (question types, difficulty levels).

---

## 1. Changes from the conceptual diagram in the brief, and why

| Brief | Final design | Reason |
|---|---|---|
| Separate CHAPTERS, TOPICS, SUBTOPICS tables | One tree table **`syllabus_nodes`** (`parent_id`, `level`, `ltree` path) | Boards use 2, 3 or 4 levels and different names (unit, chapter, topic, strand, sub-topic). A tree handles all of them, and "everything under Algebra" is one indexed `path <@` query. The UI still shows chapter / topic / subtopic. |
| QUALIFICATIONS → SYLLABUSES only | `syllabuses` → **`syllabus_versions`** → nodes | Requirement that syllabus versions are distinguishable and question validity is per version. |
| TOPICS → QUESTIONS (one topic) | Many-to-many **`question_topics`** / **`question_part_topics`** with `is_primary` | A structured question often spans topics (1(a) algebra, 1(b) graphs). |
| QUESTIONS → QUESTION_PARTS | Kept, and parts form a **tree** (`parent_part_id`) | Supports 1(c)(ii). Marks live on parts; question total is the sum. |
| EXAM_BOARDS → EXAM_PAPERS | Board reached through `exam_papers.syllabus_version_id` and `exam_sessions.board_id` | Avoids two paths to the board that could disagree. |
| — | **`question_syllabus_validity`** | A 2019 question is only valid for the 2025 syllabus version if someone (or a mapping rule) says so. |
| — | **`answers`** separate from **`mark_schemes`** | MCQ keys / final answers are needed for AI validation and quick answer keys; mark schemes hold mark points and guidance. |
| QUESTIONS → AI_GENERATIONS | `ai_generation_requests` → **`ai_generated_questions`**, never in `questions` | AI content is stored separately and can never be mistaken for past-paper content. |
| — | `generated_paper_items` can point to a past question **or** an AI question | Premium users can add AI questions to a paper; a CHECK keeps exactly one reference. |
| — | Entitlements as data: `plans`, `plan_features`, `subscriptions`, `entitlement_overrides` | Payments can be added later without changing feature checks. |
| — | Ingestion, review queue and audit tables | Required by the ingestion and security sections of the plan. |

## 2. Entity relationship diagram

```mermaid
erDiagram
    EXAM_BOARDS ||--o{ QUALIFICATIONS : offers
    EXAM_BOARDS ||--o{ SYLLABUSES : publishes
    QUALIFICATIONS ||--o{ SYLLABUSES : contains
    SUBJECTS ||--o{ SYLLABUSES : "is subject of"
    SYLLABUSES ||--o{ SYLLABUS_VERSIONS : "has versions"
    SYLLABUS_VERSIONS ||--o{ SYLLABUS_NODES : "topic tree"
    SYLLABUS_NODES ||--o{ SYLLABUS_NODES : parent_of
    SYLLABUS_NODES ||--o{ LEARNING_OBJECTIVES : defines
    SYLLABUS_VERSIONS ||--o{ ASSESSMENT_OBJECTIVES : defines
    SYLLABUS_NODES ||--o{ SYLLABUS_NODE_LINEAGE : "maps across versions"

    EXAM_BOARDS ||--o{ EXAM_SESSIONS : holds
    EXAM_SESSIONS ||--o{ EXAM_PAPERS : "sat in"
    SYLLABUS_VERSIONS ||--o{ EXAM_PAPERS : "assessed by"
    EXAM_PAPERS ||--o{ SOURCE_DOCUMENTS : "QP, MS, ER, insert"

    EXAM_PAPERS ||--o{ QUESTIONS : contains
    SOURCE_DOCUMENTS ||--o{ QUESTIONS : provides
    QUESTIONS ||--|{ QUESTION_PARTS : "has parts"
    QUESTION_PARTS ||--o{ QUESTION_PARTS : "sub-part of"
    QUESTION_TYPES ||--o{ QUESTION_PARTS : types
    DIFFICULTY_LEVELS ||--o{ QUESTIONS : rates
    QUESTIONS ||--o{ QUESTION_TOPICS : "classified by"
    SYLLABUS_NODES ||--o{ QUESTION_TOPICS : classifies
    QUESTION_PARTS ||--o{ QUESTION_PART_TOPICS : "classified by"
    QUESTIONS ||--o{ QUESTION_SYLLABUS_VALIDITY : "valid for"
    SYLLABUS_VERSIONS ||--o{ QUESTION_SYLLABUS_VALIDITY : accepts
    QUESTIONS ||--o{ QUESTION_ASSETS : "images, diagrams"
    QUESTION_PARTS ||--o{ MARK_SCHEMES : "marked by"
    QUESTION_PARTS ||--o{ ANSWERS : "answered by"
    QUESTIONS ||--o{ QUESTION_TAGS : tagged
    TAGS ||--o{ QUESTION_TAGS : labels

    USERS ||--|| PROFILES : has
    USERS ||--o{ USER_ROLES : "admin roles"
    USERS ||--o{ SUBSCRIPTIONS : holds
    PLANS ||--o{ SUBSCRIPTIONS : "sold as"
    PLANS ||--o{ PLAN_FEATURES : grants
    USERS ||--o{ ENTITLEMENT_OVERRIDES : "granted"

    USERS ||--o{ GENERATED_PAPERS : creates
    GENERATED_PAPERS ||--o{ GENERATED_PAPER_ITEMS : contains
    QUESTIONS ||--o{ GENERATED_PAPER_ITEMS : "selected from"
    AI_GENERATED_QUESTIONS ||--o{ GENERATED_PAPER_ITEMS : "selected from"
    GENERATED_PAPERS ||--o{ PAPER_RENDERS : "rendered as"
    PAPER_TEMPLATES ||--o{ GENERATED_PAPERS : styles
    USERS ||--o{ PAPER_TEMPLATES : saves
    USERS ||--o{ USER_QUESTION_HISTORY : "has used"

    QUESTIONS ||--o{ AI_GENERATION_REQUESTS : "source for"
    USERS ||--o{ AI_GENERATION_REQUESTS : makes
    AI_GENERATION_REQUESTS ||--o{ AI_GENERATED_QUESTIONS : produces

    SOURCE_DOCUMENTS ||--o{ INGESTION_JOBS : "processed by"
    INGESTION_JOBS ||--o{ INGESTION_EVENTS : logs
    DRIVE_CONNECTIONS ||--o{ DRIVE_FOLDERS : watches
```

## 3. Tables

### 3.1 Academic structure (admin-managed)

**`exam_boards`**: `id`, `slug` UNIQUE, `name`, `short_name`, `country_code` (ISO 3166, nullable
for international), `website_url`, `is_active`, timestamps.

**`qualifications`**: `id`, `board_id` FK, `slug`, `name` (e.g. "IGCSE"), `level_label`,
`is_active`. UNIQUE (`board_id`, `slug`); UNIQUE (`id`, `board_id`) to support composite FKs.

**`subjects`**: `id`, `slug` UNIQUE, `name`. Board-independent ("Mathematics") so cross-board
search is possible.

**`syllabuses`**: `id`, `board_id`, `qualification_id`, `subject_id`, `code` (e.g. "0580"),
`title`, `is_active`. FK (`qualification_id`, `board_id`) → `qualifications(id, board_id)` so a
syllabus can't point to another board's qualification. UNIQUE (`board_id`, `qualification_id`, `code`).

**`syllabus_versions`**: `id`, `syllabus_id`, `version_label` (e.g. "2025–2027"),
`first_exam_year`, `last_exam_year`, `effective_from`, `effective_to`, `status`
(`draft|active|retired`), `syllabus_document_id` FK → `source_documents` (nullable).
UNIQUE (`syllabus_id`, `version_label`); CHECK `first_exam_year <= last_exam_year`.

**`syllabus_nodes`**: `id`, `syllabus_version_id`, `parent_id` (self, nullable), `level`
(`chapter|topic|subtopic|objective_group`), `code` (e.g. "C2.5"), `title`, `sort_order`,
`path ltree`. FK (`parent_id`, `syllabus_version_id`) → (`id`, `syllabus_version_id`) keeps a tree
inside one version. Trigger maintains `path`.

**`learning_objectives`**: `id`, `syllabus_node_id`, `code`, `statement`, `sort_order`.

**`assessment_objectives`**: `id`, `syllabus_version_id`, `code` ("AO1"), `description`,
`weighting_percent`.

**`syllabus_node_lineage`**: `from_node_id`, `to_node_id`, `relation`
(`same|split|merged|moved`). Lets questions from an old version be proposed for the new one.

### 3.2 Papers and sources

**`exam_sessions`**: `id`, `board_id`, `year`, `series` (free text, e.g. "May/June"),
`month`. UNIQUE (`board_id`, `year`, `series`).

**`exam_papers`**: `id`, `syllabus_version_id`, `session_id`, `paper_number` ("4"),
`variant` ("2", nullable), `component_code` ("42"), `tier` (nullable: core/extended,
foundation/higher), `title`, `duration_minutes`, `total_marks`.
UNIQUE (`syllabus_version_id`, `session_id`, `paper_number`, `variant`) NULLS NOT DISTINCT.

**`source_documents`**: `id`, `kind` (`question_paper|mark_scheme|examiner_report|insert|
syllabus|grade_thresholds|other`), `exam_paper_id` (nullable until classified),
`storage_provider` (`gdrive`), `external_file_id` (Drive file ID), `external_folder_id`,
`file_name`, `mime_type`, `size_bytes`, `page_count`, `sha256` **UNIQUE** (duplicate document
detection), `licence_status` (`unknown|permitted|licensed|restricted|withdrawn`),
`rights_holder`, `licence_notes`, `provenance` JSONB (where/when/how obtained, URL),
`ingestion_status`, `uploaded_by`, timestamps.

### 3.3 Question bank

**`question_types`** (lookup): `id`, `slug`, `name`, `description`, `is_active`. Seeds:
multiple_choice, short_answer, structured, essay, calculation, data_response, diagram_based.

**`difficulty_levels`** (lookup): `id`, `slug`, `name`, `rank` (1 = easiest). Seeds: easy,
medium, hard.

**`questions`**: one top-level numbered question (the unit the engine selects).
- `id`, `exam_paper_id` FK, `source_document_id` FK, `syllabus_version_id` FK (version it was set
  under), `question_number` ("1"), `sort_order`
- `stem` JSONB (shared context before the parts, in the content format of §5)
- `total_marks` (kept equal to the sum of part marks by trigger)
- `primary_type_id` FK, `difficulty_level_id` FK, `difficulty_score` numeric(4,3),
  `difficulty_source` (`admin|heuristic|statistics|extraction`)
- `page_start`, `page_end`
- `status` (`draft|needs_review|approved|rejected|retired`)
- `licence_status` (copied from the document, editable), `provenance` JSONB
- `content_hash` (normalised text hash for duplicate detection), `duplicate_of_id` (self)
- `extraction_confidence` numeric, `verified_by`, `verified_at`
- `search` tsvector (generated from stem + parts text)
- CHECK `status <> 'approved' OR (verified_at IS NOT NULL AND licence_status IN ('permitted','licensed'))`
  so nothing unverified or unlicensed can be approved.

**`question_parts`**: `id`, `question_id`, `parent_part_id` (self, same question enforced by
composite FK), `label` ("c", "ii"), `display_label` ("1(c)(ii)"), `depth`, `sort_order`,
`content` JSONB, `marks` (≥ 0, nullable for pure container parts), `type_id`,
`difficulty_level_id` (optional override), `answer_space` JSONB (lines, box, grid, graph paper),
`page_number`, `selectable_alone` boolean default false (a part may be offered without its
siblings only if an admin confirms it makes sense alone). Every question has ≥ 1 part.

**`question_topics`**: (`question_id`, `syllabus_node_id`) PK, `is_primary`, `confidence`,
`source` (`admin|classifier`). Maintained as the union of part topics plus any manual entries;
this is what the engine filters on.

**`question_part_topics`**: (`part_id`, `syllabus_node_id`) PK, `is_primary`, `confidence`, `source`.

**`question_syllabus_validity`**: (`question_id`, `syllabus_version_id`) PK, `status`
(`valid|invalid|unverified`), `decided_by`, `decided_at`. A row for the version it was set
under is created automatically as `valid`.

**`question_learning_objectives`** (`question_id`, `learning_objective_id`) and
**`question_assessment_objectives`** (`question_id`, `assessment_objective_id`).

**`question_assets`**: `id`, `question_id`, `part_id` (nullable), `kind`
(`diagram|graph|image|table_image|page_crop`), `storage_provider`, `storage_path`, `mime_type`,
`width`, `height`, `alt_text`, `source_document_id`, `page_number`, `bbox` (x0, y0, x1, y1 in
PDF points), `sha256`.

**`mark_schemes`**: `id`, `question_id`, `part_id`, `source_document_id`, `page_number`,
`content` JSONB, `marks`, `mark_points` JSONB (e.g. M1/A1/B1 with descriptions), `guidance`,
`status`.

**`answers`**: `id`, `part_id`, `answer_type` (`mcq_key|final_value|expression|model_answer`),
`content` JSONB, `value_text` (normalised, e.g. "x = 3"), `source` (`mark_scheme|admin`).

**`tags`** (`id`, `slug`, `name`) and **`question_tags`** (`question_id`, `tag_id`).

### 3.4 Users, roles and entitlements

**`profiles`**: `id` = `auth.users.id`, `display_name`, `institution`, `country_code`, timestamps.
Created by trigger on sign-up.

**`user_roles`**: (`user_id`, `role`) PK, `role` in (`admin`, `content_editor`, `reviewer`).
Ordinary users have no row. `is_staff(role)` is a `SECURITY DEFINER` SQL function used by RLS.

**`plans`**: `id`, `slug` (`free`, `premium_monthly`, `premium_yearly`, `institution`), `name`, `is_active`.

**`plan_features`**: (`plan_id`, `feature_key`) PK, `limit_value` (nullable = no numeric limit).
Feature keys: `pdf.no_platform_watermark`, `pdf.custom_watermark`, `pdf.custom_branding`,
`templates.save`, `ai.generate`, `ai.answers`, `ai.mark_schemes`, `ai.monthly_credits`.
The free plan has **no** limit rows for paper generation: there is nothing to count.

**`subscriptions`**: `id`, `user_id`, `plan_id`, `status`
(`trialing|active|past_due|canceled|expired`), `current_period_start`, `current_period_end`,
`provider` (`manual` now; `stripe`/other later), `provider_ref`, timestamps. Written only by the
server (service role) or admins.

**`entitlement_overrides`**: `id`, `user_id`, `feature_key`, `granted` boolean, `limit_value`,
`expires_at`, `reason`, `granted_by`.

**`has_entitlement(user_id, feature_key) → boolean`** and
**`entitlement_limit(user_id, feature_key) → int`**: SQL functions used by the API and by RLS.

### 3.5 Generated papers and templates

**`generated_papers`**: `id`, `user_id`, `title`, `syllabus_version_id`, `request` JSONB (the
full generator configuration), `seed` bigint, `engine_version`, `target_marks`, `total_marks`,
`duration_minutes`, `instructions` JSONB, `template_id` FK (nullable), `status`
(`draft|final|archived`), `shortfall` JSONB (what could not be met and why), timestamps.

**`generated_paper_items`**: `id`, `paper_id`, `position`, `section_label`, `question_id`
(nullable), `ai_question_id` (nullable), `included_part_ids` uuid[] (null = whole question),
`marks`, `locked` boolean (kept on regeneration).
CHECK `num_nonnulls(question_id, ai_question_id) = 1`;
UNIQUE (`paper_id`, `question_id`) and UNIQUE (`paper_id`, `ai_question_id`) → no duplicates.

**`user_question_history`**: (`user_id`, `question_id`) PK, `first_used_at`, `last_used_at`,
`times_used`. Updated when a paper is finalised or downloaded.

**`paper_renders`**: `id`, `paper_id`, `status`, `watermark_policy` JSONB (decided by the server),
`template_snapshot` JSONB, `storage_path`, `page_count`, `error`, timestamps.

**`paper_templates`**: `id`, `owner_user_id` (null = system template), `name`, `settings` JSONB
(cover, header, footer, typography, margins, colours, watermark), `schema_version`, timestamps.

**`user_assets`**: `id`, `user_id`, `kind` (`logo|watermark_image`), `storage_path`, `mime_type`,
`width`, `height`.

### 3.6 Premium AI

**`ai_generation_requests`**: `id`, `user_id`, `source_question_id`, `source_part_ids`,
`options` JSONB, `status` (`queued|running|succeeded|failed|rejected`), `provider`, `model`,
`prompt_version`, `input_tokens`, `output_tokens`, `cost_usd` numeric(10,5), `credits_charged`,
`latency_ms`, `error`, timestamps.

**`ai_generated_questions`**: `id`, `request_id`, `user_id`, `source_question_id`, `content`
JSONB (stem + parts, same content format), `total_marks`, `difficulty_relation`
(`same|easier|harder`), `answers` JSONB, `worked_solution` JSONB, `mark_scheme` JSONB,
`validation_status` (`passed|failed|unverifiable|flagged`), `validation_report` JSONB,
`user_status` (`draft|accepted|discarded`), `origin` constant `'ai'`, timestamps.

**`ai_provider_configs`** (admin): `id`, `name`, `provider`, `model`, `purpose`
(`generate|validate|classify`), `is_active`, `input_price_per_mtok`, `output_price_per_mtok`.
API keys are **not** stored here; they live in server environment variables / Supabase Vault.

**`ai_usage_monthly`** (view): credits and cost per user per month from
`ai_generation_requests`.

### 3.7 Ingestion

**`drive_connections`**: `id`, `label`, `auth_type` (`oauth_user|service_account`),
`token_secret_id` (reference to Supabase Vault; never the token itself), `status`, `created_by`.

**`drive_folders`**: `id`, `connection_id`, `folder_id`, `purpose`
(`question_papers|mark_schemes|examiner_reports|resources|inbox`), `default_hints` JSONB
(board/syllabus defaults), `is_active`.

**`drive_watch_channels`**: `id`, `connection_id`, `channel_id`, `resource_id`, `expires_at`,
`page_token`, `status`.

**`ingestion_jobs`**: `id`, `source_document_id`, `stage`, `status`
(`queued|running|succeeded|failed|needs_review`), `attempts`, `started_at`, `finished_at`, `error`.

**`ingestion_events`**: `id`, `job_id`, `level` (`info|warn|error`), `stage`, `message`,
`data` JSONB, `created_at`. This is the ingestion log.

**`review_items`**: `id`, `entity_type`, `entity_id`, `reason` (e.g. `low_confidence_boundary`,
`missing_marks`, `unmatched_mark_scheme`, `possible_duplicate`, `classification_uncertain`),
`confidence`, `details` JSONB, `status` (`open|resolved|dismissed`), `assigned_to`,
`resolved_by`, `resolved_at`.

### 3.8 Audit

**`audit_log`**: `id`, `actor_id`, `action` (`insert|update|delete|approve|reject|grant`),
`table_name`, `row_id`, `before` JSONB, `after` JSONB, `created_at`. Filled by triggers on
admin-managed tables. Append-only (no update/delete policies, not even for admins).

## 4. Key indexes

| Index | Serves |
|---|---|
| `questions (syllabus_version_id, status, difficulty_level_id) WHERE status = 'approved'` | engine candidate pool |
| `question_topics (syllabus_node_id, question_id)` | topic filter |
| `question_syllabus_validity (syllabus_version_id, question_id) WHERE status = 'valid'` | version validity |
| `question_parts (question_id, sort_order)`, `question_parts (type_id)` | assembling and type filter |
| `syllabus_nodes USING gist (path)` | "all topics under chapter X" |
| `exam_papers (session_id)`, `exam_sessions (board_id, year)` | year / session filters |
| `questions USING gin (search)` and `gin (… gin_trgm_ops)` on display text | admin and question search |
| `questions (content_hash)` | duplicate detection |
| `source_documents (sha256)` UNIQUE, `(external_file_id)` | duplicate documents, Drive sync |
| `generated_papers (user_id, created_at DESC)` | paper history |
| `user_question_history` PK (`user_id`, `question_id`) | exclude previously used |
| `ai_generation_requests (user_id, created_at)` | usage metering |
| `review_items (status, reason) WHERE status = 'open'` | review queue |

Every foreign key column gets an index (Postgres does not create them automatically).

## 5. Question content format (JSONB)

Content is a list of blocks, validated by a JSON Schema (`pg_jsonschema` CHECK in the database,
Zod in TypeScript, Pydantic in Python), versioned with `"v": 1`.

```json
{
  "v": 1,
  "blocks": [
    { "type": "paragraph", "inlines": [
      { "type": "text", "text": "Solve " },
      { "type": "math", "tex": "\\frac{2x+1}{3} = x - 4" },
      { "type": "text", "text": "." }
    ]},
    { "type": "math_block", "tex": "\\int_0^1 x^2\\,dx" },
    { "type": "chem", "tex": "\\ce{2H2 + O2 -> 2H2O}" },
    { "type": "image", "asset_id": "…", "width_mm": 80, "alt": "Circuit with two resistors" },
    { "type": "table", "header": [["x", "y"]], "rows": [[["1"], ["3"]]] },
    { "type": "options", "items": [ { "label": "A", "blocks": [] } ] },
    { "type": "answer_space", "kind": "lines", "lines": 4 }
  ]
}
```

- Maths is LaTeX rendered with KaTeX; chemistry with KaTeX `mhchem`.
- Diagrams, graphs, circuits and geometric figures are **cropped images** from the original page
  (`question_assets`), preserving the original exactly.
- Plain text for search is generated from the blocks.

## 6. Data integrity rules

1. A syllabus's qualification belongs to the same board (composite FK).
2. Syllabus nodes and their parent belong to the same syllabus version (composite FK).
3. Question parts and their parent part belong to the same question (composite FK).
4. `questions.total_marks` = sum of part marks (trigger); `generated_papers.total_marks` = sum of
   item marks (trigger).
5. An `approved` question must be verified and have `licence_status` in (`permitted`,`licensed`).
6. A generated paper item references exactly one of a past question or an AI question; no
   duplicates within a paper.
7. AI-generated content can only live in `ai_generated_questions`.
8. `source_documents.sha256` is unique.
9. Deleting is soft for questions (`status = retired`) once used in any generated paper, so
   paper history never breaks; hard delete only for never-used drafts, by admins.
10. `audit_log` is append-only.

## 7. Row Level Security summary

| Tables | Anonymous | Signed-in user | Staff |
|---|---|---|---|
| Boards, qualifications, subjects, syllabuses, versions, nodes, objectives, sessions, question types, difficulty levels | read active rows | read active rows | full (by role) |
| Questions, parts, assets, mark schemes, answers | **no direct access** | **no direct access** | read/write by role |
| `generated_papers`, items, renders, history | — | own rows only | read |
| `paper_templates`, `user_assets` | system templates read | own rows; insert/update only if `has_entitlement(auth.uid(), 'templates.save')` | full |
| `ai_generation_requests`, `ai_generated_questions` | — | read own; **no insert** (server only) | read |
| `profiles` | — | own row | read |
| `subscriptions`, `plan_features`, `entitlement_overrides` | — | read own | admins write |
| `user_roles`, ingestion, review, drive, `ai_provider_configs`, `audit_log` | — | — | by role |

Why no direct client access to question content: the question bank is the product's main asset.
Users get questions through server API routes (paper generation, question browsing with
pagination and rate limits) rather than a table they can download wholesale. This also keeps
licensing rules in one place.

## 8. Backups

- Supabase Pro daily backups (7 days); Point-in-Time Recovery as a paid add-on if needed.
- Weekly `pg_dump` from a scheduled job to separate storage (e.g. Google Drive or R2) so a copy
  exists outside Supabase.
- Original documents are already in Drive; derived assets can be regenerated from them.

## 9. Implementation notes (Phase 1)

The migrations in `supabase/migrations/` implement this document. Deviations and decisions
made while writing them:

- **Supabase-only extensions are optional.** `pg_jsonschema`, `pgmq` and `pg_cron` are created in
  a guarded migration that logs a NOTICE and continues when they are missing (plain local
  Postgres). Skipped locally: the JSON Schema CHECKs on question content (added only when
  `pg_jsonschema` exists; a structural CHECK `is_valid_content()` — object, `v = 1`, `blocks`
  array — always applies), the `pgmq` queues `ingestion`, `render`, `ai_generation`, and
  `pg_cron` (no jobs are scheduled yet).
- **Search:** generated columns cannot read other tables, so `questions.search_text` (stem +
  parts plain text) is kept by trigger and `search` is a generated tsvector over it; the trigram
  index is on `search_text`.
- **Derived values are not writable:** `questions.total_marks`, `generated_papers.total_marks`
  and `generated_paper_items.marks` are always recomputed by triggers (item marks = whole
  question total, or the included parts plus their sub-parts). Items can only reference
  approved questions, included parts must belong to the question, and AI questions only go into
  their owner's papers. `(paper_id, position)` is unique and deferrable so reorders work.
- **Extra integrity:** questions FK `(exam_paper_id, syllabus_version_id)` → `exam_papers` so a
  question's paper is from the version it was set under; a trigger requires an exam paper's
  session and syllabus to be on the same board; "every question has ≥ 1 part" is a deferred
  constraint trigger; syllabus node moves that would create a cycle are refused.
- **Rule 7** is enforced by `questions.source_document_id NOT NULL`, a CHECK that
  `provenance.origin` is not `ai`, `ai_generated_questions.origin = 'ai'`, and a composite FK
  `(request_id, user_id)` so an AI question belongs to the requesting user.
- **Rule 9:** a BEFORE DELETE trigger allows hard delete only for drafts never used in a paper or
  history; the delete policy on `questions` is admin-only.
- **`question_topics.derived_from_parts`** (new column) marks rows copied from
  `question_part_topics` by trigger, so manual rows are never removed by the sync.
- **Uniques added:** `syllabus_nodes (syllabus_version_id, code)`, `difficulty_levels.rank`,
  `question_parts (question_id, parent_part_id, label)` NULLS NOT DISTINCT and
  `(question_id, display_label)`, `questions (exam_paper_id, question_number)`,
  `drive_folders (connection_id, folder_id)`, `subscriptions (provider, provider_ref)`.
- **Audit:** `audit_log.id` is a `bigint` identity (keeps order within a transaction);
  `row_id` is null for tables with composite keys (the key is in `before`/`after`). Actions:
  `approve`/`reject` when `status` changes to those values, `grant` for inserts into
  `user_roles`, `entitlement_overrides`, `subscriptions`. Updates that only touch `updated_at`
  are not logged. Append-only is enforced by triggers (even for superusers) plus revoked
  privileges.
- **Entitlements:** `is_staff(roles[] default null)` — null means any staff role; `admin` counts
  for every role. `has_entitlement`: the newest unexpired override decides (`granted = false`
  is an explicit revoke); otherwise any plan the user is on lists the feature. Plans = live
  subscriptions (`trialing`/`active`, inside the period, plan active) plus the `free` plan for
  everyone. Signed-in users can only check themselves. `entitlement_limit` returns 0 when not
  entitled and null when entitled without a numeric limit.
- **RLS details beyond §7:** "active" means `is_active` for boards, qualifications, syllabuses,
  question types; `status <> 'draft'` for syllabus versions (nodes, objectives and exam papers
  follow their version). `exam_papers` metadata (year, paper, variant) is readable by everyone
  for the source filters. `plans`/`plan_features` are readable by any signed-in user (the plan
  catalogue). `paper_renders` are read-only for owners (the server decides the watermark).
  Content editors write content; reviewers update `questions`, `mark_schemes`,
  `question_syllabus_validity`, `review_items`; Drive and AI provider config are admin-only;
  `audit_log` is admin-read-only.
- **Tests:** pgTAP is not used. `supabase/tests/run.sh` (`npm run test:db`) starts a throwaway
  PostgreSQL 16 cluster, applies `supabase/tests/00_supabase_shim.sql` (local stand-in for
  Supabase's `auth` schema, `auth.uid()`, API roles and default grants), the migrations and
  `supabase/seed/seed.sql`, then runs the plain-SQL test files. The seed is produced by
  `supabase/seed/generate_seed.mjs`; all sample questions are original, written for testing.

## 10. Production layer (migrations 016–021, live since 2026-12-20)

- **016** adds licence status `owner_authorised` (decision D-112); approved questions may come
  from such documents.
- **017** the app's API, as `SECURITY DEFINER` functions that check the caller themselves:
  - public: `catalog()`, `syllabus_tree(version)`, `syllabus_sources(version)`, `public_stats()`,
    `send_contact_message(...)`;
  - signed-in: `engine_pool(version, years, paper_numbers)` (the engine's candidate pool),
    `save_paper(paper, payload)`, `paper_render_data(paper)` (owner only), `record_question_usage`,
    `my_account()`, `request_premium(...)`, `cancel_premium_request(...)`, `claim_admin(code)`;
  - staff: `admin_overview()`, `admin_list_users(...)`, `admin_grant_premium(...)`,
    `admin_decide_premium_request(...)`; content editors: `ingest_paper`, `ingest_syllabus_tree`,
    `ingest_question_topics` (bulk loaders used by the import and topic scripts).
  - New tables: `premium_requests`, `contact_messages`, `app_settings` (`billing.prices`,
    `billing.payment`, `site.notice`; rows with `is_public` are readable by everyone),
    `admin_claim_codes` (hashed one-time code). `handle_new_user` creates the profile row; the app
    copies the display name at `/auth/callback`.
  - Storage: public bucket `question-assets` (question crops, `qa/<uuid>.pdf`, staff write);
    private bucket `user-assets` (`<user id>/...`, owner read/delete).
- **018** reference data: boards, qualifications, subjects, 63 syllabuses with versions
  (generated by `supabase/reference/build_reference_sql.py`).
- **019** `user-assets` uploads need `pdf.custom_branding`; `answers_default_content` trigger
  builds structured content from a bare answer value.
- **020** pins `search_path` on helper functions; trigger functions are not callable through the
  API.
- **021** `user_plan_ids` and `entitlement_limit` are not callable through the API;
  `has_entitlement` only by signed-in users (all RLS policies that use it are `to authenticated`).

Remaining Supabase advisor warnings are the intended public and signed-in RPCs above, plus
"leaked password protection", which the owner turns on in the dashboard.
- **022** drops the unused trigram index (free-tier budget).
- **023** free premium from admins: `premium_invites` (email, days or null = lifetime, label);
  `admin_invite_premium(emails[], days, label, note)` grants confirmed accounts now and invites the
  rest; invites are claimed by trigger `zz_claim_premium_invites` on `auth.users` only once the
  email is confirmed. `admin_grant_premium(user, days|null, note, label)`, `admin_revoke_premium`,
  `admin_revoke_invite`, `admin_list_grants`; `subscriptions.grant_label`; lifetime = active
  subscription with no end date. UI: `/admin/free-premium` and `/admin/users`.
