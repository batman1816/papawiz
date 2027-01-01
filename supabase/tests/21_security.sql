-- Room, contact form, rules asked once per query, steps of a check (migration 20270101000053). Every limit is tried from both
-- sides: the attack is refused, ordinary use still works.
begin;
\ir _helpers.sql
-- a: free student | b: premium | c: premium, somebody else
insert into auth.users (id, email, email_confirmed_at) values ('00000000-0000-4000-8000-00000000000c', 'c@example.com', now());
insert into public.subscriptions (user_id, plan_id, status, current_period_start)
select u, (select id from public.plans where slug = 'premium'), 'active', now() - interval '1 day'
from unnest(array['00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000000c']::uuid[]) u;
create temp table ids (k text primary key, v uuid);
grant all on ids to public;
insert into ids select 'ver', syllabus_version_id from public.questions where status = 'approved' order by id limit 1;
insert into ids select 'xp', exam_paper_id from public.questions where status = 'approved' and exam_paper_id is not null order by id limit 1;
-- enough approved questions for a paper that is too long
insert into public.questions (source_document_id, syllabus_version_id, question_number, status, licence_status, verified_at, stem)
select (select id from public.source_documents limit 1), (select v from ids where k = 'ver'), 'L' || i, 'approved', 'permitted', now(), '{"v":1,"blocks":[]}'
from generate_series(1, 480) i;

create temp table qs as select id, row_number() over (order by id) n from public.questions where status = 'approved';
grant select on qs to public;

-- ---------------------------------------------------------------- 1. room
select tests.login('00000000-0000-4000-8000-00000000000a');
do $$
declare
  v_ver uuid := (select v from ids where k = 'ver');
  v_p   uuid;
  v_big uuid;
  junk  text := (select string_agg(md5(random()::text), '') from generate_series(1, 3100));  -- 99 kB that doesn't get smaller
begin
  -- the columns that took any length
  perform tests.expect_error(format($q$insert into public.generated_papers (user_id, title, syllabus_version_id, request, engine_version) values (auth.uid(), 'x', %L, '{}', repeat('z', 61))$q$, v_ver), '22023', 'engine_version');
  v_p := public.save_paper(null, jsonb_build_object('title', 'real one', 'syllabus_version_id', v_ver, 'engine_version', '1.12.3', 'request', '{"a":1}'::jsonb,
    'items', (select jsonb_agg(jsonb_build_object('question_id', id)) from qs where n <= 20)));
  assert (select count(*) from public.generated_paper_items where paper_id = v_p) = 20, 'an ordinary paper is saved with all its questions';
  perform tests.expect_error(format($q$update public.generated_paper_items set section_label = repeat('z', 201) where paper_id = %L$q$, v_p), '22023', 'section_label');
  perform tests.expect_error(format($q$update public.generated_paper_items set included_part_ids = (select array_agg(gen_random_uuid()) from generate_series(1, 201)) where paper_id = %L$q$, v_p), '22023', 'included_part_ids');
  update public.generated_paper_items set section_label = 'Section A' where paper_id = v_p;

  -- 5 MB for all papers of one account
  for i in 1..50 loop
    insert into public.generated_papers (user_id, title, syllabus_version_id, request) values (auth.uid(), 'big', v_ver, jsonb_build_object('j', junk)) returning id into v_big;
  end loop;
  perform tests.expect_error(format($q$insert into public.generated_papers (user_id, title, syllabus_version_id, request) values (auth.uid(), 'big', %L, jsonb_build_object('j', %L))$q$, v_ver, junk), '53400', 'over 5 MB');
  perform tests.expect_error(format($q$update public.generated_papers set request = jsonb_build_object('j', %L) where id = %L$q$, junk, v_p), '53400', 'over 5 MB by growing an old paper');
  -- an account that is full can still make ordinary papers, rename or shrink a big one, and delete
  perform public.save_paper(null, jsonb_build_object('title', 'still works', 'syllabus_version_id', v_ver, 'request', '{"a":1}'::jsonb, 'items', jsonb_build_array(jsonb_build_object('question_id', (select id from qs where n = 1)))));
  update public.generated_papers set title = 'renamed' where id = v_big;
  update public.generated_papers set request = jsonb_build_object('j', left(junk, 50000)) where id = v_big;
  delete from public.generated_papers where title = 'big';
  insert into public.generated_papers (user_id, title, syllabus_version_id, request) values (auth.uid(), 'big', v_ver, jsonb_build_object('j', junk));
end $$;

-- the number of questions: 500 in a paper, also when they arrive in one request
select tests.logout();
insert into ids select 'long', gen_random_uuid();
insert into public.generated_papers (id, user_id, title, syllabus_version_id, request) select v, '00000000-0000-4000-8000-00000000000a', 'long', (select v from ids where k = 'ver'), '{}' from ids where k = 'long';
select tests.login('00000000-0000-4000-8000-00000000000a');
select tests.expect_error($$insert into public.generated_paper_items (paper_id, position, question_id) select (select v from ids where k = 'long'), n, id from qs where n <= 501$$, '53400', '501 questions in one go');
insert into public.generated_paper_items (paper_id, position, question_id) select (select v from ids where k = 'long'), n, id from qs where n <= 450;  -- the longest the builder makes
select tests.logout();

-- and 30,000 in an account (made without the triggers, or this test would take a minute)
alter table public.generated_paper_items disable trigger user;
alter table public.generated_papers disable trigger user;
insert into public.generated_papers (id, user_id, title, syllabus_version_id, request) select gen_random_uuid(), '00000000-0000-4000-8000-00000000000b', 'f' || i, (select v from ids where k = 'ver'), '{}' from generate_series(1, 60) i;
insert into public.generated_paper_items (paper_id, position, question_id, marks) select g.id, qs.n, qs.id, 1 from public.generated_papers g, qs where g.user_id = '00000000-0000-4000-8000-00000000000b' and qs.n <= 500;
alter table public.generated_paper_items enable trigger user;
alter table public.generated_papers enable trigger user;
select tests.login('00000000-0000-4000-8000-00000000000b');
select tests.expect_error(format($$select public.save_paper(null, jsonb_build_object('title', 'one more', 'syllabus_version_id', %L, 'items', jsonb_build_array(jsonb_build_object('question_id', %L))))$$,
  (select v from ids where k = 'ver'), (select id from qs where n = 1)), '53400', 'over 30,000 questions');
delete from public.generated_papers where title <> 'f1';

-- asking for premium and cancelling, over and over
select tests.login('00000000-0000-4000-8000-00000000000a');
do $$
declare v uuid;
begin
  for i in 1..5 loop
    v := public.request_premium('monthly', 'bkash', 'TX-000' || i);
    perform tests.expect_error($q$select public.request_premium('monthly', 'bkash', 'TX-9999')$q$, 'P0001', 'one waiting at a time');
    perform public.cancel_premium_request(v);
  end loop;
  perform tests.expect_error($q$select public.request_premium('monthly', 'bkash', 'TX-0006')$q$, '53400', 'a sixth request in a day');
end $$;
select tests.logout();
update public.subscription_requests set created_at = created_at - interval '25 hours';
select tests.login('00000000-0000-4000-8000-00000000000a');
select public.request_premium('monthly', 'bkash', 'TX-0007') is not null as next_day_is_fine;

-- ---------------------------------------------------------------- 2. contact form
select tests.login_anon();
do $$
begin
  for i in 1..50 loop perform public.send_contact_message('x', 'a@b.cd', 'general', 'a message from a visitor'); end loop;
  perform tests.expect_error($q$select public.send_contact_message('x', 'a@b.cd', 'general', 'a message from a visitor')$q$, 'P0001', 'the 51st visitor in 10 minutes');
end $$;
-- visitors used up theirs: a signed-in student can still write, up to 10 a day
select tests.login('00000000-0000-4000-8000-00000000000a');
do $$
begin
  for i in 1..10 loop perform public.send_contact_message('student', 's@b.cd', 'billing', 'i paid but i have no premium'); end loop;
  perform tests.expect_error($q$select public.send_contact_message('student', 's@b.cd', 'billing', 'i paid but i have no premium')$q$, 'P0001', 'the 11th message of a student');
end $$;
select tests.login('00000000-0000-4000-8000-00000000000b');
select public.send_contact_message('other', 'o@b.cd', 'bug', 'somebody else still can') is not null as other_student_is_fine;
select tests.logout();
do $$
begin
  assert (select count(*) filter (where user_id is null) = 50 and count(*) filter (where user_id = '00000000-0000-4000-8000-00000000000a') = 10 from public.contact_messages), 'who wrote is recorded';
end $$;
-- 300 a day for visitors
insert into public.contact_messages (name, email, message, created_at) select 'x', 'a@b.cd', 'a message from a visitor', now() - interval '3 hours' from generate_series(1, 249);
update public.contact_messages set created_at = now() - interval '1 hour' where user_id is null and created_at > now() - interval '10 minutes';
select tests.login_anon();
select public.send_contact_message('x', 'a@b.cd', 'general', 'number 300 of the day') is not null as visitor_300;
select tests.expect_error($$select public.send_contact_message('x', 'a@b.cd', 'general', 'number 301 of the day')$$, 'P0001', 'visitor 301 in a day');
select tests.logout();

-- ---------------------------------------------------------------- 3. asked once per query
do $$
begin
  assert not exists (select 1 from pg_policies where schemaname = 'public' and qual ~ 'is_staff\(' and qual !~ 'SELECT is_staff'), 'a rule still asks once per row';
  assert (select count(*) from pg_policies where schemaname = 'public' and qual ~ 'SELECT is_staff') >= 130, 'the rules are still there';
  assert (select qual from pg_policies where tablename = 'paper_templates' and policyname = 'staff_all') ~ 'owner_user_id IS NULL', 'the rest of a rule is kept';
end $$;
set local track_functions = 'all';
select tests.login('00000000-0000-4000-8000-00000000000a');
do $$
declare t text; n bigint;
begin
  foreach t in array array['questions', 'question_parts', 'question_assets', 'mark_schemes', 'answers', 'audit_log', 'review_items', 'source_documents', 'contact_messages', 'ai_solutions', 'user_roles', 'premium_invites'] loop
    execute format('select count(*) from public.%I', t) into n;
    assert n = 0, 'a student sees rows of ' || t;
  end loop;
  update public.questions set status = 'rejected' where status = 'approved';
  get diagnostics n = row_count;
  assert n = 0, 'a student changes questions';
end $$;
select tests.logout();
do $$
declare n bigint := (select calls from pg_stat_xact_user_functions where funcname = 'is_staff');
begin
  assert n between 12 and 60, 'asked ' || coalesce(n::text, 'never') || ' times for 13 queries over thousands of rows';
end $$;
-- staff: as before
select tests.login('00000000-0000-4000-8000-0000000000e2');
do $$
declare n int;
begin
  assert (select count(*) from public.questions) > 500, 'a reviewer reads the questions';
  assert (select count(*) from public.premium_invites) + (select count(*) from public.audit_log) = 0, 'a reviewer is not an admin';
  update public.questions set status = 'needs_review' where question_number = 'L1';
  get diagnostics n = row_count;
  assert n = 1, 'a reviewer can send a question back';
  delete from public.questions where question_number = 'L2';
  get diagnostics n = row_count;
  assert n = 0, 'only an admin deletes questions';
end $$;
select tests.login('00000000-0000-4000-8000-0000000000ad');
do $$ begin assert (select count(*) from public.audit_log) > 0 and (select count(*) from public.app_settings where not is_public) > 0, 'an admin reads the log and the settings'; end $$;

-- ---------------------------------------------------------------- 4. steps of a check
select tests.login('00000000-0000-4000-8000-00000000000b');
do $$
declare v_sub uuid; v_req uuid; v_items int; v_max int; v_left int; n int;
begin
  insert into public.marking_submissions (user_id, exam_paper_id, label, page_count, consent_by)
  values (auth.uid(), (select v from ids where k = 'xp'), 'mock', 12, 'adult_student') returning id into v_sub;
  insert into ids values ('sub', v_sub);
  perform tests.expect_error(format('select public.marking_step(%L)', v_sub), '42501', 'before it is started');
  v_req := (public.ai_begin_request(null, 'grade', '{"steps":-1000}') ->> 'request_id')::uuid;
  update public.marking_submissions set status = 'marking', request_id = v_req where id = v_sub;

  v_items := jsonb_array_length(public.marking_source(v_sub));
  v_max := 2 * (3 + ceil(v_items / 8.0)::int) + 2;
  v_left := public.marking_step(v_sub);
  assert v_left = v_max - 1, 'the first step leaves ' || v_left || ' of ' || v_max;
  for i in 2..v_max loop
    update public.marking_submissions set reading = null where id = v_sub;  -- "read the photos again"
    v_left := public.marking_step(v_sub);
  end loop;
  assert v_left = 0, 'all steps are used: ' || v_left;
  update public.marking_submissions set reading = null where id = v_sub;
  perform tests.expect_error(format('select public.marking_step(%L)', v_sub), '53400', 'one step too many');
  update public.ai_generation_requests set steps = 0 where id = v_req;
  get diagnostics n = row_count;
  assert n = 0, 'nobody resets the count';

  -- after the credits came back the check can't go on with the same request
  perform public.ai_finish_request(v_req, false, 'x', 'x', 0, 0, 0, 'me');
  perform tests.expect_error(format('select public.marking_step(%L)', v_sub), '42501', 'after a refund');
  -- a new start is a new request, and counts from the beginning
  v_req := (public.ai_begin_request(null, 'grade') ->> 'request_id')::uuid;
  update public.marking_submissions set request_id = v_req where id = v_sub;
  assert public.marking_step(v_sub) = v_max - 1, 'a new start has all its steps';
end $$;
select tests.login('00000000-0000-4000-8000-00000000000c');
select tests.expect_error(format('select public.marking_step(%L)', (select v from ids where k = 'sub')), 'P0002', 'somebody else''s check');
select tests.login_anon();
select tests.expect_error(format('select public.marking_step(%L)', (select v from ids where k = 'sub')), '42501', 'a visitor');
select tests.logout();
rollback;
