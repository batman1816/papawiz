-- Premium AI, step 1: cached worked solutions, credit-checked requests, safe question source.
-- Shapes: ai_solutions.content = {"v":1,"steps":[{"part":"a(i)"|null,"text":"..."}],"final":[{"part":..,"text":..}],"notes":"..."}
-- API keys are never stored here (server env). Everything below is callable only by signed-in users;
-- premium and credit rules are enforced inside the functions, not in the app.

create or replace function public.content_text(p jsonb)
returns text
language sql
immutable
set search_path to 'public', 'pg_temp'
as $$
  select coalesce(string_agg(t, E'\n'), '')
  from (
    select (select string_agg(i ->> 'text', '') from jsonb_array_elements(
              case when jsonb_typeof(b -> 'inlines') = 'array' then b -> 'inlines' else '[]'::jsonb end) i) as t
    from jsonb_array_elements(case when jsonb_typeof(p -> 'blocks') = 'array' then p -> 'blocks' else '[]'::jsonb end) b
  ) s
  where t is not null
$$;

create table public.ai_solutions (
  id             uuid primary key default gen_random_uuid(),
  question_id    uuid not null references public.questions (id) on delete cascade,
  prompt_version text not null,
  content        jsonb not null check (jsonb_typeof(content) = 'object' and jsonb_typeof(content -> 'steps') = 'array'),
  provider       text,
  model          text,
  request_id     uuid references public.ai_generation_requests (id) on delete set null,
  created_by     uuid references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  constraint ai_solutions_question_prompt_key unique (question_id, prompt_version)
);
create index ai_solutions_request_idx on public.ai_solutions (request_id);
create index ai_solutions_created_by_idx on public.ai_solutions (created_by);

alter table public.ai_solutions enable row level security;
create policy staff_read on public.ai_solutions for select to authenticated using (public.is_staff());
create policy entitled_read on public.ai_solutions for select to authenticated using (public.has_entitlement(auth.uid(), 'ai.answers'));
-- no insert/update/delete policies: writes go through ai_save_solution

-- The text of one approved question, its parts and its mark scheme, for building an AI prompt.
create or replace function public.ai_source_question(p_question uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v      jsonb;
  v_text text;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if not (public.is_staff() or public.has_entitlement(auth.uid(), 'ai.generate') or public.has_entitlement(auth.uid(), 'ai.answers')) then
    raise exception 'this is a premium feature' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'question_id', q.id, 'total_marks', q.total_marks, 'number', q.question_number,
    'subject', su.name, 'syllabus_code', sy.code, 'qualification', qu.name, 'board', eb.short_name,
    'stem', public.content_text(q.stem),
    'parts', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'label', p.display_label, 'depth', p.depth,
                                          'marks', p.marks, 'text', public.content_text(p.content))
                       order by p.sort_order)
      from public.question_parts p where p.question_id = q.id), '[]'::jsonb),
    'mark_scheme', coalesce((
      select jsonb_agg(jsonb_build_object('part_id', m.part_id, 'marks', m.marks, 'text', public.content_text(m.content))
                       order by m.page_number nulls last, m.created_at)
      from public.mark_schemes m where m.question_id = q.id), '[]'::jsonb))
  into v
  from public.questions q
  join public.syllabus_versions sv on sv.id = q.syllabus_version_id
  join public.syllabuses sy on sy.id = sv.syllabus_id
  join public.subjects su on su.id = sy.subject_id
  join public.qualifications qu on qu.id = sy.qualification_id
  join public.exam_boards eb on eb.id = sy.board_id
  where q.id = p_question and q.status = 'approved';

  if v is null then
    raise exception 'question not found' using errcode = 'P0002';
  end if;

  -- Extracted text has no pictures. Anything that points at a figure cannot be solved or remade from text alone.
  v_text := lower(coalesce(v ->> 'stem', '') || ' ' ||
                  (select coalesce(string_agg(x ->> 'text', ' '), '') from jsonb_array_elements(v -> 'parts') x));
  return v || jsonb_build_object('has_figure',
    v_text ~ 'diagram|fig\.|figure|graph|shown|sketch|photograph|not to scale|axes|grid|circuit|table|chart|shaded|curve|histogram|map');
end
$function$;

-- Start an AI request: premium check, monthly credit check and the audit row, in one step.
create or replace function public.ai_begin_request(p_source uuid, p_kind text, p_options jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid     uuid := auth.uid();
  v_staff   boolean;
  v_feature text;
  v_limit   int;
  v_used    int;
  v_id      uuid;
begin
  if v_uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if p_kind not in ('solution', 'generate') then
    raise exception 'unknown request kind' using errcode = '22023';
  end if;
  v_staff := public.is_staff();
  v_feature := case p_kind when 'solution' then 'ai.answers' else 'ai.generate' end;
  if not (v_staff or public.has_entitlement(v_uid, v_feature)) then
    raise exception 'this is a premium feature' using errcode = '42501';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('ai:' || v_uid::text, 0));
  v_limit := public.entitlement_limit(v_uid, 'ai.monthly_credits');
  select coalesce(sum(credits_charged), 0) into v_used
  from public.ai_generation_requests
  where user_id = v_uid and status <> 'rejected' and created_at >= date_trunc('month', now());
  if not v_staff and v_limit is not null and v_used + 1 > v_limit then
    raise exception 'you have used all your AI credits for this month' using errcode = '53400';
  end if;

  insert into public.ai_generation_requests (user_id, source_question_id, options, status, credits_charged)
  values (v_uid, p_source, coalesce(p_options, '{}'::jsonb) || jsonb_build_object('kind', p_kind), 'running',
          case when v_staff then 0 else 1 end)
  returning id into v_id;

  return jsonb_build_object('request_id', v_id,
    'credits_left', case when v_limit is null then null
                         else greatest(v_limit - v_used - case when v_staff then 0 else 1 end, 0) end);
end
$function$;

-- Close a request. A failed request gives its credit back.
create or replace function public.ai_finish_request(
  p_request uuid, p_ok boolean, p_provider text, p_model text,
  p_input int, p_output int, p_latency int, p_error text default null)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  update public.ai_generation_requests set
    status = (case when p_ok then 'succeeded' else 'failed' end)::public.ai_request_status,
    provider = left(p_provider, 80), model = left(p_model, 120),
    input_tokens = greatest(p_input, 0), output_tokens = greatest(p_output, 0), latency_ms = greatest(p_latency, 0),
    error = left(p_error, 500),
    credits_charged = case when p_ok then credits_charged else 0 end,
    updated_at = now()
  where id = p_request and user_id = auth.uid() and status = 'running';
end
$function$;

-- Store a worked solution so every later paper reuses it (one AI call per question, ever).
create or replace function public.ai_save_solution(p_question uuid, p_prompt_version text, p_content jsonb, p_request uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_req public.ai_generation_requests;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select * into v_req from public.ai_generation_requests
  where id = p_request and user_id = auth.uid() and status = 'running'
    and options ->> 'kind' = 'solution' and source_question_id = p_question;
  if not found then
    raise exception 'no open AI request for this question' using errcode = '42501';
  end if;
  insert into public.ai_solutions (question_id, prompt_version, content, request_id, created_by)
  values (p_question, left(p_prompt_version, 40), p_content, p_request, auth.uid())
  on conflict (question_id, prompt_version) do update
    set content = excluded.content, request_id = excluded.request_id, created_by = excluded.created_by, created_at = now();
end
$function$;

-- Which model to call. No secrets here: the key lives in the server environment.
create or replace function public.ai_active_config()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if not (public.is_staff() or public.has_entitlement(auth.uid(), 'ai.generate') or public.has_entitlement(auth.uid(), 'ai.answers')) then
    raise exception 'this is a premium feature' using errcode = '42501';
  end if;
  return (select jsonb_build_object('provider', c.provider, 'model', c.model)
          from public.ai_provider_configs c where c.is_active and c.purpose = 'generate' limit 1);
end
$function$;

revoke all on function public.ai_source_question(uuid) from public, anon;
revoke all on function public.ai_begin_request(uuid, text, jsonb) from public, anon;
revoke all on function public.ai_finish_request(uuid, boolean, text, text, int, int, int, text) from public, anon;
revoke all on function public.ai_save_solution(uuid, text, jsonb, uuid) from public, anon;
revoke all on function public.ai_active_config() from public, anon;
grant execute on function public.ai_source_question(uuid) to authenticated;
grant execute on function public.ai_begin_request(uuid, text, jsonb) to authenticated;
grant execute on function public.ai_finish_request(uuid, boolean, text, text, int, int, int, text) to authenticated;
grant execute on function public.ai_save_solution(uuid, text, jsonb, uuid) to authenticated;
grant execute on function public.ai_active_config() to authenticated;

-- one active model per purpose
create unique index if not exists ai_provider_configs_one_active_idx on public.ai_provider_configs (purpose) where is_active;

-- paper_render_data now also returns the cached worked solution (only to people entitled to see it)
create or replace function public.paper_render_data(p_paper uuid)
returns jsonb
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select jsonb_build_object(
    'paper', jsonb_build_object(
      'id', g.id, 'title', g.title, 'status', g.status, 'total_marks', g.total_marks,
      'target_marks', g.target_marks, 'duration_minutes', g.duration_minutes,
      'instructions', g.instructions, 'created_at', g.created_at, 'user_id', g.user_id,
      'request', g.request, 'kind', g.kind),
    'syllabus', (
      select jsonb_build_object('code', sy.code, 'title', sy.title, 'subject', su.name,
                                'qualification', qu.name, 'board', eb.name, 'board_short', eb.short_name,
                                'version', sv.version_label)
      from public.syllabus_versions sv
      join public.syllabuses sy on sy.id = sv.syllabus_id
      join public.subjects su on su.id = sy.subject_id
      join public.qualifications qu on qu.id = sy.qualification_id
      join public.exam_boards eb on eb.id = sy.board_id
      where sv.id = g.syllabus_version_id),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'position', i.position, 'question_id', i.question_id, 'part_ids', i.included_part_ids,
               'marks', i.marks, 'natural_marks', i.natural_marks, 'marks_override', i.marks_override,
               'locked', i.locked, 'question_number', q.question_number,
               'source', jsonb_build_object('year', s.year, 'series', s.series, 'paper', ep.paper_number,
                                            'variant', ep.variant, 'component', ep.component_code),
               'type', qt.slug, 'difficulty', d.slug,
               'assets', coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'path', a.storage_path, 'kind', a.kind, 'mime', a.mime_type, 'part_id', a.part_id,
                          'page', a.page_number, 'bbox', a.bbox, 'width', a.width, 'height', a.height,
                          'meta', a.meta)
                        order by a.page_number nulls last, a.created_at)
                 from public.question_assets a where a.question_id = q.id), '[]'::jsonb),
               'parts', coalesce((
                 select jsonb_agg(jsonb_build_object('id', p.id, 'label', p.display_label, 'marks', p.marks,
                                                     'parent_id', p.parent_part_id)
                        order by p.sort_order)
                 from public.question_parts p where p.question_id = q.id), '[]'::jsonb),
               'mark_scheme', coalesce((
                 select jsonb_agg(jsonb_build_object('part_id', m.part_id, 'content', m.content,
                                                     'marks', m.marks, 'guidance', m.guidance)
                        order by m.page_number nulls last, m.created_at)
                 from public.mark_schemes m where m.question_id = q.id), '[]'::jsonb),
               'solution', case when public.has_entitlement(auth.uid(), 'ai.answers') or public.is_staff() then (
                 select s.content from public.ai_solutions s where s.question_id = q.id order by s.created_at desc limit 1) end,
               'answers', coalesce((
                 select jsonb_agg(jsonb_build_object('part_id', an.part_id, 'type', an.answer_type,
                                                     'value', an.value_text))
                 from public.answers an join public.question_parts p on p.id = an.part_id
                 where p.question_id = q.id), '[]'::jsonb))
             order by i.position)
      from public.generated_paper_items i
      join public.questions q on q.id = i.question_id
      left join public.exam_papers ep on ep.id = q.exam_paper_id
      left join public.exam_sessions s on s.id = ep.session_id
      left join public.question_types qt on qt.id = q.primary_type_id
      left join public.difficulty_levels d on d.id = q.difficulty_level_id
      where i.paper_id = g.id), '[]'::jsonb))
  from public.generated_papers g
  where g.id = p_paper and (g.user_id = auth.uid() or public.is_staff())
$function$;
