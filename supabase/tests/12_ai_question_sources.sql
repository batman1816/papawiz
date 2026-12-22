-- The premium list of source questions to remake, and the user's own AI questions (migration 034).
begin;
\ir _helpers.sql
create temp table ids (k text primary key, v uuid) on commit drop;
grant all on ids to public;

insert into auth.users (id, email, email_confirmed_at) values
  ('a1000000-0000-4000-8000-0000000000a1', 'prem@example.com', now()),
  ('b2000000-0000-4000-8000-0000000000b2', 'free@example.com', now());
insert into public.subscriptions (user_id, plan_id, status, current_period_start)
select 'a1000000-0000-4000-8000-0000000000a1', (select id from public.plans where slug = 'premium'), 'active', now();

-- one approved question of the seed becomes a plain-text, figure-free one under a topic, another one a figure question
insert into ids select 'q', id from public.questions where status = 'approved' order by id limit 1;
insert into ids select 'q2', id from public.questions where status = 'approved' and id <> (select v from ids where k = 'q') order by id limit 1;
insert into ids select 'ver', syllabus_version_id from public.questions where id = (select v from ids where k = 'q');
update public.questions set stem = '{"v":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"Work out   the value of 3 + 4."}]}]}'::jsonb,
  total_marks = 2 where id = (select v from ids where k = 'q');
update public.questions set stem = '{"v":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"The diagram shows a triangle."}]}]}'::jsonb
  where id = (select v from ids where k = 'q2');
insert into public.question_assets (question_id, kind, storage_path, mime_type)
select v, 'page_crop', 't/' || k || '.pdf', 'application/pdf' from ids where k in ('q', 'q2');

-- free and signed-out people are refused
select tests.login('b2000000-0000-4000-8000-0000000000b2');
select tests.expect_error(format($$select public.ai_source_candidates(%L)$$, (select v from ids where k = 'ver')), '42501', 'free');
select tests.login_anon();
select tests.expect_error(format($$select public.ai_source_candidates(%L)$$, (select v from ids where k = 'ver')), '42501', 'signed out');
select tests.expect_error($$select public.ai_my_questions()$$, null, 'signed out mine');

select tests.login('a1000000-0000-4000-8000-0000000000a1');
do $$
declare
  r jsonb; v_ver uuid := (select v from ids where k = 'ver'); v_q uuid := (select v from ids where k = 'q');
  v_q2 uuid := (select v from ids where k = 'q2'); it jsonb; v_req jsonb; v_save jsonb; v_node uuid; mine jsonb;
begin
  r := public.ai_source_candidates(v_ver, null, 50, 0);
  assert (r ->> 'total')::int >= 1, 'something to pick: ' || r::text;
  assert exists (select 1 from jsonb_array_elements(r -> 'items') e where e ->> 'id' = v_q::text), 'the plain question is listed';
  assert not exists (select 1 from jsonb_array_elements(r -> 'items') e where e ->> 'id' = v_q2::text), 'a figure question is not listed';
  select e into it from jsonb_array_elements(r -> 'items') e where e ->> 'id' = v_q::text;
  assert it ->> 'preview' = 'Work out the value of 3 + 4.', 'short, tidy preview: ' || (it ->> 'preview');
  assert (it ->> 'marks')::int > 0, 'marks come through';
  assert length(it::text) < 1000, 'only a preview, never the whole question';

  -- paging
  r := public.ai_source_candidates(v_ver, null, 1, 0);
  assert jsonb_array_length(r -> 'items') = 1, 'page of one';
  assert (public.ai_source_candidates(v_ver, null, 1, 1000000) -> 'items') = '[]'::jsonb, 'past the end is empty';

  -- a topic keeps only its questions (and what is under it)
  select qt.syllabus_node_id into v_node from public.question_topics qt where qt.question_id = v_q limit 1;
  if v_node is not null then
    r := public.ai_source_candidates(v_ver, v_node, 50, 0);
    assert exists (select 1 from jsonb_array_elements(r -> 'items') e where e ->> 'id' = v_q::text), 'topic keeps its question';
  end if;
  assert (public.ai_source_candidates(v_ver, gen_random_uuid(), 50, 0) ->> 'total')::int = 0, 'an unknown topic has none';

  -- the user's own AI questions, with their source
  v_req := public.ai_begin_request(v_q, 'generate', '{"count":1}');
  v_save := public.ai_save_questions((v_req ->> 'request_id')::uuid,
    '[{"content":{"v":1,"stem":"Work out 5 + 6.","parts":[],"based_on":"0580 Q1"},"total_marks":2,"validation_status":"passed"}]'::jsonb);
  perform public.ai_finish_request((v_req ->> 'request_id')::uuid, true, 'p', 'm', 1, 1, 1);
  mine := public.ai_my_questions();
  assert jsonb_array_length(mine) = 1, 'one AI question';
  assert mine #>> '{0,syllabus_version_id}' = v_ver::text, 'its syllabus is known';
  assert mine #>> '{0,subject}' is not null, 'its subject is known';
  assert mine #>> '{0,content,based_on}' = '0580 Q1', 'extra content keys survive';
  assert mine #> '{0,in_papers}' = '[]'::jsonb, 'not in a paper yet';
  perform public.save_paper(null, jsonb_build_object('title', 'P', 'syllabus_version_id', v_ver,
    'items', jsonb_build_array(jsonb_build_object('ai_question_id', v_save ->> 0, 'marks_override', 3))));
  mine := public.ai_my_questions();
  assert mine #>> '{0,in_papers,0,title}' = 'P', 'the paper that uses it is listed';
end $$;

-- somebody else sees none of it
select tests.login('b2000000-0000-4000-8000-0000000000b2');
do $$ begin assert public.ai_my_questions() = '[]'::jsonb, 'other people see nothing'; end $$;

rollback;
