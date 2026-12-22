-- AI questions in papers, marking submissions, branding, credits and the daily cap (migration 031).
begin;
\ir _helpers.sql
create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to public;

insert into auth.users (id, email, email_confirmed_at) values
  ('a1000000-0000-4000-8000-0000000000a1', 'prem@example.com', now()),
  ('b2000000-0000-4000-8000-0000000000b2', 'free@example.com', now()),
  ('c3000000-0000-4000-8000-0000000000c3', 'prem2@example.com', now());
insert into public.subscriptions (user_id, plan_id, status, current_period_start)
select u, (select id from public.plans where slug = 'premium'), 'active', now()
from unnest(array['a1000000-0000-4000-8000-0000000000a1', 'c3000000-0000-4000-8000-0000000000c3']::uuid[]) u;
insert into ids select 'q', id from public.questions where status = 'approved' order by id limit 1;
insert into ids select 'ver', syllabus_version_id from public.questions where id = (select v from ids where k = 'q');

-- free users are refused everywhere
select tests.login('b2000000-0000-4000-8000-0000000000b2');
select tests.expect_error($$select public.ai_begin_request(null, 'generate')$$, '42501', 'free generate');
select tests.expect_error($$select public.ai_begin_request(null, 'grade')$$, '42501', 'free grade');
select tests.expect_error(format($$insert into public.marking_submissions (user_id, exam_paper_id, label, page_count, consent_by)
  select auth.uid(), id, 'x', 1, 'adult_student' from public.exam_papers limit 1$$), '42501', 'free marking');

select tests.login('a1000000-0000-4000-8000-0000000000a1');
do $$
declare
  r jsonb; q jsonb; v_ids jsonb; v_paper uuid; d jsonb; v_tpl uuid;
begin
  r := public.ai_begin_request((select v from ids where k = 'q'), 'generate', '{"count":2}');
  assert (r ->> 'credits_left')::int = 198, 'two questions cost two credits: ' || r::text;
  q := '{"content":{"v":1,"stem":"Solve.","parts":[{"label":"a","text":"2x = 6","marks":2},{"label":"b","text":"3y = 9","marks":3}]},
         "mark_scheme":{"v":1,"entries":[{"part":"a","text":"x = 3","marks":2}]},"validation_status":"passed"}';
  v_ids := public.ai_save_questions((r ->> 'request_id')::uuid, jsonb_build_array(q));
  insert into ids values ('aq', (v_ids ->> 0)::uuid);
  assert (select total_marks from public.ai_generated_questions where id = (v_ids ->> 0)::uuid) = 5, 'marks are the sum of the parts';
  perform tests.expect_error(format('select public.ai_save_questions(%L, %L)', r ->> 'request_id', '[{"content":{"stem":"x"}}]'), '22023', 'bad shape');
  perform public.ai_finish_request((r ->> 'request_id')::uuid, true, 'p', 'm', 1, 1, 1);

  -- a paper can mix past-paper and AI questions
  v_paper := public.save_paper(null, jsonb_build_object('title', 'Mix', 'syllabus_version_id', (select v from ids where k = 'ver'),
    'items', jsonb_build_array(jsonb_build_object('question_id', (select v from ids where k = 'q')), jsonb_build_object('ai_question_id', v_ids ->> 0))));
  insert into ids values ('paper', v_paper);
  d := public.paper_render_data(v_paper);
  assert jsonb_array_length(d -> 'items') = 2, 'both items are printed';
  assert d #>> '{items,1,ai,content,stem}' = 'Solve.' and d #>> '{items,1,question_id}' is null, 'AI item carries its text';
  assert (d #>> '{items,1,marks}')::int = 5, 'AI item marks';
  perform tests.expect_error(format('select public.ai_delete_question(%L)', v_ids ->> 0), '23503', 'in use');
  perform public.ai_edit_question((v_ids ->> 0)::uuid, '{"v":1,"stem":"Solve 4x = 8.","parts":[]}', 4, null, null);
  assert (public.paper_render_data(v_paper) #>> '{items,1,marks}')::int = 4, 'an edit reaches the paper';

  -- branding: default template, then a picked one
  insert into public.paper_templates (owner_user_id, name, settings, is_default) values (auth.uid(), 'School', '{"institution":"A"}', true);
  insert into public.paper_templates (owner_user_id, name, settings) values (auth.uid(), 'Other', '{"institution":"B"}') returning id into v_tpl;
  assert public.paper_render_data(v_paper) #>> '{branding,institution}' = 'A', 'default template';
  perform public.save_paper(v_paper, jsonb_build_object('template_id', v_tpl, 'items', jsonb_build_array(jsonb_build_object('ai_question_id', v_ids ->> 0))));
  assert public.paper_render_data(v_paper) #>> '{branding,institution}' = 'B', 'picked template';

  -- marking
  insert into public.marking_submissions (user_id, generated_paper_id, label, page_count, consent_by, expires_at)
  values (auth.uid(), v_paper, 'mock 1', 2, 'adult_student', now() + interval '1 year') returning id into v_tpl;
  insert into ids values ('sub', v_tpl);
  assert (select expires_at <= now() + interval '7 days' from public.marking_submissions where id = v_tpl), 'never longer than 7 days';
  update public.marking_submissions set expires_at = now() + interval '1 year', status = 'done', reading = '{"a":1}', photos_deleted_at = now() where id = v_tpl;
  assert (select expires_at <= now() + interval '7 days' and reading is null from public.marking_submissions where id = v_tpl), 'expiry is fixed, reading cleared';
  assert jsonb_array_length(public.marking_source(v_tpl)) = 1, 'marking source has the AI question';
  r := public.ai_begin_request(null, 'grade');
  assert (r ->> 'credits_left')::int = 195, 'marking costs three';
  assert (public.ai_credits() ->> 'left')::int = 195, 'credits agree';
end $$;

-- another premium user sees none of it
select tests.login('c3000000-0000-4000-8000-0000000000c3');
do $$
declare v uuid := (select v from ids where k = 'aq');
begin
  assert (select count(*) from public.ai_generated_questions) = 0, 'no foreign AI questions';
  assert (select count(*) from public.marking_submissions) = 0, 'no foreign submissions';
  perform tests.expect_error(format('select public.marking_source(%L)', (select x.v from ids x where k = 'sub')), 'P0002', 'foreign submission');
  perform tests.expect_error(format('select public.ai_edit_question(%L, %L, 4, null, null)', v, '{"stem":"x","parts":[]}'), 'P0002', 'foreign edit');
  perform tests.expect_error(format('select public.save_paper(null, %L)', jsonb_build_object('syllabus_version_id', (select x.v from ids x where k = 'ver'),
    'items', jsonb_build_array(jsonb_build_object('ai_question_id', v)))), '23514', 'foreign AI question in a paper');
  perform tests.expect_error(format($q$insert into public.marking_submissions (user_id, generated_paper_id, label, page_count, consent_by) values (auth.uid(), %L, 'x', 1, 'adult_student')$q$,
    (select x.v from ids x where k = 'paper')), '42501', 'foreign paper');
  perform tests.expect_error('select public.student_work_to_delete()', '42501', 'cleanup list is private');
end $$;
select tests.logout();

-- the daily cap stops everybody with its own code
update public.app_settings set value = '1' where key = 'ai.daily_requests';
select tests.login('c3000000-0000-4000-8000-0000000000c3');
select tests.expect_error($$select public.ai_begin_request(null, 'solution')$$, 'AIDAY', 'daily cap');
select tests.logout();
rollback;
