-- The review queue on real data (7,000 waiting questions): it timed out, and its reasons were 1,093 different sentences.
-- 1. "is this person staff?" is asked once, not once per row, and the counts come from one pass.
-- 2. The importer's sentences ("mark scheme marks (4) differ from question marks (6); crop size implausible") become a
--    few labels to filter on. The full sentence still shows on each card.

create or replace function public.review_reason_tags(p_reason text)
returns text[] language sql immutable set search_path to 'public', 'pg_temp'
as $$
  select case
    when p_reason ~ '^[a-z0-9_]{1,60}$' then array[p_reason]
    else coalesce(nullif(array_remove(array[
      case when p_reason like '%mark scheme marks (%' then 'mark_scheme_marks_differ' end,
      case when p_reason like '%no mark scheme entry%' or p_reason like '%mark scheme could not be read%'
             or p_reason like '%mark scheme entry is empty%' then 'mark_scheme_missing' end,
      case when p_reason like '%question marks sum to%' or p_reason like '%paper total not found%' then 'paper_total_differs' end,
      case when p_reason like '%question numbers not%' or p_reason like '%gap in question numbering%' then 'question_numbers_jump' end,
      case when p_reason like '%no marks found%' then 'no_marks_found' end,
      case when p_reason like '%parts uncertain%' then 'parts_uncertain' end,
      case when p_reason like '%crop had to be widened%' or p_reason like '%crop size implausible%' then 'picture_edges_uncertain' end
    ], null), '{}'), array['something_else'])
  end
$$;
revoke all on function public.review_reason_tags(text) from public, anon;
grant execute on function public.review_reason_tags(text) to authenticated;

create or replace function public.review_base(p_board uuid, p_subject uuid, p_paper uuid, p_reason text)
returns table (id uuid, board_id uuid, subject_id uuid, paper_id uuid)
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select q.id, sy.board_id, sy.subject_id, q.exam_paper_id
  from public.questions q
  join public.syllabus_versions sv on sv.id = q.syllabus_version_id
  join public.syllabuses sy on sy.id = sv.syllabus_id
  where q.status = 'needs_review' and (select public.is_staff())  -- once, not per row
    and (p_board is null or sy.board_id = p_board)
    and (p_subject is null or sy.subject_id = p_subject)
    and (p_paper is null or q.exam_paper_id = p_paper)
    and (p_reason is null or p_reason = ''
         or case when p_reason = 'none'
              then not exists (select 1 from public.review_items i where i.entity_type = 'question' and i.entity_id = q.id and i.status = 'open')
              else exists (select 1 from public.review_items i where i.entity_type = 'question' and i.entity_id = q.id and i.status = 'open'
                             and p_reason = any (public.review_reason_tags(i.reason)))
            end)
$$;

create or replace function public.review_facets(p_board uuid default null, p_subject uuid default null, p_paper uuid default null, p_reason text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if not public.is_staff() then raise exception 'staff only' using errcode = '42501'; end if;
  return (
    with reasons as materialized (
      -- each question's labels, once
      select i.entity_id, array_agg(distinct t.reason) tags
      from public.review_items i cross join lateral unnest(public.review_reason_tags(i.reason)) t(reason)
      where i.entity_type = 'question' and i.status = 'open'
      group by i.entity_id
    ), waiting as materialized (
      -- every waiting question once, with which filters it passes
      select q.id, sy.board_id, sy.subject_id, q.exam_paper_id paper_id,
             (p_board is null or sy.board_id = p_board) in_board,
             (p_subject is null or sy.subject_id = p_subject) in_subject,
             (p_paper is null or coalesce(q.exam_paper_id = p_paper, false)) in_paper,
             coalesce(r.tags, array['none']) tags,
             (p_reason is null or p_reason = '' or p_reason = any (coalesce(r.tags, array['none']))) in_reason,
             q.licence_status::text in ('permitted', 'licensed', 'owner_authorised') licence_ok
      from public.questions q
      join public.syllabus_versions sv on sv.id = q.syllabus_version_id
      join public.syllabuses sy on sy.id = sv.syllabus_id
      left join reasons r on r.entity_id = q.id
      where q.status = 'needs_review'
    )
    select jsonb_build_object(
      'total', (select count(*) from waiting where in_board and in_subject and in_paper and in_reason),
      'approvable', (select count(*) from waiting w where in_board and in_subject and in_paper and in_reason and licence_ok
                       and exists (select 1 from public.question_assets a where a.question_id = w.id and a.kind::text = 'page_crop')),
      'boards', (select coalesce(jsonb_agg(jsonb_build_object('id', eb.id, 'name', coalesce(eb.short_name, eb.name), 'n', x.n) order by x.n desc, eb.name), '[]'::jsonb)
                 from (select w.board_id, count(*) n from waiting w where in_subject and in_paper and in_reason group by 1) x
                 join public.exam_boards eb on eb.id = x.board_id),
      'subjects', (select coalesce(jsonb_agg(jsonb_build_object('id', su.id, 'name', su.name, 'n', x.n) order by x.n desc, su.name), '[]'::jsonb)
                   from (select w.subject_id, count(*) n from waiting w where in_board and in_paper and in_reason group by 1) x
                   join public.subjects su on su.id = x.subject_id),
      'papers', (select coalesce(jsonb_agg(jsonb_build_object('id', y.id, 'label', y.label, 'n', y.n) order by y.year desc, y.label), '[]'::jsonb)
                 from (select ep.id, es.year, x.n,
                              concat_ws(' ', sy.code, es.series, es.year::text, 'paper', ep.paper_number || coalesce('/' || ep.variant, '')) label
                       from (select w.paper_id, count(*) n from waiting w where in_board and in_subject and in_reason
                             and w.paper_id is not null group by 1 order by 2 desc limit 400) x
                       join public.exam_papers ep on ep.id = x.paper_id
                       join public.exam_sessions es on es.id = ep.session_id
                       join public.syllabus_versions sv on sv.id = ep.syllabus_version_id
                       join public.syllabuses sy on sy.id = sv.syllabus_id) y),
      'reasons', (select coalesce(jsonb_agg(jsonb_build_object('reason', z.reason, 'n', z.n) order by z.n desc, z.reason), '[]'::jsonb)
                  from (select t.reason, count(*) n from waiting w cross join lateral unnest(w.tags) t(reason)
                        where w.in_board and w.in_subject and w.in_paper group by t.reason) z)));
end
$function$;

-- the first load of the day reads these instead of thousands of wide question rows
create index if not exists questions_waiting_idx on public.questions (id) include (syllabus_version_id, exam_paper_id, licence_status) where status = 'needs_review';
create index if not exists question_assets_page_crop_idx on public.question_assets (question_id) where kind = 'page_crop';
