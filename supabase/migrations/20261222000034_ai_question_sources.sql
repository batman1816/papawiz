-- AI question maker: what a premium user can pick to remake, and the user's own AI questions with their syllabus.

-- Does a question need a picture to be understood? Same rule as ai_source_question's has_figure (migration 030):
-- keep the two in step. Internal: only the functions below call it.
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
  v_image := exists (select 1 from public.question_assets a where a.question_id = p_question and a.kind <> 'page_crop')
          or jsonb_path_exists(coalesce(v_stem, '{}'::jsonb), '$.blocks[*] ? (@.type == "image")')
          or exists (select 1 from public.question_parts p
                     where p.question_id = p_question
                       and jsonb_path_exists(coalesce(p.content, '{}'::jsonb), '$.blocks[*] ? (@.type == "image")'));
  return v_image or v_text ~ 'diagram|fig\.|figure|graph|shown|sketch|photograph|not to scale|axes|grid|circuit|table|chart|shaded|curve|histogram|map';
end
$function$;

-- Approved, figure-free questions of one syllabus version (optionally one topic and everything under it), with a short
-- text preview, newest paper first, paged. The question text is staff-only for normal reads: this is the one door for
-- premium users, and it only gives the first words.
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
        and exists (select 1 from public.question_assets a where a.question_id = q.id)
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

-- The caller's AI questions with where they came from (syllabus, past-paper question) and which papers use them.
create or replace function public.ai_my_questions()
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
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', a.id, 'content', a.content, 'total_marks', a.total_marks, 'difficulty_relation', a.difficulty_relation,
      'answers', a.answers, 'mark_scheme', a.mark_scheme, 'worked_solution', a.worked_solution,
      'validation_status', a.validation_status, 'validation_report', a.validation_report,
      'created_at', a.created_at, 'source_question_id', a.source_question_id,
      'syllabus_version_id', q.syllabus_version_id, 'subject', su.name, 'syllabus_code', sy.code,
      'qualification', qu.name, 'board', eb.short_name,
      'in_papers', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'title', g.title) order by g.created_at desc)
                             from public.generated_paper_items i
                             join public.generated_papers g on g.id = i.paper_id and g.user_id = a.user_id
                             where i.ai_question_id = a.id), '[]'::jsonb))
      order by a.created_at desc)
    from (select * from public.ai_generated_questions x where x.user_id = auth.uid() order by x.created_at desc limit 300) a
    left join public.questions q on q.id = a.source_question_id
    left join public.syllabus_versions sv on sv.id = q.syllabus_version_id
    left join public.syllabuses sy on sy.id = sv.syllabus_id
    left join public.subjects su on su.id = sy.subject_id
    left join public.qualifications qu on qu.id = sy.qualification_id
    left join public.exam_boards eb on eb.id = sy.board_id
  ), '[]'::jsonb);
end
$function$;

revoke all on function public.question_needs_figure(uuid) from public, anon, authenticated;
revoke all on function public.ai_source_candidates(uuid, uuid, int, int) from public, anon;
revoke all on function public.ai_my_questions() from public, anon;
grant execute on function public.ai_source_candidates(uuid, uuid, int, int) to authenticated;
grant execute on function public.ai_my_questions() to authenticated;
