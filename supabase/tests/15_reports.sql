-- Question reports and the review queue at scale (migration 039).
begin;
\ir _helpers.sql
create temp table ids (k text primary key, v uuid);
grant all on ids to public;

insert into auth.users (id) values
  ('00000000-0000-4000-8000-0000000000c1'),
  ('00000000-0000-4000-8000-0000000000c2');

-- a past-paper question that students use, and an AI question that belongs to user a
do $$
declare v_q uuid := tests.new_question('RP1', 'approved'); v_req uuid; v_ai uuid;
begin
  insert into ids values ('q', v_q);
  insert into public.question_assets (question_id, kind, storage_path, mime_type) values (v_q, 'page_crop', 't/rp1.pdf', 'application/pdf');
  insert into public.ai_generation_requests (user_id, options, status, credits_charged)
  values ('00000000-0000-4000-8000-00000000000a', '{"kind":"generate"}'::jsonb, 'running', 0) returning id into v_req;
  insert into public.ai_generated_questions (request_id, user_id, content, total_marks, answers, mark_scheme)
  values (v_req, '00000000-0000-4000-8000-00000000000a',
          '{"v":1,"stem":"Secret stem about Rahim","parts":[{"label":"a","text":"Find x","marks":2}]}', 2,
          '{"v":1,"entries":[{"part":"a","text":"x = 4"}]}', '{"v":1,"entries":[{"part":"a","text":"4","marks":2}]}')
  returning id into v_ai;
  insert into ids values ('ai', v_ai);
end $$;

-- ---- sending a report
select tests.login('00000000-0000-4000-8000-00000000000a');
do $$
declare q uuid := (select v from ids where k = 'q'); r jsonb;
begin
  r := public.report_question(q, null, array['wrong_marks', 'picture_cut_off'], '  the marks look off  ', false);
  assert r ? 'id', 'a report id comes back';
  assert (select count(*) from public.question_reports) = 1, 'a sees their own report';
  assert (select note from public.question_reports) = 'the marks look off', 'note is trimmed';
end $$;
select tests.expect_error(format('select public.report_question(%L, null, array[''other''])', (select v from ids where k = 'q')), '23505', 'one open report per person per question');
select tests.expect_error(format('select public.report_question(%L, null, array[''spam''])', (select v from ids where k = 'q')), '22023', 'unknown reason');
select tests.expect_error(format('select public.report_question(%L, null, array[]::text[])', (select v from ids where k = 'q')), '22023', 'no reason');
select tests.expect_error(format('select public.report_question(%L, null, array[''other''], repeat(''x'', 501))', (select v from ids where k = 'q')), '22023', 'note too long');
select tests.expect_error('select public.report_question(gen_random_uuid(), null, array[''other''])', 'P0002', 'unknown question');
select tests.expect_error('select public.report_question(null, null, array[''other''])', '22023', 'no target');
select tests.expect_error(format('select public.report_question(%L, %L, array[''other''])', (select v from ids where k = 'q'), (select v from ids where k = 'ai')), '22023', 'two targets');
-- one person twice does not flag the question
select tests.logout();
do $$ begin assert (select status::text from public.questions where id = (select v from ids where k = 'q')) = 'approved', 'one reporter: still approved'; end $$;

-- ---- row security
select tests.login('00000000-0000-4000-8000-00000000000b');
do $$ begin assert (select count(*) from public.question_reports) = 0, 'b does not see a''s report'; end $$;
select tests.expect_error(format($q$insert into public.question_reports (reporter_id, kind, question_id, reasons) values ('00000000-0000-4000-8000-00000000000a', 'past', %L, array['other'])$q$, (select v from ids where k = 'q')), '42501', 'cannot report as someone else');
select tests.expect_error(format($q$insert into public.question_reports (reporter_id, kind, ai_question_id, reasons) values ('00000000-0000-4000-8000-00000000000b', 'ai', %L, array['other'])$q$, (select v from ids where k = 'ai')), 'P0002', 'cannot report someone else''s AI question');
select tests.expect_error(format('select public.report_question(null, %L, array[''other''])', (select v from ids where k = 'ai')), 'P0002', 'cannot report someone else''s AI question (function)');
do $$ begin
  update public.question_reports set status = 'dismissed';
  assert (select count(*) from public.question_reports where status = 'dismissed') = 0, 'ordinary users change nothing';
end $$;
select tests.expect_error('select public.reports_queue()', '42501', 'queue is staff only');
select tests.expect_error('select public.review_facets()', '42501', 'facets are staff only');
select tests.expect_error(format('select public.question_fix_marks(%L, ''[]'')', (select v from ids where k = 'q')), '42501', 'fix marks is staff only');
select tests.logout();
select tests.login('00000000-0000-4000-8000-00000000000a');
select tests.expect_error(format($q$insert into public.question_reports (reporter_id, kind, ai_question_id, reasons, shared_text) values ('00000000-0000-4000-8000-00000000000a', 'ai', %L, array['other'], 'forged')$q$, (select v from ids where k = 'ai')), '42501', 'cannot forge a shared copy');
select tests.logout();
select tests.login_anon();
select tests.expect_error(format('select public.report_question(%L, null, array[''other''])', (select v from ids where k = 'q')), null, 'visitors cannot report');
select tests.logout();

-- ---- the automatic rule: a second person flags the question, AI questions are never touched
select tests.login('00000000-0000-4000-8000-00000000000b');
select public.report_question((select v from ids where k = 'q'), null, array['wrong_mark_scheme'], null, false);
select tests.logout();
do $$
declare q uuid := (select v from ids where k = 'q');
begin
  assert (select status::text from public.questions where id = q) = 'needs_review', 'two people: needs_review';
  assert (select count(*) from public.questions where id = q) = 1, 'never deleted';
  assert exists (select 1 from public.review_items where entity_type = 'question' and entity_id = q and reason = 'user_reports' and status = 'open'),
    'a user_reports flag explains why';
end $$;

-- AI reports: kept apart, no automatic change, text only when shared
select tests.login('00000000-0000-4000-8000-00000000000a');
select public.report_question(null, (select v from ids where k = 'ai'), array['ai_answer_wrong'], 'x is not 4', false);
select tests.logout();
select tests.login('00000000-0000-4000-8000-0000000000c1');
select tests.expect_error(format('select public.report_question(null, %L, array[''other''])', (select v from ids where k = 'ai')), 'P0002', 'c1 cannot report a AI question');
select tests.logout();
do $$
declare r jsonb; v_s text;
begin
  assert (select shared_text from public.question_reports where kind = 'ai') is null, 'not shared: no copy kept';
  assert (select count(*) from public.questions where provenance ->> 'origin' = 'ai') = 0, 'ai questions are not past-paper questions';
end $$;
select tests.login('00000000-0000-4000-8000-0000000000e2');   -- reviewer
do $$
declare r jsonb;
begin
  r := public.reports_queue();
  assert (r ->> 'total_questions')::int = 1 and (r ->> 'total_ai')::int = 1, 'queue counts: ' || r::text;
  assert (r -> 'questions' -> 0 ->> 'people')::int = 2, 'two different people';
  assert not (r::text like '%0000000000a%' or r::text like '%0000000000b%'), 'no reporter ids in the queue';
  assert (r -> 'ai' -> 0 -> 'shared_text') = 'null'::jsonb, 'AI text not shared: staff see none';
  assert (r::text not like '%Secret stem%'), 'staff never see a private AI question';
  assert (r -> 'questions' -> 0 -> 'reasons' ->> 'wrong_marks')::int = 1, 'reason counts';
  assert jsonb_array_length(r -> 'questions' -> 0 -> 'assets') = 1, 'the picture is listed';
end $$;
select tests.logout();

-- shared copy: built from the saved question
select tests.login('00000000-0000-4000-8000-00000000000a');
do $$
declare q uuid := (select v from ids where k = 'ai');
begin
  perform public.reports_resolve(null, (select id from public.question_reports where kind = 'ai'), 'dismiss');
exception when sqlstate '42501' then null;   -- a is not staff: refused
end $$;
select tests.logout();
update public.question_reports set status = 'dismissed' where kind = 'ai';
select tests.login('00000000-0000-4000-8000-00000000000a');
select public.report_question(null, (select v from ids where k = 'ai'), array['ai_answer_wrong'], null, true);
select tests.logout();
do $$
declare t text := (select shared_text from public.question_reports where kind = 'ai' and status = 'open');
begin
  assert t like '%Secret stem about Rahim%' and t like '%(a) Find x [2]%' and t like '%x = 4%', 'shared copy has stem, parts and answer: ' || t;
end $$;

-- ---- staff actions
select tests.login('00000000-0000-4000-8000-0000000000e2');
do $$
declare q uuid := (select v from ids where k = 'q'); r jsonb; v_part uuid;
begin
  -- fix marks: parts change, the total follows, the audit log has it
  select id into v_part from public.question_parts where question_id = q and label = 'a';
  r := public.question_fix_marks(q, jsonb_build_array(jsonb_build_object('id', v_part, 'marks', 4)), true);
  assert (r ->> 'total')::int = 7, 'total follows the parts: ' || r::text;
  assert (select count(*) from public.question_reports where question_id = q and status = 'open') = 0, 'fixing marks closes the reports';
  assert (select resolution from public.question_reports where question_id = q limit 1) = 'marks_fixed', 'resolution recorded';
end $$;
select tests.expect_error(format('select public.question_fix_marks(%L, ''[{"id":"%s","marks":-1}]'')', (select v from ids where k = 'q'), gen_random_uuid()), '22023', 'bad marks');
select tests.expect_error(format('select public.question_fix_marks(%L, ''[{"id":"%s","marks":2}]'')', (select v from ids where k = 'q'), gen_random_uuid()), 'P0002', 'part of another question');
select tests.logout();
do $$ begin
  assert exists (select 1 from public.audit_log where table_name = 'question_parts' and actor_id = '00000000-0000-4000-8000-0000000000e2'
                 and (after ->> 'marks')::int = 4), 'the audit trail records who changed the marks';
end $$;

-- approve again closes reports; send to review and dismiss work
select tests.login('00000000-0000-4000-8000-0000000000e2');
select public.reports_resolve(null, (select id from public.question_reports where kind = 'ai' and status = 'open'), 'resolved');
select tests.expect_error(format('select public.reports_resolve(%L, null, ''dismiss'')', (select v from ids where k = 'q')), 'P0002', 'nothing open any more');
select tests.expect_error(format('select public.reports_resolve(%L, %L, ''dismiss'')', (select v from ids where k = 'q'), gen_random_uuid()), '22023', 'one target only');
select tests.logout();

do $$
declare q uuid := tests.new_question('RP2', 'approved');
begin
  insert into ids values ('q2', q);
  insert into public.question_assets (question_id, kind, storage_path, mime_type) values (q, 'page_crop', 't/rp2.pdf', 'application/pdf');
end $$;
select tests.login('00000000-0000-4000-8000-00000000000a');
select public.report_question((select v from ids where k = 'q2'), null, array['wrong_topic'], null, false);
select tests.logout();
select tests.login('00000000-0000-4000-8000-0000000000e2');
select public.reports_resolve((select v from ids where k = 'q2'), null, 'send_to_review');
do $$ begin
  assert (select status::text from public.questions where id = (select v from ids where k = 'q2')) = 'needs_review', 'sent to review';
  assert (select count(*) from public.question_reports where question_id = (select v from ids where k = 'q2') and resolution = 'sent_to_review') = 1, 'report closed';
end $$;
select tests.logout();

-- reviewer approves it: its open reports close as "reviewed"
select tests.login('00000000-0000-4000-8000-00000000000b');
select public.report_question((select v from ids where k = 'q'), null, array['other'], null, false);
select tests.logout();
select tests.login('00000000-0000-4000-8000-0000000000c1');
select public.report_question((select v from ids where k = 'q'), null, array['other'], null, false);
select tests.logout();
do $$
declare q uuid := (select v from ids where k = 'q');
begin
  assert (select status::text from public.questions where id = q) = 'needs_review', 'flagged again';
  update public.questions set status = 'approved', verified_at = now() where id = q;
  assert (select count(*) from public.question_reports where question_id = q and status = 'open') = 0, 'approving closes the open reports';
  assert exists (select 1 from public.question_reports where question_id = q and resolution = 'reviewed'), 'closed as reviewed';
end $$;

-- rejecting closes them too
select tests.login('00000000-0000-4000-8000-00000000000b');
select public.report_question((select v from ids where k = 'q2'), null, array['other'], null, false);
select tests.logout();
do $$ declare q uuid := (select v from ids where k = 'q2'); begin
  update public.questions set status = 'rejected' where id = q;
  assert (select count(*) from public.question_reports where question_id = q and status = 'open') = 0, 'rejecting closes the open reports';
end $$;

-- ---- 40 reports a day, through the function and through a direct insert
do $$
declare i int; q uuid;
begin
  for i in 1..41 loop
    q := tests.new_question('LIM' || i, 'approved');
    insert into ids values ('lim' || i, q);
  end loop;
end $$;
select tests.login('00000000-0000-4000-8000-0000000000c2');
do $$
declare i int;
begin
  for i in 1..40 loop
    perform public.report_question((select v from ids where k = 'lim' || i), null, array['other'], null, false);
  end loop;
  assert (select count(*) from public.question_reports) = 40, 'forty went through';
end $$;
select tests.expect_error(format('select public.report_question(%L, null, array[''other''])', (select v from ids where k = 'lim41')), '53400', '41st through the function');
select tests.expect_error(format($q$insert into public.question_reports (reporter_id, kind, question_id, reasons) values ('00000000-0000-4000-8000-0000000000c2', 'past', %L, array['other'])$q$, (select v from ids where k = 'lim41')), '53400', '41st by direct insert');
select tests.logout();
-- yesterday's reports do not count
alter table public.question_reports disable trigger question_reports_guard;   -- the guard keeps created_at; the test needs old rows
update public.question_reports set created_at = now() - interval '2 days' where reporter_id = '00000000-0000-4000-8000-0000000000c2';
alter table public.question_reports enable trigger question_reports_guard;
select tests.login('00000000-0000-4000-8000-0000000000c2');
select public.report_question((select v from ids where k = 'lim41'), null, array['other'], null, false);
select tests.logout();

-- ---- review queue: filters, counts, bulk apply, undo
do $$
declare i int; q uuid;
begin
  for i in 1..5 loop
    q := tests.new_question('RV' || i, 'needs_review');
    insert into ids values ('rv' || i, q);
    if i <> 5 then
      insert into public.question_assets (question_id, kind, storage_path, mime_type) values (q, 'page_crop', 't/rv' || i || '.pdf', 'application/pdf');
    end if;
  end loop;
  insert into public.review_items (entity_type, entity_id, reason, details) values
    ('question', (select v from ids where k = 'rv1'), 'zz_flag_a', '{"x":1}'),
    ('question', (select v from ids where k = 'rv2'), 'zz_flag_b', '{}');
end $$;
select tests.login('00000000-0000-4000-8000-0000000000e2');
do $$
declare f jsonb; l jsonb; a jsonb; u jsonb; b uuid; n_all int; n_ok int;
begin
  f := public.review_facets();
  n_all := (f ->> 'total')::int; n_ok := (f ->> 'approvable')::int;
  assert n_all >= 5, 'facets total: ' || f::text;
  assert n_ok = n_all - (select count(*) from public.questions q where q.status = 'needs_review' and not public.review_approvable(q.id)), 'approvable excludes no-crop';
  assert jsonb_array_length(f -> 'subjects') >= 1 and jsonb_array_length(f -> 'boards') >= 1, 'subjects and boards listed';
  assert exists (select 1 from jsonb_array_elements(f -> 'reasons') e where e ->> 'reason' = 'zz_flag_b' and (e ->> 'n')::int = 1), 'reason counts';
  assert (public.review_facets(null, null, null, 'zz_flag_b') ->> 'total')::int = 1, 'reason filter narrows the count';

  l := public.review_list(null, null, null, 'zz_flag_a', 20, 0);
  assert (l ->> 'total')::int = 1 and jsonb_array_length(l -> 'items') = 1, 'list by reason';
  assert (l -> 'items' -> 0 ->> 'id')::uuid = (select v from ids where k = 'rv1'), 'right question';
  assert jsonb_array_length(l -> 'items' -> 0 -> 'assets') = 1 and jsonb_array_length(l -> 'items' -> 0 -> 'parts') = 2, 'assets and markable parts come with it';
  assert jsonb_array_length(public.review_list(null, null, null, null, 2, 0) -> 'items') = 2, 'paging: limit';
  assert (public.review_list(null, null, null, null, 2, 0) -> 'items' -> 0 ->> 'id') <> (public.review_list(null, null, null, null, 2, 2) -> 'items' -> 0 ->> 'id'), 'paging: offset';

  -- the number must match
  begin
    perform public.review_apply('approve', null, null, null, 'zz_flag_a', 2, 'test');
    assert false, 'a wrong expected number must fail';
  exception when sqlstate 'RVCNT' then null; end;
  a := public.review_apply('approve', null, null, null, 'zz_flag_a', 1, 'reason: low confidence');
  assert (a ->> 'changed')::int = 1, 'approved one';
  b := (a ->> 'batch_id')::uuid;
  assert (select status::text from public.questions where id = (select v from ids where k = 'rv1')) = 'approved', 'rv1 approved';
  assert (select verified_by from public.questions where id = (select v from ids where k = 'rv1')) = '00000000-0000-4000-8000-0000000000e2', 'verified_by is the reviewer';
  assert not exists (select 1 from public.review_items where entity_id = (select v from ids where k = 'rv1') and status = 'open'), 'its flag was closed';
  assert (select cardinality(question_ids) from public.review_batches where id = b) = 1, 'the batch lists the ids';

  u := public.review_undo(b);
  assert (u ->> 'restored')::int = 1, 'undo restored it';
  assert (select status::text from public.questions where id = (select v from ids where k = 'rv1')) = 'needs_review', 'rv1 back in the queue';
  assert exists (select 1 from public.review_items where entity_id = (select v from ids where k = 'rv1') and status = 'open' and reason = 'zz_flag_a'), 'its flag is open again';
  begin
    perform public.review_undo(b);
    assert false, 'a batch can be undone once';
  exception when sqlstate '22023' then null; end;

  -- approve skips questions without a picture; reject takes everything in the filter
  a := public.review_apply('approve', null, null, null, 'none', (public.review_facets(null, null, null, 'none') ->> 'approvable')::int, 'no flags');
  assert (select status::text from public.questions where id = (select v from ids where k = 'rv5')) = 'needs_review', 'no picture: not approved';
  assert (select status::text from public.questions where id = (select v from ids where k = 'rv2')) = 'needs_review', 'flagged ones were outside the filter';
  a := public.review_apply('reject', null, null, null, 'zz_flag_b', 1, 'reject flagged');
  assert (select status::text from public.questions where id = (select v from ids where k = 'rv2')) = 'rejected', 'rejected';
  perform public.review_undo((a ->> 'batch_id')::uuid);
  assert (select status::text from public.questions where id = (select v from ids where k = 'rv2')) = 'needs_review', 'reject undone';
  -- someone changed it since: undo skips it
  a := public.review_apply('reject', null, null, null, 'zz_flag_b', 1, 'again');
  update public.questions set status = 'needs_review' where id = (select v from ids where k = 'rv2');
  assert (public.review_undo((a ->> 'batch_id')::uuid) ->> 'skipped')::int = 1, 'undo skips what moved on';
end $$;
select tests.logout();
select tests.login('00000000-0000-4000-8000-00000000000a');
do $$ begin assert (select count(*) from public.review_batches) = 0, 'ordinary users cannot read batches'; end $$;
select tests.expect_error('select public.review_apply(''approve'', null, null, null, null, 1)', '42501', 'apply is staff only');
select tests.expect_error('select public.review_undo(gen_random_uuid())', '42501', 'undo is staff only');
select tests.logout();

-- the importer's sentences become labels to filter on (migration 043)
do $$ begin
  assert public.review_reason_tags('zz_flag_a') = array['zz_flag_a'], 'plain keys stay';
  assert public.review_reason_tags('question marks sum to 107, cover says 75; mark scheme marks (20) differ from question marks (10)')
         = array['mark_scheme_marks_differ', 'paper_total_differs'], 'two problems, two labels';
  assert public.review_reason_tags('no mark scheme entry found for this question; crop size implausible')
         = array['mark_scheme_missing', 'picture_edges_uncertain'], 'missing scheme and picture';
  assert public.review_reason_tags('A sentence nobody expected') = array['something_else'], 'never lost';
end $$;

rollback;
