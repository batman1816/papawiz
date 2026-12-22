-- The subject list counted every question once per syllabus and passed the 3 s limit for visitors as the bank grew.
-- Same result, counted once. Grants are unchanged (create or replace keeps them).
create or replace function public.catalog()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with per_paper as materialized (
    select v.syllabus_version_id, q.exam_paper_id, count(*)::int as n
    from public.question_syllabus_validity v
    join public.questions q on q.id = v.question_id and q.status = 'approved'
    where v.status = 'valid'
      and exists (select 1 from public.question_assets a where a.question_id = q.id)
    group by v.syllabus_version_id, q.exam_paper_id
  ),
  usable as materialized (
    select p.syllabus_version_id, sum(p.n)::int as questions,
           array_agg(distinct s.year order by s.year) filter (where s.year is not null) as years
    from per_paper p
    left join public.exam_papers ep on ep.id = p.exam_paper_id
    left join public.exam_sessions s on s.id = ep.session_id
    group by p.syllabus_version_id
  )
  select coalesce(jsonb_agg(b.obj order by b.name), '[]'::jsonb)
  from (
    select eb.name,
           jsonb_build_object(
             'id', eb.id, 'slug', eb.slug, 'name', eb.name, 'short_name', eb.short_name,
             'qualifications', coalesce((
               select jsonb_agg(jsonb_build_object(
                        'id', qu.id, 'slug', qu.slug, 'name', qu.name, 'level', qu.level_label,
                        'syllabuses', coalesce((
                          select jsonb_agg(jsonb_build_object(
                                   'id', sy.id, 'code', sy.code, 'title', sy.title,
                                   'subject', jsonb_build_object('id', su.id, 'slug', su.slug, 'name', su.name),
                                   'version_id', sv.id, 'version_label', sv.version_label,
                                   'questions', coalesce(u.questions, 0),
                                   'years', coalesce(to_jsonb(u.years), '[]'::jsonb))
                                 order by su.name, sy.code)
                          from public.syllabuses sy
                          join public.subjects su on su.id = sy.subject_id
                          join lateral (
                            select v.* from public.syllabus_versions v
                            where v.syllabus_id = sy.id and v.status = 'active'
                            order by v.last_exam_year desc nulls last, v.created_at desc
                            limit 1
                          ) sv on true
                          left join usable u on u.syllabus_version_id = sv.id
                          where sy.qualification_id = qu.id and sy.is_active), '[]'::jsonb))
                      order by qu.name)
               from public.qualifications qu
               where qu.board_id = eb.id and qu.is_active), '[]'::jsonb)) as obj
    from public.exam_boards eb
    where eb.is_active
  ) b
$$;
