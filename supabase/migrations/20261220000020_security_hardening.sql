-- Security advisor follow-ups (Supabase database linter, 2026-12-20).

-- 0011 function_search_path_mutable: pin the search path of helper functions.
alter function public.set_updated_at() set search_path = public, pg_temp;
alter function public.audit_log_is_append_only() set search_path = public, pg_temp;
alter function public.is_valid_content(jsonb) set search_path = public, extensions, pg_temp;
alter function public.content_plain_text(jsonb) set search_path = public, extensions, pg_temp;
alter function public.question_content_json_schema() set search_path = public, extensions, pg_temp;

-- 0028/0029: trigger functions are SECURITY DEFINER but are never meant to be called through
-- the API. Triggers still fire without EXECUTE (it is only checked when a trigger is created).
do $$
declare
  f text;
begin
  foreach f in array array[
    'public.audit_row_change()', 'public.exam_papers_check_board()', 'public.generated_paper_items_derive()',
    'public.generated_paper_items_touch_paper()', 'public.generated_papers_derive()', 'public.handle_new_user()',
    'public.question_part_topics_sync()', 'public.question_parts_touch_question()',
    'public.questions_add_own_validity()', 'public.questions_check_has_parts()', 'public.questions_derive()',
    'public.questions_guard_delete()', 'public.answers_default_content()'
  ] loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- Helpers used by RLS policies (is_staff, has_entitlement, entitlement_limit, user_plan_ids) stay
-- executable: policies call them as the querying role. Each one only answers for the caller
-- unless the caller is staff. The catalogue RPCs (catalog, public_stats, syllabus_tree,
-- syllabus_sources) and send_contact_message are public on purpose.
