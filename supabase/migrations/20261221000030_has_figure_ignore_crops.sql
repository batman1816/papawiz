-- Fix: has_figure counted the question's own printable crop (kind page_crop, which every question has) as
-- "has a picture", so every question looked unsolvable. Only other kinds of asset (a separate figure image)
-- or an image block in the text now count; the words check (diagram, figure, graph ...) stays.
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
  v_image := exists (select 1 from public.question_assets a where a.question_id = p_question and a.kind <> 'page_crop')
          or jsonb_path_exists(v -> 'stem_content', '$.blocks[*] ? (@.type == "image")')
          or exists (select 1 from jsonb_array_elements(v -> 'parts') x
                     where jsonb_path_exists(x -> 'content', '$.blocks[*] ? (@.type == "image")'));
  return v || jsonb_build_object('has_figure',
    v_image or v_text ~ 'diagram|fig\.|figure|graph|shown|sketch|photograph|not to scale|axes|grid|circuit|table|chart|shaded|curve|histogram|map');
end
$function$;
