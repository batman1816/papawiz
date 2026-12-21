-- Privacy: every account is private. Nobody, staff included, can read another person's papers,
-- paper history, saved templates or AI questions. Personal details (profiles, subscriptions, AI usage)
-- are for admins only, not every team member. Staff still get counts through admin_overview().

drop policy if exists staff_read on public.generated_papers;
drop policy if exists staff_read on public.generated_paper_items;
drop policy if exists staff_read on public.paper_renders;
drop policy if exists staff_read on public.user_question_history;
drop policy if exists staff_read on public.ai_generated_questions;
drop policy if exists staff_read on public.paper_templates;
drop policy if exists staff_read on public.subscriptions;  -- admin_all already covers admins

-- content editors manage only the shared templates, never a person's own
alter policy staff_all on public.paper_templates
  using (owner_user_id is null and public.is_staff(array['content_editor'::public.staff_role]))
  with check (owner_user_id is null and public.is_staff(array['content_editor'::public.staff_role]));

alter policy staff_read on public.profiles using (public.is_staff(array['admin'::public.staff_role]));
alter policy staff_read on public.ai_generation_requests using (public.is_staff(array['admin'::public.staff_role]));

-- the print data of a paper belongs to its owner only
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
  where g.id = p_paper and g.user_id = auth.uid()
$function$;
