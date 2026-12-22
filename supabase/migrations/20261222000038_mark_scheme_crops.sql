-- Mark-scheme crops: the real mark-scheme rows of a question as a small vector PDF (tools/ingest/ms_crops.py).
--  1. new asset kind 'mark_scheme_crop' (mime application/pdf, meta = columns and rows, see the importer).
--  2. a mark-scheme crop is not a figure: ai_source_question (from 037) and question_needs_figure (from 034) ignore it.
--  3. ai_source_candidates (from 034): "has an asset" means "has its printable question crop (page_crop)".
--  4. paper_render_data (from 031) returns only approved mark schemes (text rows); the crop is still listed in 'assets'
--     (renderers must pick kind page_crop for the question and mark_scheme_crop for the mark scheme).
-- Other places that test "has any asset" (browse counts, usable_questions, public_stats, pool queries) are unchanged on
-- purpose: a mark-scheme crop is only ever added to a question that already has its page_crop, so their results do not change.
alter type public.asset_kind add value if not exists 'mark_scheme_crop';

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
    -- the board's mark scheme goes to people entitled to answers or mark schemes (and staff), not to every AI feature
    'mark_scheme', case when public.is_staff() or public.has_entitlement(auth.uid(), 'ai.answers')
                             or public.has_entitlement(auth.uid(), 'ai.mark_schemes') then coalesce((
      select jsonb_agg(jsonb_build_object('part_id', m.part_id, 'marks', m.marks, 'text', public.content_text(m.content),
                                          'content', m.content, 'guidance', m.guidance)
                       order by m.page_number nulls last, m.created_at)
      from public.mark_schemes m where m.question_id = q.id and m.status = 'approved'), '[]'::jsonb) else '[]'::jsonb end)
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
  v_image := exists (select 1 from public.question_assets a where a.question_id = p_question and a.kind::text not in ('page_crop', 'mark_scheme_crop'))
          or jsonb_path_exists(v -> 'stem_content', '$.blocks[*] ? (@.type == "image")')
          or exists (select 1 from jsonb_array_elements(v -> 'parts') x
                     where jsonb_path_exists(x -> 'content', '$.blocks[*] ? (@.type == "image")'));
  return v || jsonb_build_object('has_figure',
    v_image or v_text ~ 'diagram|fig\.|figure|graph|shown|sketch|photograph|not to scale|axes|grid|circuit|table|chart|shaded|curve|histogram|map');
end
$function$;

create or replace function public.question_needs_figure(p_question uuid)
returns boolean
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_stem  jsonb;
  v_text  text;
  v_image boolean;
begin
  select q.stem into v_stem from public.questions q where q.id = p_question;
  v_text := lower(coalesce(public.content_text(v_stem), '') || ' ' ||
                  coalesce((select string_agg(public.content_text(p.content), ' ') from public.question_parts p where p.question_id = p_question), ''));
  v_image := exists (select 1 from public.question_assets a where a.question_id = p_question and a.kind::text not in ('page_crop', 'mark_scheme_crop'))
          or jsonb_path_exists(coalesce(v_stem, '{}'::jsonb), '$.blocks[*] ? (@.type == "image")')
          or exists (select 1 from public.question_parts p
                     where p.question_id = p_question
                       and jsonb_path_exists(coalesce(p.content, '{}'::jsonb), '$.blocks[*] ? (@.type == "image")'));
  return v_image or v_text ~ 'diagram|fig\.|figure|graph|shown|sketch|photograph|not to scale|axes|grid|circuit|table|chart|shaded|curve|histogram|map';
end
$function$;

create or replace function public.ai_source_candidates(p_version uuid, p_node uuid default null, p_limit int default 20, p_offset int default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'extensions', 'pg_temp'
as $function$
declare
  v_limit  int := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if not (public.is_staff() or public.has_entitlement(auth.uid(), 'ai.generate')) then
    raise exception 'this is a premium feature' using errcode = '42501';
  end if;

  return (
    with picked as (
      select q.id, q.question_number, q.total_marks, q.stem, q.sort_order,
             s.year, s.series::text as series, ep.paper_number, ep.variant
      from public.question_syllabus_validity v
      join public.questions q on q.id = v.question_id and q.status = 'approved'
      left join public.exam_papers ep on ep.id = q.exam_paper_id
      left join public.exam_sessions s on s.id = ep.session_id
      where v.syllabus_version_id = p_version and v.status = 'valid'
        and coalesce(q.total_marks, 0) > 0
        and exists (select 1 from public.question_assets a where a.question_id = q.id and a.kind::text = 'page_crop')
        and (p_node is null or exists (
          select 1
          from public.question_topics qt
          join public.syllabus_nodes d on d.id = qt.syllabus_node_id and d.syllabus_version_id = p_version
          join public.syllabus_nodes n on n.id = p_node and n.syllabus_version_id = p_version
          where qt.question_id = q.id and d.path <@ n.path))
        and not public.question_needs_figure(q.id)
    ), page as (
      select p.*, count(*) over () as total
      from picked p
      order by p.year desc nulls last, p.paper_number, p.variant, p.sort_order, p.question_number
      limit v_limit offset v_offset
    )
    select jsonb_build_object(
      'total', coalesce((select max(total) from page), 0),
      'items', coalesce(jsonb_agg(jsonb_build_object(
        'id', pg.id, 'number', pg.question_number, 'marks', pg.total_marks,
        'year', pg.year, 'series', pg.series, 'paper', pg.paper_number, 'variant', pg.variant,
        'preview', left(regexp_replace(
          coalesce(nullif(btrim(public.content_text(pg.stem)), ''),
                   (select btrim(public.content_text(p2.content)) from public.question_parts p2
                    where p2.question_id = pg.id and btrim(public.content_text(p2.content)) <> '' order by p2.sort_order limit 1), ''),
          '\s+', ' ', 'g'), 220))
        order by pg.year desc nulls last, pg.paper_number, pg.variant, pg.sort_order, pg.question_number), '[]'::jsonb))
    from page pg
  );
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
      'request', g.request, 'kind', g.kind, 'template_id', g.template_id),
    'branding', public.paper_branding(g.id),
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
               'position', i.position, 'question_id', i.question_id, 'ai_question_id', i.ai_question_id,
               'ai', case when aq.id is not null then jsonb_build_object(
                 'id', aq.id, 'content', aq.content, 'answers', aq.answers, 'worked_solution', aq.worked_solution,
                 'mark_scheme', aq.mark_scheme, 'validation_status', aq.validation_status,
                 'source_question_id', aq.source_question_id) end, 'part_ids', i.included_part_ids,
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
                 from public.mark_schemes m where m.question_id = q.id and m.status = 'approved'), '[]'::jsonb),
               'solution', case when public.has_entitlement(auth.uid(), 'ai.answers') or public.is_staff() then (
                 select s.content from public.ai_solutions s where s.question_id = q.id order by s.created_at desc limit 1) end,
               'answers', coalesce((
                 select jsonb_agg(jsonb_build_object('part_id', an.part_id, 'type', an.answer_type,
                                                     'value', an.value_text))
                 from public.answers an join public.question_parts p on p.id = an.part_id
                 where p.question_id = q.id), '[]'::jsonb))
             order by i.position)
      from public.generated_paper_items i
      left join public.questions q on q.id = i.question_id
      left join public.ai_generated_questions aq on aq.id = i.ai_question_id and aq.user_id = g.user_id
      left join public.exam_papers ep on ep.id = q.exam_paper_id
      left join public.exam_sessions s on s.id = ep.session_id
      left join public.question_types qt on qt.id = q.primary_type_id
      left join public.difficulty_levels d on d.id = q.difficulty_level_id
      where i.paper_id = g.id), '[]'::jsonb))
  from public.generated_papers g
  where g.id = p_paper and g.user_id = auth.uid()
$function$;
