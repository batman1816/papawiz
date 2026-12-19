-- Enum types (sets fixed by the platform) and small helper functions used by CHECKs/triggers.
-- Sets admins must be able to extend (question types, difficulty levels) are lookup tables.

create type public.syllabus_version_status as enum ('draft', 'active', 'retired');
create type public.syllabus_node_level     as enum ('chapter', 'topic', 'subtopic', 'objective_group');
create type public.node_lineage_relation   as enum ('same', 'split', 'merged', 'moved');

create type public.source_document_kind as enum (
  'question_paper', 'mark_scheme', 'examiner_report', 'insert', 'syllabus', 'grade_thresholds', 'other');
create type public.storage_provider  as enum ('gdrive', 'supabase');
create type public.licence_status    as enum ('unknown', 'permitted', 'licensed', 'restricted', 'withdrawn');
create type public.document_ingestion_status as enum (
  'pending', 'queued', 'processing', 'processed', 'needs_review', 'failed', 'skipped');

create type public.question_status   as enum ('draft', 'needs_review', 'approved', 'rejected', 'retired');
create type public.difficulty_source as enum ('admin', 'heuristic', 'statistics', 'extraction');
create type public.topic_source      as enum ('admin', 'classifier');
create type public.validity_status   as enum ('valid', 'invalid', 'unverified');
create type public.asset_kind        as enum ('diagram', 'graph', 'image', 'table_image', 'page_crop');
create type public.answer_type       as enum ('mcq_key', 'final_value', 'expression', 'model_answer');
create type public.answer_source     as enum ('mark_scheme', 'admin');

create type public.staff_role          as enum ('admin', 'content_editor', 'reviewer');
create type public.subscription_status as enum ('trialing', 'active', 'past_due', 'canceled', 'expired');

create type public.generated_paper_status as enum ('draft', 'final', 'archived');
create type public.render_status          as enum ('queued', 'running', 'succeeded', 'failed');
create type public.user_asset_kind        as enum ('logo', 'watermark_image');

create type public.ai_request_status      as enum ('queued', 'running', 'succeeded', 'failed', 'rejected');
create type public.ai_difficulty_relation as enum ('same', 'easier', 'harder');
create type public.ai_validation_status   as enum ('passed', 'failed', 'unverifiable', 'flagged');
create type public.ai_user_status         as enum ('draft', 'accepted', 'discarded');
create type public.ai_purpose             as enum ('generate', 'validate', 'classify');

create type public.drive_auth_type    as enum ('oauth_user', 'service_account');
create type public.drive_folder_purpose as enum (
  'question_papers', 'mark_schemes', 'examiner_reports', 'resources', 'inbox');
create type public.job_status    as enum ('queued', 'running', 'succeeded', 'failed', 'needs_review');
create type public.log_level     as enum ('info', 'warn', 'error');
create type public.review_status as enum ('open', 'resolved', 'dismissed');
create type public.audit_action  as enum ('insert', 'update', 'delete', 'approve', 'reject', 'grant');

-- updated_at maintenance (attached to every table with an updated_at column in a later migration)
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end
$$;

-- Minimal structural check of the question content format (docs/database.md §5).
-- Always enforced; the full JSON Schema is added on top when pg_jsonschema is installed.
create or replace function public.is_valid_content(doc jsonb)
returns boolean
language sql
immutable
parallel safe
as $$
  select coalesce(
           jsonb_typeof(doc) = 'object'
           and doc ->> 'v' = '1'
           and jsonb_typeof(doc -> 'blocks') = 'array',
           false)
$$;

-- Plain text of a content document (text inlines + LaTeX sources), for search.
create or replace function public.content_plain_text(doc jsonb)
returns text
language sql
immutable
parallel safe
as $$
  select coalesce(string_agg(coalesce(b ->> 'text', b ->> 'tex'), ' '), '')
  from jsonb_path_query(
         coalesce(doc, '{}'::jsonb),
         'strict $.** ? (@.type == "text" || @.type == "math" || @.type == "math_block" || @.type == "chem")'
       ) as b
$$;
