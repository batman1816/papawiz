-- Mark-scheme crops (migration 038): new asset kind, not a figure, only approved mark schemes in paper_render_data.
begin;
\ir _helpers.sql
create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to public;

insert into auth.users (id, email, email_confirmed_at) values
  ('a1000000-0000-4000-8000-0000000000a1', 'prem@example.com', now());
insert into public.subscriptions (user_id, plan_id, status, current_period_start)
select 'a1000000-0000-4000-8000-0000000000a1', (select id from public.plans where slug = 'premium'), 'active', now();

insert into ids select 'q', id from public.questions where status = 'approved' order by id limit 1;
insert into ids select 'q2', id from public.questions where status = 'approved' and id <> (select v from ids where k = 'q') order by id limit 1;
insert into ids select 'ver', syllabus_version_id from public.questions where id = (select v from ids where k = 'q');
-- both questions: plain text without figure words
update public.questions set stem = '{"v":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"Work out 3 + 4."}]}]}'::jsonb, total_marks = 2
  where id in (select v from ids where k in ('q', 'q2'));
update public.question_parts set content = '{"v":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"Work out 3 + 4."}]}]}'::jsonb
  where question_id in (select v from ids where k in ('q', 'q2'));
delete from public.question_assets where question_id in (select v from ids where k in ('q', 'q2'));
delete from public.mark_schemes where question_id in (select v from ids where k in ('q', 'q2'));
-- q: its question crop and a mark-scheme crop; q2: only a mark-scheme crop
insert into public.question_assets (question_id, kind, storage_path, mime_type)
values ((select v from ids where k = 'q'), 'page_crop', 't/q.pdf', 'application/pdf');
insert into public.question_assets (question_id, kind, storage_path, mime_type, meta)
select v, 'mark_scheme_crop', 't/' || k || '-ms.pdf', 'application/pdf',
       '{"v":1,"layout":"cambridge","font":"sans","headers":["Answer","Marks"],"cols":[0,300,340],"segments":[{"w":340,"h":40,"rows":[{"label":"","y0":0,"y1":40}]}]}'::jsonb
from ids where k in ('q', 'q2');
insert into public.mark_schemes (question_id, content, marks, status)
values ((select v from ids where k = 'q'), '{"v":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"7 approved"}]}]}', 2, 'approved'),
       ((select v from ids where k = 'q'), '{"v":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"8 unchecked"}]}]}', 2, 'needs_review');

select tests.login('a1000000-0000-4000-8000-0000000000a1');
do $$
declare
  v_q uuid := (select v from ids where k = 'q'); v_q2 uuid := (select v from ids where k = 'q2'); v_ver uuid := (select v from ids where k = 'ver');
  r jsonb; v_paper uuid; d jsonb;
begin
  -- a mark-scheme crop is not a picture in the question
  r := public.ai_source_question(v_q);
  assert (r ->> 'has_figure')::boolean = false, 'ai_source_question: a mark-scheme crop is not a figure: ' || (r ->> 'has_figure');
  reset role;
  assert public.question_needs_figure(v_q) = false, 'question_needs_figure ignores the mark-scheme crop';
  perform tests.login('a1000000-0000-4000-8000-0000000000a1');
  -- a real figure asset still counts
  reset role;
  insert into public.question_assets (question_id, kind, storage_path, mime_type) values (v_q, 'diagram', 't/fig.png', 'image/png');
  assert public.question_needs_figure(v_q) = true, 'needs_figure sees the diagram';
  perform tests.login('a1000000-0000-4000-8000-0000000000a1');
  assert (public.ai_source_question(v_q) ->> 'has_figure')::boolean = true, 'a diagram asset is a figure';
  reset role;
  delete from public.question_assets where question_id = v_q and kind = 'diagram';
  perform tests.login('a1000000-0000-4000-8000-0000000000a1');

  -- "has an asset" in the candidates list means the question's own crop
  r := public.ai_source_candidates(v_ver, null, 50, 0);
  assert exists (select 1 from jsonb_array_elements(r -> 'items') e where e ->> 'id' = v_q::text), 'q (page_crop + ms crop) is listed';
  assert not exists (select 1 from jsonb_array_elements(r -> 'items') e where e ->> 'id' = v_q2::text), 'q2 (only a mark-scheme crop) is not listed';

  -- paper_render_data: approved mark schemes only; the crop is listed as an asset of its own kind
  v_paper := public.save_paper(null, jsonb_build_object('title', 'Crops', 'syllabus_version_id', v_ver,
    'items', jsonb_build_array(jsonb_build_object('question_id', v_q))));
  d := public.paper_render_data(v_paper);
  assert jsonb_array_length(d #> '{items,0,mark_scheme}') = 1, 'one approved mark scheme row: ' || (d #>> '{items,0,mark_scheme}');
  assert d #>> '{items,0,mark_scheme,0,content,blocks,0,inlines,0,text}' = '7 approved', 'the approved one';
  assert (select count(*) from jsonb_array_elements(d #> '{items,0,assets}') a where a ->> 'kind' = 'mark_scheme_crop') = 1, 'ms crop listed';
  assert (select count(*) from jsonb_array_elements(d #> '{items,0,assets}') a where a ->> 'kind' = 'page_crop') = 1, 'question crop listed';
  assert (select a #>> '{meta,layout}' from jsonb_array_elements(d #> '{items,0,assets}') a where a ->> 'kind' = 'mark_scheme_crop') = 'cambridge', 'meta comes through';
end $$;
rollback;
