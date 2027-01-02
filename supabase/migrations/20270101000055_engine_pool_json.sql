-- The candidate questions of a syllabus in one answer. engine_pool() returns rows, and the API hands out 1,000 rows at most, so
-- bigger syllabuses had to run the slow query once per page. The site keeps the answer for everybody (src/features/generator/data.ts);
-- what one student has used already is asked for separately. Undo: supabase/undo/20270101000055_engine_pool_json.sql
create function public.engine_pool_json(p_version uuid)
returns jsonb language sql stable security invoker set search_path to 'public', 'pg_temp'
as $function$
  select coalesce(jsonb_agg(to_jsonb(e) - 'recently_used' order by e.question_id), '[]'::jsonb) from public.engine_pool(p_version) e
$function$;
revoke all on function public.engine_pool_json(uuid) from public, anon, authenticated;
grant execute on function public.engine_pool_json(uuid) to authenticated;
