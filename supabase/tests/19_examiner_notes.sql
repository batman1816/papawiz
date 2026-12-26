-- Notes from examiner reports (migration 052): only editors write, students never read them, the marker gets the right ones.
begin;
\ir _helpers.sql
create temp table ids (k text primary key, v uuid);
grant all on ids to public;
create function tests.id(p_k text) returns uuid language sql stable as $$ select v from ids where k = p_k $$;
grant execute on function tests.id(text) to public;

insert into auth.users (id, email, email_confirmed_at) values
  ('a1000000-0000-4000-8000-0000000000a1', 'prem@example.com', now()), ('c3000000-0000-4000-8000-0000000000c3', 'prem2@example.com', now());
insert into public.subscriptions (user_id, plan_id, status, current_period_start)
select u, (select id from public.plans where slug = 'premium'), 'active', now()
from unnest(array['a1000000-0000-4000-8000-0000000000a1', 'c3000000-0000-4000-8000-0000000000c3']::uuid[]) u;
insert into ids values ('prem', 'a1000000-0000-4000-8000-0000000000a1'), ('prem2', 'c3000000-0000-4000-8000-0000000000c3'),
  ('student', '00000000-0000-4000-8000-00000000000a'), ('editor', '00000000-0000-4000-8000-0000000000e1'), ('reviewer', '00000000-0000-4000-8000-0000000000e2');

-- the sample papers: 0580 May/June 2022 (the long name of the session) paper 22 and 42
insert into ids
select 'paper' || ep.paper_number || ep.variant, ep.id
from public.exam_papers ep join public.exam_sessions es on es.id = ep.session_id join public.syllabus_versions sv on sv.id = ep.syllabus_version_id
join public.syllabuses sy on sy.id = sv.syllabus_id
where sy.code = '0580' and es.year = 2022 and es.series = 'May/June';
insert into ids select 'q2', id from public.questions where exam_paper_id = tests.id('paper22') and question_number = '2';
insert into ids select 'q42', id from public.questions where exam_paper_id = tests.id('paper42') and question_number = '1';
do $$ begin assert (select count(*) from ids where k in ('paper22', 'paper42', 'q2', 'q42') and v is not null) = 4, 'the sample papers are there'; end $$;

-- ------------------------------------------------------------ who writes
select tests.login(tests.id('editor'));
insert into public.examiner_notes (paper_key, question, note, source) values
  ('0580|2022|May/Jun|2|2', '2', 'old', '0580_s22_er.pdf'),
  ('0580|2022|May/Jun|4|2', '1', '(a) Units were often missing.', '0580_s22_er.pdf'),
  ('0580|2022|May/Jun|2|1', '2', 'another variant', '0580_s22_er.pdf'),
  ('0580|2023|May/Jun|2|2', '2', 'another year', '0580_s23_er.pdf');
-- what the importer does: the same question again replaces the note
insert into public.examiner_notes (paper_key, question, note, source) values ('0580|2022|May/Jun|2|2', '2', 'Many forgot the minus sign.', '0580_s22_er.pdf')
on conflict (paper_key, question) do update set note = excluded.note, source = excluded.source;
do $$
begin
  assert (select count(*) from public.examiner_notes) = 4, 'one note per question';
  perform tests.expect_error($q$insert into public.examiner_notes (paper_key, question, note, source) values ('0580|2022|May/Jun|2|2', '2', 'x', 'f')$q$, '23505', 'twice');
  perform tests.expect_error($q$insert into public.examiner_notes (paper_key, question, note, source) values ('0580 2022', '2', 'x', 'f')$q$, '23514', 'no key');
  perform tests.expect_error($q$insert into public.examiner_notes (paper_key, question, note, source) values ('0580|2022|May/Jun|2|2', '3(a)', 'x', 'f')$q$, '23514', 'a part is no question');
  perform tests.expect_error($q$insert into public.examiner_notes (paper_key, question, note, source) values ('0580|2022|May/Jun|2|2', '3', '', 'f')$q$, '23514', 'empty');
  perform tests.expect_error($q$insert into public.examiner_notes (paper_key, question, note, source) values ('0580|2022|May/Jun|2|2', '3', repeat('x', 1201), 'f')$q$, '23514', 'too long');
end $$;

-- a reviewer reads and doesn't write; students and visitors get nothing
do $$
declare who text; n int;
begin
  perform tests.logout();
  perform tests.login(tests.id('reviewer'));
  assert (select count(*) from public.examiner_notes) = 4, 'staff read';
  foreach who in array array['reviewer', 'student', 'prem'] loop
    perform tests.logout();
    perform tests.login(tests.id(who));
    if who <> 'reviewer' then assert (select count(*) from public.examiner_notes) = 0, who || ' reads no notes'; end if;
    perform tests.expect_error($q$insert into public.examiner_notes (paper_key, question, note, source) values ('0580|2022|May/Jun|2|2', '9', 'x', 'f')$q$, '42501', who || ' adds a note');
    update public.examiner_notes set note = 'full marks for all';
    get diagnostics n = row_count;
    assert n = 0, who || ' changes a note';
    delete from public.examiner_notes;
    get diagnostics n = row_count;
    assert n = 0, who || ' deletes a note';
  end loop;
  perform tests.logout();
  perform tests.login_anon();
  perform tests.expect_error('select * from public.examiner_notes', '42501', 'visitor reads the table');
  perform tests.expect_error('select public.marking_notes(gen_random_uuid())', '42501', 'visitor asks for notes');
  perform tests.logout();
end $$;

-- ------------------------------------------------------------ what the marker gets
select tests.login(tests.id('prem'));
do $$
declare v_paper uuid; v_sub uuid; s jsonb; n jsonb;
begin
  -- a past paper: the note stands under the key marking_source gives that question
  insert into public.marking_submissions (user_id, exam_paper_id, label, page_count, consent_by, expires_at)
  values (auth.uid(), tests.id('paper22'), 'past paper', 1, 'adult_student', now() + interval '1 day') returning id into v_sub;
  insert into ids values ('sub', v_sub);
  s := public.marking_source(v_sub);
  n := public.marking_notes(v_sub);
  assert n = jsonb_build_object((select e ->> 'key' from jsonb_array_elements(s) e where e ->> 'question_id' = tests.id('q2')::text), 'Many forgot the minus sign.'), 'past paper: ' || n::text;

  -- a made paper with questions of two past papers, in another order
  v_paper := public.save_paper(null, jsonb_build_object('title', 'Mix', 'syllabus_version_id', (select syllabus_version_id from public.exam_papers where id = tests.id('paper22')),
    'items', jsonb_build_array(jsonb_build_object('question_id', tests.id('q42')), jsonb_build_object('question_id', tests.id('q2')))));
  insert into public.marking_submissions (user_id, generated_paper_id, label, page_count, consent_by, expires_at)
  values (auth.uid(), v_paper, 'mock', 1, 'adult_student', now() + interval '1 day') returning id into v_sub;
  assert public.marking_notes(v_sub) = '{"1": "(a) Units were often missing.", "2": "Many forgot the minus sign."}', 'made paper: ' || public.marking_notes(v_sub)::text;
end $$;

select tests.logout();
select tests.login(tests.id('prem2'));
select tests.expect_error(format('select public.marking_notes(%L)', tests.id('sub')), 'P0002', 'somebody else''s check');
select tests.logout();
select tests.login(tests.id('student'));
select tests.expect_error(format('select public.marking_notes(%L)', tests.id('sub')), '42501', 'no premium');
select tests.logout();

-- no notes: an empty object, no error
delete from public.examiner_notes;
select tests.login(tests.id('prem'));
do $$ begin assert public.marking_notes(tests.id('sub')) = '{}', 'no notes'; end $$;
select tests.logout();

rollback;
