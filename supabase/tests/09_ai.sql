-- Premium AI worked solutions (migrations 025-026): who may call what, the credit cap and refunds,
-- the shared solution cache, figure detection and what paper_render_data shows.
begin;
\ir _helpers.sql

create temporary table ids (k text primary key, v uuid);
grant select, insert, update on ids to public;

-- a = premium, b = free, ad = admin (tests helper users)
do $$
declare
  a      uuid := '00000000-0000-4000-8000-00000000000a';
  b      uuid := '00000000-0000-4000-8000-00000000000b';
  v_q1   uuid;
  v_q2   uuid;
  v_q3   uuid;
  v_q4   uuid;
  v_ver  uuid;
  v_pa   uuid;
  v_pb   uuid;
begin
  insert into public.subscriptions (user_id, plan_id, status, current_period_start, current_period_end)
  values (a, (select id from public.plans where slug = 'premium'), 'active', now() - interval '1 day', now() + interval '29 days');

  v_q1 := tests.new_question('AI1', 'approved');   -- plain text + a formula in part (b)
  v_q2 := tests.new_question('AI2', 'approved');   -- stem will mention a diagram
  v_q3 := tests.new_question('AI3', 'approved');   -- will get an image asset, no figure words
  v_q4 := tests.new_question('AI4', 'draft');      -- not approved: not available
  update public.questions set stem = '{"v":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"Look at the diagram of a cube."}]}]}' where id = v_q2;
  select syllabus_version_id into v_ver from public.questions where id = v_q1;

  -- mark scheme for q1: one approved (with a formula), one draft that must not reach the model
  insert into public.mark_schemes (question_id, part_id, content, marks, status)
  values (v_q1, (select id from public.question_parts where question_id = v_q1 and label = 'b'),
          '{"v":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"Answer: "},{"type":"math","tex":"\\frac{1}{2}"}]}]}', 3, 'approved'),
         (v_q1, null, '{"v":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"DRAFT DO NOT USE"}]}]}', 1, 'draft');

  insert into public.question_assets (question_id, kind, storage_path, mime_type)
  values (v_q3, 'diagram', 'tests/ai3.png', 'image/png');
  -- every real question has its own printable crop: that alone is not a figure (migration 030)
  insert into public.question_assets (question_id, kind, storage_path, mime_type)
  values (v_q1, 'page_crop', 'tests/ai1.pdf', 'application/pdf');

  insert into public.generated_papers (user_id, title, syllabus_version_id) values (a, 'Premium paper', v_ver) returning id into v_pa;
  insert into public.generated_papers (user_id, title, syllabus_version_id) values (b, 'Free paper', v_ver) returning id into v_pb;
  insert into public.generated_paper_items (paper_id, position, question_id) values
    (v_pa, 1, v_q1), (v_pa, 2, v_q2), (v_pa, 3, v_q3),
    (v_pb, 1, v_q1);

  insert into ids values ('q1', v_q1), ('q2', v_q2), ('q3', v_q3), ('q4', v_q4), ('pa', v_pa), ('pb', v_pb);
end $$;

-- free user: refused everywhere
select tests.login('00000000-0000-4000-8000-00000000000b');
select tests.expect_error(format('select public.ai_begin_request(%L, ''solution'')', (select v from ids where k = 'q1')), '42501', 'free begin');
select tests.expect_error(format('select public.ai_source_question(%L)', (select v from ids where k = 'q1')), '42501', 'free source');
select tests.expect_error('select public.ai_active_config()', '42501', 'free config');
select tests.expect_error(format('select public.ai_paper_solution_status(%L)', (select v from ids where k = 'pb')), '42501', 'free status');
select tests.logout();

select tests.login_anon();
select tests.expect_error(format('select public.ai_source_question(%L)', (select v from ids where k = 'q1')), '42501', 'anon source');
select tests.logout();

-- premium user: the question text comes with formulas, only approved mark schemes, and the figure flag
select tests.login('00000000-0000-4000-8000-00000000000a');
do $$
declare
  s jsonb;
begin
  s := public.ai_source_question((select v from ids where k = 'q1'));
  assert s ->> 'stem' like '%Zebra stem text%', 'stem text comes back';
  assert jsonb_array_length(s -> 'parts') = 2, 'both parts';
  assert (s -> 'parts' -> 1 -> 'content' -> 'blocks' -> 0 -> 'inlines' -> 0 ->> 'tex') = 'x^2', 'formula kept as raw content';
  assert jsonb_array_length(s -> 'mark_scheme') = 1, 'only the approved mark scheme: ' || (s -> 'mark_scheme')::text;
  assert (s -> 'mark_scheme' -> 0 -> 'content' -> 'blocks' -> 0 -> 'inlines' -> 1 ->> 'tex') = '\frac{1}{2}', 'mark scheme formula kept';
  assert (s ->> 'has_figure')::boolean = false, 'plain question has no figure';
  assert (s ->> 'total_marks')::int = 5, 'total marks';

  assert (public.ai_source_question((select v from ids where k = 'q2')) ->> 'has_figure')::boolean, 'diagram in the text means figure';
  assert (public.ai_source_question((select v from ids where k = 'q3')) ->> 'has_figure')::boolean, 'an image asset means figure';
  assert public.ai_active_config() is null, 'no model chosen yet';
end $$;
select tests.expect_error('select public.ai_source_question(gen_random_uuid())', 'P0002', 'unknown question');
select tests.expect_error(format('select public.ai_source_question(%L)', (select v from ids where k = 'q4')), 'P0002', 'draft question is not available');
select tests.expect_error($$select public.ai_begin_request(null, 'poem')$$, '22023', 'unknown kind');
select tests.logout();

-- credit cap: a small monthly limit through an override, a failed request gives its credit back
insert into public.entitlement_overrides (user_id, feature_key, granted, limit_value, reason)
values ('00000000-0000-4000-8000-00000000000a', 'ai.monthly_credits', true, 3, 'test cap');

select tests.login('00000000-0000-4000-8000-00000000000a');
do $$
declare
  q1 uuid := (select v from ids where k = 'q1');
  q2 uuid := (select v from ids where k = 'q2');
  r  jsonb;
begin
  r := public.ai_begin_request(q1, 'solution', '{"paper":"x"}');
  insert into ids values ('r1', (r ->> 'request_id')::uuid);
  assert (r ->> 'credits_left')::int = 2, 'one credit used: ' || r::text;
  assert (select status::text || credits_charged from public.ai_generation_requests where id = (r ->> 'request_id')::uuid) = 'running1', 'request is running and charged';
  assert (select options ->> 'kind' from public.ai_generation_requests where id = (r ->> 'request_id')::uuid) = 'solution', 'kind recorded';

  r := public.ai_begin_request(q2, 'solution');
  insert into ids values ('r2', (r ->> 'request_id')::uuid);
  assert (r ->> 'credits_left')::int = 1, 'two credits used';
  r := public.ai_begin_request(q1, 'generate');
  insert into ids values ('rg', (r ->> 'request_id')::uuid);
  assert (r ->> 'credits_left')::int = 0, 'cap reached';
end $$;
select tests.expect_error(format('select public.ai_begin_request(%L, ''solution'')', (select v from ids where k = 'q1')), '53400', 'over the cap');

do $$
begin
  -- a failure frees its credit
  perform public.ai_finish_request((select v from ids where k = 'r2'), false, 'openai-compatible', 'test-model', 10, 0, 5, 'bad_output: not json');
  assert (select status::text || credits_charged from public.ai_generation_requests where id = (select v from ids where k = 'r2')) = 'failed0', 'failed request refunded';
  assert (select error from public.ai_generation_requests where id = (select v from ids where k = 'r2')) = 'bad_output: not json', 'error kept';
  insert into ids values ('r3', ((public.ai_begin_request((select v from ids where k = 'q2'), 'solution')) ->> 'request_id')::uuid);
end $$;
select tests.expect_error(format('select public.ai_begin_request(%L, ''solution'')', (select v from ids where k = 'q1')), '53400', 'over the cap again');

-- saving a solution: only with an open solution request for that very question
select tests.expect_error(format('select public.ai_save_solution(%L, ''sol-1'', %L, %L)', (select v from ids where k = 'q2'),
  '{"v":1,"steps":[{"part":null,"text":"x"}],"final":[]}', (select v from ids where k = 'r1')), '42501', 'request is for another question');
select tests.expect_error(format('select public.ai_save_solution(%L, ''sol-1'', %L, %L)', (select v from ids where k = 'q1'),
  '{"v":1,"steps":[{"part":null,"text":"x"}],"final":[]}', (select v from ids where k = 'rg')), '42501', 'a generate request cannot save a solution');
select tests.expect_error(format('select public.ai_save_solution(%L, ''sol-1'', %L, %L)', (select v from ids where k = 'q1'),
  '{"v":1,"steps":[{"part":null,"text":"x"}],"final":[]}', (select v from ids where k = 'r2')), '42501', 'a finished request cannot save');
select tests.expect_error(format('select public.ai_save_solution(%L, ''sol-1'', %L, gen_random_uuid())', (select v from ids where k = 'q1'),
  '{"v":1,"steps":[{"part":null,"text":"x"}],"final":[]}'), '42501', 'no such request');
select tests.expect_error(format('select public.ai_save_solution(%L, ''sol-1'', %L, %L)', (select v from ids where k = 'q1'),
  '{"v":1,"steps":[],"final":[]}', (select v from ids where k = 'r1')), '22023', 'no steps');
select tests.expect_error(format('select public.ai_save_solution(%L, ''sol-1'', %L, %L)', (select v from ids where k = 'q1'),
  '{"v":1,"steps":"nope","final":[]}', (select v from ids where k = 'r1')), '22023', 'steps not an array');
select tests.expect_error(format('select public.ai_save_solution(%L, ''sol-1'', %L, %L)', (select v from ids where k = 'q1'),
  '{"v":1,"steps":[{"part":7,"text":"x"}],"final":[]}', (select v from ids where k = 'r1')), '22023', 'part must be text');
select tests.expect_error(format('select public.ai_save_solution(%L, ''sol-1'', %L, %L)', (select v from ids where k = 'q1'),
  '{"v":1,"steps":[{"part":null,"text":""}],"final":[]}', (select v from ids where k = 'r1')), '22023', 'empty step text');

-- somebody else's request is no use
select tests.login('00000000-0000-4000-8000-00000000000b');
select tests.expect_error(format('select public.ai_save_solution(%L, ''sol-1'', %L, %L)', (select v from ids where k = 'q1'),
  '{"v":1,"steps":[{"part":null,"text":"x"}],"final":[]}', (select v from ids where k = 'r1')), '42501', 'not your request');
do $$ begin
  perform public.ai_finish_request((select v from ids where k = 'r1'), false, 'x', 'x', 0, 0, 0, 'hijack');
  assert not exists (select 1 from public.ai_generation_requests), 'other user reads none of these requests (a later check proves the hijack closed nothing)';
end $$;
select tests.login('00000000-0000-4000-8000-00000000000a');

do $$
declare
  q1 uuid := (select v from ids where k = 'q1');
begin
  assert (select count(*) from public.ai_solutions) = 0, 'nothing cached yet';
  perform public.ai_save_solution(q1, 'sol-1', '{"v":1,"steps":[{"part":"AI1(a)","text":"2 x 3 = 6"}],"final":[{"part":"AI1(a)","text":"6"}]}', (select v from ids where k = 'r1'));
  assert (select count(*) from public.ai_solutions where question_id = q1) = 1, 'saved';
  assert (select created_by from public.ai_solutions where question_id = q1) = '00000000-0000-4000-8000-00000000000a', 'creator recorded';
  -- a premium (non-staff) user cannot overwrite what is cached for everybody
  perform public.ai_save_solution(q1, 'sol-1', '{"v":1,"steps":[{"part":null,"text":"POISON"}],"final":[]}', (select v from ids where k = 'r1'));
  assert (select content -> 'steps' -> 0 ->> 'text' from public.ai_solutions where question_id = q1) = '2 x 3 = 6', 'cached solution not replaced by a user';
  perform public.ai_finish_request((select v from ids where k = 'r1'), true, 'openai-compatible', 'test-model', 120, 80, 900);
  assert (select status::text || credits_charged || input_tokens || output_tokens from public.ai_generation_requests where id = (select v from ids where k = 'r1')) = 'succeeded1' || 120 || 80, 'finished and charged';
  -- closing an already closed request changes nothing
  perform public.ai_finish_request((select v from ids where k = 'r1'), false, 'x', 'x', 0, 0, 0, 'late');
  assert (select status::text from public.ai_generation_requests where id = (select v from ids where k = 'r1')) = 'succeeded', 'closed stays closed';
  perform public.ai_finish_request((select v from ids where k = 'r3'), false, 'openai-compatible', 'test-model', 10, 0, 5, 'bad_output: again');
  perform public.ai_finish_request((select v from ids where k = 'rg'), false, 'openai-compatible', 'test-model', 10, 0, 5, 'upstream: down');
end $$;
select tests.expect_error(format('select public.ai_save_solution(%L, ''sol-1'', %L, %L)', (select v from ids where k = 'q1'),
  '{"v":1,"steps":[{"part":null,"text":"x"}],"final":[]}', (select v from ids where k = 'r1')), '42501', 'closed request cannot save');

-- who can read the cache and what a paper shows
do $$
declare
  d jsonb;
begin
  assert (select count(*) from public.ai_solutions) = 1, 'entitled user reads the cache';
  d := public.paper_render_data((select v from ids where k = 'pa'));
  assert d -> 'items' -> 0 -> 'solution' -> 'steps' -> 0 ->> 'text' = '2 x 3 = 6', 'premium owner gets the solution';
  assert jsonb_typeof(d -> 'items' -> 1 -> 'solution') = 'null' or d -> 'items' -> 1 -> 'solution' is null, 'uncached question has none';
end $$;

-- paper status: one call, no model
do $$
declare
  s jsonb;
begin
  s := public.ai_paper_solution_status((select v from ids where k = 'pa'));
  assert jsonb_array_length(s -> 'items') = 3, 'three past-paper questions';
  assert (s -> 'items' -> 0 ->> 'has_solution')::boolean, 'q1 has a solution';
  assert not (s -> 'items' -> 0 ->> 'has_figure')::boolean, 'q1 not a figure';
  assert (s -> 'items' -> 1 ->> 'has_figure')::boolean, 'q2 needs its diagram';
  assert (s -> 'items' -> 2 ->> 'has_figure')::boolean, 'q3 has an image';
  assert (s -> 'items' -> 1 ->> 'gave_up')::boolean, 'q2 failed twice with bad_output: gave up';
  assert not (s -> 'items' -> 0 ->> 'gave_up')::boolean, 'q1 did not';
  assert (s ->> 'credits_left')::int = 2, 'limit 3, one still charged: ' || s::text;
end $$;
select tests.expect_error(format('select public.ai_paper_solution_status(%L)', (select v from ids where k = 'pb')), 'P0002', 'not your paper');
select tests.expect_error('select public.ai_paper_solution_status(gen_random_uuid())', 'P0002', 'no such paper');

-- the free user sees neither the cache nor the solution
select tests.login('00000000-0000-4000-8000-00000000000b');
do $$
declare
  d jsonb;
begin
  assert (select count(*) from public.ai_solutions) = 0, 'free user reads no solutions';
  d := public.paper_render_data((select v from ids where k = 'pb'));
  assert jsonb_array_length(d -> 'items') = 1, 'own paper renders';
  assert jsonb_typeof(d -> 'items' -> 0 -> 'solution') = 'null' or d -> 'items' -> 0 -> 'solution' is null, 'free user gets no solution';
  assert jsonb_typeof(public.paper_render_data((select v from ids where k = 'pa'))) is null, 'cannot render somebody else''s paper';
end $$;

-- staff: may replace a cached solution, requests are free, can read everything
select tests.login('00000000-0000-4000-8000-0000000000ad');
do $$
declare
  q1 uuid := (select v from ids where k = 'q1');
  r  jsonb;
begin
  r := public.ai_begin_request(q1, 'solution');
  assert (select credits_charged from public.ai_generation_requests where id = (r ->> 'request_id')::uuid) = 0, 'staff are not charged';
  perform public.ai_save_solution(q1, 'sol-1', '{"v":1,"steps":[{"part":null,"text":"fixed by staff"}],"final":[]}', (r ->> 'request_id')::uuid);
  assert (select content -> 'steps' -> 0 ->> 'text' from public.ai_solutions where question_id = q1) = 'fixed by staff', 'staff can replace';
  assert (select count(*) from public.ai_generation_requests) >= 5, 'staff read every request';
  assert (select content -> 'steps' -> 0 ->> 'text' from public.ai_solutions where question_id = q1) = 'fixed by staff', 'staff see solutions';
  assert public.paper_render_data((select v from ids where k = 'pa')) is null, 'staff cannot print someone else''s paper (migration 028)';
  assert public.ai_source_question(q1) ->> 'stem' like '%Zebra%', 'staff read the source';
end $$;

-- provider config: ai_active_config only shows the active model, admins manage it
do $$
begin
  insert into public.ai_provider_configs (name, provider, model, purpose, is_active)
  values ('default', 'openai-compatible', 'gemini-test', 'generate', true);
  assert public.ai_active_config() = '{"provider":"openai-compatible","model":"gemini-test"}'::jsonb, 'admin sets the model';
  insert into public.ai_provider_configs (name, provider, model, purpose, is_active)
  values ('solution', 'openai-compatible', 'solver-test', 'solution', true);
  assert public.ai_active_config('solution') ->> 'model' = 'solver-test', 'solution has its own model';
  assert public.ai_active_config() ->> 'model' = 'gemini-test', 'generate is unchanged';
  delete from public.ai_provider_configs where name = 'solution';
end $$;
select tests.login('00000000-0000-4000-8000-00000000000a');
do $$ begin
  assert public.ai_active_config() ->> 'model' = 'gemini-test', 'premium user sees the active model';
end $$;
do $$ begin
  assert public.ai_active_config('solution') ->> 'model' = 'gemini-test', 'a task with no model uses the generate one';
  assert public.ai_active_config('grade') ->> 'model' = 'gemini-test', 'grade falls back too';
end $$;
select tests.expect_error($$insert into public.ai_provider_configs (name, provider, model, purpose) values ('x', 'y', 'z', 'generate')$$, '42501', 'users cannot write configs');
select tests.logout();

rollback;
