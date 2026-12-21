-- Premium AI, step 2: fixes to migration 025 and one status call for the worked-solutions flow.
--
-- Bugs fixed:
--  1. content_text() kept only {"type":"text"} inlines, so every formula (math / chem inline, math_block, tables,
--     options) vanished from the text that ai_source_question handed to the model, and from the mark scheme the model
--     must match. ai_source_question now also returns the raw content JSON for the stem, parts and mark scheme
--     (stem_content / parts[].content / mark_scheme[].content); the server turns it into plain text.
--  2. has_figure only looked for words like "diagram". A question whose figure is an image asset or an image block,
--     but never says "diagram" in its text, was sent to the model without its figure. Any question asset or image
--     block now sets has_figure.
--  3. Draft / rejected mark schemes were handed to the model as ground truth. Only approved ones are returned now.
--  4. ai_save_solution accepted any jsonb object and let any premium user overwrite a cached solution that every
--     other user shares. It now checks the shape and size, and only staff can replace an existing solution.
--
-- New: ai_paper_solution_status(paper): one round trip for "how many of this paper's questions have a solution",
-- instead of one ai_source_question call per question.

create or replace function public.ai_source_question(p_question uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v        jsonb;
  v_text   text;
  v_image  boolean;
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
    'stem_content', q.stem,
    'parts', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'label', p.display_label, 'depth', p.depth,
                                          'marks', p.marks, 'text', public.content_text(p.content),
                                          'content', p.content)
                       order by p.sort_order)
      from public.question_parts p where p.question_id = q.id), '[]'::jsonb),
    'mark_scheme', coalesce((
      select jsonb_agg(jsonb_build_object('part_id', m.part_id, 'marks', m.marks, 'text', public.content_text(m.content),
                                          'content', m.content, 'guidance', m.guidance)
                       order by m.page_number nulls last, m.created_at)
      from public.mark_schemes m where m.question_id = q.id and m.status = 'approved'), '[]'::jsonb))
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
  v_image := exists (select 1 from public.question_assets a where a.question_id = p_question)
          or jsonb_path_exists(v -> 'stem_content', '$.blocks[*] ? (@.type == "image")')
          or exists (select 1 from jsonb_array_elements(v -> 'parts') x
                     where jsonb_path_exists(x -> 'content', '$.blocks[*] ? (@.type == "image")'));
  return v || jsonb_build_object('has_figure',
    v_image or v_text ~ 'diagram|fig\.|figure|graph|shown|sketch|photograph|not to scale|axes|grid|circuit|table|chart|shaded|curve|histogram|map');
end
$function$;

-- Store a worked solution so every later paper reuses it (one AI call per question, ever).
-- The cache is shared by everybody, so the shape is checked here and only staff can replace what is already there.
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

  -- checked one step at a time: SQL does not promise to stop an OR chain at the first true
  if p_content is null or jsonb_typeof(p_content) <> 'object'
     or jsonb_typeof(p_content -> 'steps') is distinct from 'array'
     or jsonb_typeof(p_content -> 'final') is distinct from 'array' then
    raise exception 'that solution is not in the expected shape' using errcode = '22023';
  end if;
  if jsonb_array_length(p_content -> 'steps') not between 1 and 80
     or jsonb_array_length(p_content -> 'final') > 40
     or length(p_content::text) > 40000 then
    raise exception 'that solution is not in the expected shape' using errcode = '22023';
  end if;
  if exists (
       select 1 from jsonb_array_elements((p_content -> 'steps') || (p_content -> 'final')) e
       where jsonb_typeof(e) <> 'object'
          or jsonb_typeof(e -> 'text') is distinct from 'string'
          or length(e ->> 'text') not between 1 and 4000
          or jsonb_typeof(coalesce(e -> 'part', 'null'::jsonb)) not in ('string', 'null')) then
    raise exception 'that solution is not in the expected shape' using errcode = '22023';
  end if;

  insert into public.ai_solutions (question_id, prompt_version, content, request_id, created_by)
  values (p_question, left(p_prompt_version, 40), p_content, p_request, auth.uid())
  on conflict (question_id, prompt_version) do update
    set content = excluded.content, request_id = excluded.request_id, created_by = excluded.created_by, created_at = now()
    where public.is_staff();
end
$function$;

-- Where a paper stands: per past-paper question, is there a solution, does it need a figure, did the model give up.
-- A question counts as "gave up" for this user when the model said it is unsolvable from text, or failed to produce
-- a valid solution twice, within the last day (errors are tagged 'unsolvable:' / 'bad_output:' by the server).
-- Provider outages (rate limit, timeout) are never counted, so they do not stop a retry later.
create or replace function public.ai_paper_solution_status(p_paper uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid     uuid := auth.uid();
  v_staff   boolean;
  v_limit   int;
  v_used    int;
  v_items   jsonb := '[]'::jsonb;
  r         record;
  v_has     boolean;
  v_fig     boolean;
  v_gave_up boolean;
begin
  if v_uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  v_staff := public.is_staff();
  if not (v_staff or public.has_entitlement(v_uid, 'ai.answers')) then
    raise exception 'this is a premium feature' using errcode = '42501';
  end if;
  if not exists (select 1 from public.generated_papers g where g.id = p_paper and g.user_id = v_uid) then
    raise exception 'paper not found' using errcode = 'P0002';
  end if;

  for r in
    select i.position, i.question_id from public.generated_paper_items i
    where i.paper_id = p_paper and i.question_id is not null order by i.position
  loop
    v_has := exists (select 1 from public.ai_solutions s where s.question_id = r.question_id);
    v_fig := false;
    v_gave_up := false;
    if not v_has then
      begin
        v_fig := coalesce((public.ai_source_question(r.question_id) ->> 'has_figure')::boolean, false);
      exception when sqlstate 'P0002' then
        v_fig := true;  -- the question was retired since the paper was made: skip it like a figure question
      end;
      v_gave_up := exists (
          select 1 from public.ai_generation_requests q
          where q.user_id = v_uid and q.source_question_id = r.question_id and q.status = 'failed'
            and q.created_at > now() - interval '1 day' and q.error like 'unsolvable:%')
        or (select count(*) from public.ai_generation_requests q
            where q.user_id = v_uid and q.source_question_id = r.question_id and q.status = 'failed'
              and q.created_at > now() - interval '1 day' and q.error like 'bad_output:%') >= 2;
    end if;
    v_items := v_items || jsonb_build_object('question_id', r.question_id, 'position', r.position,
                                             'has_solution', v_has, 'has_figure', v_fig, 'gave_up', v_gave_up);
  end loop;

  v_limit := public.entitlement_limit(v_uid, 'ai.monthly_credits');
  select coalesce(sum(credits_charged), 0) into v_used from public.ai_generation_requests
  where user_id = v_uid and status <> 'rejected' and created_at >= date_trunc('month', now());

  return jsonb_build_object('items', v_items,
    'credits_left', case when v_staff or v_limit is null then null else greatest(v_limit - v_used, 0) end);
end
$function$;

revoke all on function public.ai_paper_solution_status(uuid) from public, anon;
grant execute on function public.ai_paper_solution_status(uuid) to authenticated;
