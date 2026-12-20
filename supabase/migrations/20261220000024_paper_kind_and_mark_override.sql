-- Worksheets and re-marking.
--   generated_papers.kind            'exam' (default) or 'worksheet'
--   generated_paper_items.marks_override  teacher's own mark for a question (1..100)
--   generated_paper_items.natural_marks   what the board gave it (marks = override or natural)
-- The paper total is still derived from items.marks, so an override flows into every total.

alter table public.generated_papers
  add column if not exists kind text not null default 'exam';
alter table public.generated_papers
  drop constraint if exists generated_papers_kind_check;
alter table public.generated_papers
  add constraint generated_papers_kind_check check (kind in ('exam', 'worksheet'));

alter table public.generated_paper_items
  add column if not exists marks_override integer,
  add column if not exists natural_marks integer;
alter table public.generated_paper_items
  drop constraint if exists generated_paper_items_marks_override_check;
alter table public.generated_paper_items
  add constraint generated_paper_items_marks_override_check check (marks_override is null or marks_override between 1 and 100);

create or replace function public.generated_paper_items_derive()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_owner  uuid;
  v_status public.question_status;
  v_total  int;
  v_found  int;
begin
  if new.question_id is not null then
    select q.status, q.total_marks into v_status, v_total from public.questions q where q.id = new.question_id;
    if not found then
      return new;  -- the foreign key reports the error
    end if;
    if v_status <> 'approved'
       and (tg_op = 'INSERT' or new.question_id is distinct from old.question_id) then
      raise exception 'question % is not approved', new.question_id using errcode = 'check_violation';
    end if;

    if new.included_part_ids is null then
      new.marks := v_total;
    else
      select count(*) into v_found
      from public.question_parts p
      where p.question_id = new.question_id and p.id = any (new.included_part_ids);
      if v_found <> (select count(distinct x) from unnest(new.included_part_ids) x) then
        raise exception 'included_part_ids must be parts of question %', new.question_id
          using errcode = 'check_violation';
      end if;
      with recursive sel as (
        select p.id, p.marks from public.question_parts p
        where p.question_id = new.question_id and p.id = any (new.included_part_ids)
        union
        select c.id, c.marks from public.question_parts c join sel on c.parent_part_id = sel.id
      )
      select coalesce(sum(marks), 0) into new.marks from sel;
    end if;
  else
    if new.included_part_ids is not null then
      raise exception 'included_part_ids is only for past-paper questions' using errcode = 'check_violation';
    end if;
    select a.total_marks into v_total from public.ai_generated_questions a where a.id = new.ai_question_id;
    select a.user_id into v_owner from public.ai_generated_questions a where a.id = new.ai_question_id;
    if v_owner is distinct from (select g.user_id from public.generated_papers g where g.id = new.paper_id) then
      raise exception 'AI question % does not belong to the paper owner', new.ai_question_id
        using errcode = 'check_violation';
    end if;
    new.marks := coalesce(v_total, 0);
  end if;

  -- the board's own mark stays on record; a teacher override replaces it for totals
  new.natural_marks := new.marks;
  if new.marks_override is not null then
    new.marks := new.marks_override;
  end if;
  return new;
end
$function$;

-- fill natural_marks for rows saved before this migration (the trigger recomputes them)
update public.generated_paper_items set marks_override = marks_override;

create or replace function public.save_paper(p_paper uuid, p jsonb)
returns uuid
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_id   uuid := p_paper;
  v_item jsonb;
  v_pos  int := 0;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if jsonb_typeof(p -> 'items') is distinct from 'array' or jsonb_array_length(p -> 'items') = 0 then
    raise exception 'a paper needs at least one question' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.generated_papers
      (user_id, title, syllabus_version_id, request, seed, engine_version, target_marks,
       duration_minutes, instructions, shortfall, kind)
    values
      (auth.uid(), left(coalesce(nullif(btrim(p ->> 'title'), ''), 'Untitled paper'), 200),
       (p ->> 'syllabus_version_id')::uuid, coalesce(p -> 'request', '{}'::jsonb),
       (p ->> 'seed')::bigint, p ->> 'engine_version', (p ->> 'target_marks')::int,
       (p ->> 'duration_minutes')::int, nullif(p -> 'instructions', 'null'::jsonb),
       nullif(p -> 'shortfall', 'null'::jsonb),
       coalesce(nullif(p ->> 'kind', ''), 'exam'))
    returning id into v_id;
  else
    update public.generated_papers set
      title = left(coalesce(nullif(btrim(p ->> 'title'), ''), title), 200),
      request = coalesce(p -> 'request', request),
      seed = coalesce((p ->> 'seed')::bigint, seed),
      target_marks = coalesce((p ->> 'target_marks')::int, target_marks),
      duration_minutes = coalesce((p ->> 'duration_minutes')::int, duration_minutes),
      instructions = case when p ? 'instructions' then nullif(p -> 'instructions', 'null'::jsonb) else instructions end,
      shortfall = case when p ? 'shortfall' then nullif(p -> 'shortfall', 'null'::jsonb) else shortfall end,
      kind = coalesce(nullif(p ->> 'kind', ''), kind)
    where id = v_id and user_id = auth.uid();
    if not found then
      raise exception 'paper not found' using errcode = 'P0002';
    end if;
    delete from public.generated_paper_items where paper_id = v_id;
  end if;

  for v_item in select * from jsonb_array_elements(p -> 'items') loop
    v_pos := v_pos + 1;
    insert into public.generated_paper_items (paper_id, position, question_id, included_part_ids, locked, marks_override)
    values (v_id, v_pos, (v_item ->> 'question_id')::uuid,
            case when jsonb_typeof(v_item -> 'part_ids') = 'array'
                 then array(select jsonb_array_elements_text(v_item -> 'part_ids')::uuid) end,
            coalesce((v_item ->> 'locked')::boolean, false),
            nullif(v_item ->> 'marks_override', '')::int);
  end loop;
  return v_id;
end
$function$;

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
