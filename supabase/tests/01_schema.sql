-- Schema-level checks: RLS everywhere, FK indexes, key objects present.
begin;
\ir _helpers.sql

do $$
declare
  v_missing text;
begin
  -- RLS is enabled on every table in public
  select string_agg(c.relname, ', ') into v_missing
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity;
  assert v_missing is null, format('tables without RLS: %s', v_missing);

  -- every foreign key is covered by an index whose leading columns are the FK columns
  select string_agg(format('%s(%s)', c.conrelid::regclass, c.conname), ', ') into v_missing
  from pg_constraint c join pg_namespace n on n.oid = c.connamespace
  where c.contype = 'f' and n.nspname = 'public'
    and not exists (
      select 1 from pg_index i
      where i.indrelid = c.conrelid
        and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] @> c.conkey
        and (i.indkey::int2[])[0:cardinality(c.conkey) - 1] <@ c.conkey);
  assert v_missing is null, format('foreign keys without an index: %s', v_missing);

  -- every table in docs/database.md §3 exists
  select string_agg(t, ', ') into v_missing
  from unnest(array[
    'exam_boards', 'qualifications', 'subjects', 'syllabuses', 'syllabus_versions', 'syllabus_nodes',
    'learning_objectives', 'assessment_objectives', 'syllabus_node_lineage', 'exam_sessions', 'exam_papers',
    'source_documents', 'question_types', 'difficulty_levels', 'questions', 'question_parts', 'question_topics',
    'question_part_topics', 'question_syllabus_validity', 'question_learning_objectives',
    'question_assessment_objectives', 'question_assets', 'mark_schemes', 'answers', 'tags', 'question_tags',
    'profiles', 'user_roles', 'plans', 'plan_features', 'subscriptions', 'entitlement_overrides',
    'generated_papers', 'generated_paper_items', 'user_question_history', 'paper_renders', 'paper_templates',
    'user_assets', 'ai_generation_requests', 'ai_generated_questions', 'ai_provider_configs',
    'drive_connections', 'drive_folders', 'drive_watch_channels', 'ingestion_jobs', 'ingestion_events',
    'review_items', 'audit_log']) t
  where to_regclass('public.' || t) is null;
  assert v_missing is null, format('missing tables: %s', v_missing);

  assert to_regclass('public.ai_usage_monthly') is not null, 'ai_usage_monthly view missing';
  assert to_regprocedure('public.has_entitlement(uuid,text)') is not null, 'has_entitlement missing';
  assert to_regprocedure('public.entitlement_limit(uuid,text)') is not null, 'entitlement_limit missing';
  assert to_regprocedure('public.is_staff(public.staff_role[])') is not null, 'is_staff missing';

  -- the security-sensitive helpers are SECURITY DEFINER with a pinned search_path
  assert (select bool_and(p.prosecdef and p.proconfig is not null)
          from pg_proc p
          where p.oid in ('public.has_entitlement(uuid,text)'::regprocedure,
                          'public.entitlement_limit(uuid,text)'::regprocedure,
                          'public.is_staff(public.staff_role[])'::regprocedure)),
    'helpers must be security definer with search_path set';

  -- §4 key indexes
  select string_agg(i, ', ') into v_missing
  from unnest(array['questions_pool_idx', 'question_topics_node_question_idx', 'question_syllabus_validity_valid_idx',
                    'question_parts_question_sort_idx', 'question_parts_type_idx', 'syllabus_nodes_path_gist_idx',
                    'exam_papers_session_idx', 'exam_sessions_board_year_idx', 'questions_search_idx',
                    'questions_search_text_trgm_idx', 'questions_content_hash_idx', 'source_documents_sha256_key',
                    'source_documents_external_file_idx', 'generated_papers_user_created_idx',
                    'ai_generation_requests_user_created_idx', 'review_items_open_idx']) i
  where to_regclass('public.' || i) is null;
  assert v_missing is null, format('missing indexes: %s', v_missing);

  -- the view respects the caller's RLS
  assert (select 'security_invoker=true' = any (c.reloptions) from pg_class c where c.oid = 'public.ai_usage_monthly'::regclass),
    'ai_usage_monthly must be security_invoker';
end $$;

rollback;
