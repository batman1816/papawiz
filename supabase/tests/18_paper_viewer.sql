-- Paper viewer (migration 051): own rows only, visitors cannot write, limits, the mock clock, hidden papers, checks.
begin;
\ir _helpers.sql

create temp table ids (k text primary key, v uuid);
grant select, insert on ids to public;
create function tests.id(p_k text) returns uuid language sql stable as $$ select v from ids where k = p_k $$;
grant execute on function tests.id(text) to public;
insert into ids values ('a', '00000000-0000-4000-8000-00000000000a'), ('b', '00000000-0000-4000-8000-00000000000b'),
  ('editor', '00000000-0000-4000-8000-0000000000e1'), ('reviewer', '00000000-0000-4000-8000-0000000000e2');
insert into ids select 'syl', id from public.syllabuses where code = '0580' and board_id = (select id from public.exam_boards where slug = 'cambridge-international');

-- the library: a paper with its mark scheme, one with a hidden mark scheme, a hidden paper, a booklet, one without a number
select tests.login(tests.id('editor'));
insert into public.library_files (provider, drive_id, file_name, kind, syllabus_id, year, series, paper_number, variant, hidden)
select 'gdrive', 'viewer_' || k, k || '.pdf', kind::public.source_document_kind, tests.id('syl'), 2023, 'May/Jun', paper, variant, hidden
from (values ('qp42', 'question_paper', '4', '2', false), ('ms42', 'mark_scheme', '4', '2', false), ('ms41', 'mark_scheme', '4', '1', false),
             ('qp22', 'question_paper', '2', '2', false), ('ms22', 'mark_scheme', '2', '2', true),
             ('qp99', 'question_paper', '9', '9', true), ('in42', 'insert', '4', '2', false), ('qpxx', 'question_paper', null, null, false),
             ('qp77', 'question_paper', '7', '7', false)) x(k, kind, paper, variant, hidden);
insert into ids select left(file_name, 4), id from public.library_files where drive_id like 'viewer%';

-- ------------------------------------------------------------ keys
do $$
declare k text;
begin
  foreach k in array array['0625|2023|May/Jun|4|2', '4MA1|2024|Jan|1H|R', 'YMA01|2023|Oct/Nov|WMA11|', '0580|2022|Feb/Mar|2|2'] loop
    assert public.is_paper_key(k), 'good key ' || k;
  end loop;
  foreach k in array array['', '0625|2023|May/Jun|4', '0625|2023|May/June|4|2', '0625|23|May/Jun|4|2', '0625|2023|May/Jun||2', '0625|2023|May/Jun|4|2|1',
                           ' 0625|2023|May/Jun|4|2', E'0625|2023|May/Jun|4|2\n', '0625|2023|May/Jun|4|<b>', '0625|2023|May/Jun|4h|', null] loop
    assert not public.is_paper_key(k), 'bad key ' || coalesce(k, 'null');
  end loop;
end $$;
select tests.logout();
do $$ begin
  assert public.paper_key_of('0625', 2023, 'May/Jun', '4', '2') = '0625|2023|May/Jun|4|2';
  assert public.paper_key_of('YMA01', 2023, 'Jan', 'wma11 ', null) = 'YMA01|2023|Jan|WMA11|', 'tidied, empty variant';
  assert public.paper_key_of('0625', 2023, 'May/Jun', null, null) is null, 'no paper number, no key';
  assert public.paper_key_of('0625', 2023, 'May/Jun', '4|2', null) is null, 'the divider cannot get in';
end $$;

-- ------------------------------------------------------------ editors: facts and boundaries
select tests.login(tests.id('editor'));
insert into public.paper_facts (paper_key, duration_minutes) values ('0580|2023|May/Jun|2|2', 95);
insert into public.grade_boundaries (scope, applies_to, max_mark, grades) values ('paper', '0580|2023|May/Jun|4|2', 130, '[{"grade":"A*","min":111},{"grade":"A","min":90},{"grade":"B","min":0}]');
insert into public.grade_boundaries (scope, applies_to, option_code, papers, max_mark, grades) values
  ('combined', '0580|2023|May/Jun', 'BX', '{22,42}', 200, '[{"grade":"9","min":180},{"grade":"8","min":160}]'),
  ('combined', '0580|2023|May/Jun', 'AX', '{12,32}', 160, '[{"grade":"5","min":100}]'),
  ('combined', '0580|2023|May/Jun', '', null, 200, '[{"grade":"a","min":150}]');
do $$
declare g text;
begin
  perform tests.expect_error($q$insert into public.paper_facts (paper_key, duration_minutes) values ('0580 2023', 90)$q$, '23514', 'facts need a real key');
  perform tests.expect_error($q$insert into public.paper_facts (paper_key) values ('0580|2023|May/Jun|1|1')$q$, '23514', 'empty facts');
  perform tests.expect_error($q$insert into public.paper_facts (paper_key, duration_minutes) values ('0580|2023|May/Jun|1|1', 0)$q$, '23514', 'no time');
  foreach g in array array[
      '[{"grade":"A","min":90},{"grade":"B","min":90}]', '[{"grade":"B","min":80},{"grade":"A","min":90}]',  -- equal, rising
      '[{"grade":"A","min":101}]', '[{"grade":"A","min":-1}]', '[{"grade":"A","min":70.5}]', '[{"grade":"A","min":"70"}]',
      '[{"grade":"A","min":70},{"grade":"A","min":60}]', '[{"grade":"A","min":70},{"grade":"U","min":0}]', '[{"grade":"<b>","min":70}]',
      '[{"grade":"A","min":70,"x":1}]', '[{"grade":"A"}]', '["A"]', '[]', '{}', 'null'] loop
    perform tests.expect_error(format('insert into public.grade_boundaries (scope, applies_to, max_mark, grades) values (''paper'', ''0580|2023|May/Jun|1|1'', 100, %L)', g), '23514', 'boundaries ' || g);
  end loop;
  perform tests.expect_error($q$insert into public.grade_boundaries (scope, applies_to, max_mark, grades) values ('combined', '0580|2023|May/Jun|4|2', 100, '[{"grade":"A","min":70}]')$q$, '23514', 'combined is for a session');
  perform tests.expect_error($q$insert into public.grade_boundaries (scope, applies_to, max_mark, grades) values ('paper', '0580|2023|May/Jun', 100, '[{"grade":"A","min":70}]')$q$, '23514', 'paper is for a paper');
  perform tests.expect_error($q$insert into public.grade_boundaries (scope, applies_to, max_mark, grades) values ('paper', '0580|2023|May/Jun|4|2', 100, '[{"grade":"A","min":70}]')$q$, '23505', 'one set each');
  perform tests.expect_error($q$update public.grade_boundaries set max_mark = 100 where scope = 'paper'$q$, '23514', 'max mark below the top grade');
end $$;
select tests.logout();
do $$ begin
  assert (select count(*) from public.audit_log where table_name in ('paper_facts', 'grade_boundaries') and actor_id = tests.id('editor')) = 5, 'editor changes are in the audit log';
end $$;

-- a reviewer is staff but not an editor; a student is neither
select tests.login(tests.id('reviewer'));
select tests.expect_error($q$insert into public.paper_facts (paper_key, duration_minutes) values ('0580|2023|May/Jun|1|1', 90)$q$, '42501', 'reviewers do not edit facts');
do $$ begin assert (select count(*) from public.grade_boundaries) = 4, 'staff can read them'; end $$;
select tests.logout();
select tests.login(tests.id('a'));
select tests.expect_error($q$insert into public.paper_facts (paper_key, duration_minutes) values ('0580|2023|May/Jun|1|1', 90)$q$, '42501', 'students do not edit facts');
select tests.expect_error($q$insert into public.grade_boundaries (scope, applies_to, max_mark, grades) values ('paper', '0580|2023|May/Jun|1|1', 100, '[{"grade":"A","min":70}]')$q$, '42501', 'nor boundaries');
do $$
declare n int;
begin
  update public.grade_boundaries set max_mark = 999; get diagnostics n = row_count;
  assert n = 0, 'a student cannot change boundaries';
  delete from public.paper_facts; get diagnostics n = row_count;
  assert n = 0, 'nor delete facts';
end $$;
select tests.logout();

-- ------------------------------------------------------------ the viewer's one call, as a visitor
select tests.login_anon();
do $$
declare v jsonb := public.paper_view(tests.id('qp42')); w jsonb;
begin
  assert v #>> '{file,drive_id}' = 'viewer_qp42' and v -> 'question_paper' = v -> 'file' and v ->> 'document' = 'qp', 'the paper';
  assert v #>> '{mark_scheme,drive_id}' = 'viewer_ms42', 'its own mark scheme, not the one of variant 1';
  assert v ->> 'paper_key' = '0580|2023|May/Jun|4|2' and v ->> 'code' = '0580' and v ->> 'subject' is not null and v ->> 'level' is not null, 'names';
  assert (v ->> 'duration_minutes')::int = 150 and (v ->> 'total_marks')::int = 15, 'time and marks from exam_papers';
  assert v -> 'me' = 'null'::jsonb, 'nothing personal for a visitor';
  assert jsonb_array_length(v -> 'boundaries') = 3 and v #>> '{boundaries,0,scope}' = 'paper' and v #>> '{boundaries,0,grades,0,grade}' = 'A*'
     and v #>> '{boundaries,1,option}' is null and v #>> '{boundaries,2,option}' = 'BX', 'own boundaries first, option AX is for other papers';

  w := public.paper_view(tests.id('ms42'));
  assert w ->> 'document' = 'ms' and w -> 'question_paper' = v -> 'file' and w ->> 'paper_key' = v ->> 'paper_key', 'opening the mark scheme finds the paper';
  w := public.paper_view(tests.id('in42'));
  assert w #>> '{file,kind}' = 'insert' and w ->> 'document' is null and w #>> '{question_paper,drive_id}' = 'viewer_qp42', 'a booklet cannot be drawn on';
  w := public.paper_view(tests.id('qp22'));
  assert w -> 'question_paper' <> 'null'::jsonb and w -> 'mark_scheme' = 'null'::jsonb, 'a hidden mark scheme stays hidden';
  assert (w ->> 'duration_minutes')::int = 95 and (w ->> 'total_marks')::int = 15, 'the editor''s time wins, the marks still fall back';
  w := public.paper_view(tests.id('qp77'));
  assert w ->> 'duration_minutes' is null and w ->> 'total_marks' is null, 'unknown stays unknown';
  w := public.paper_view(tests.id('qpxx'));
  assert w ->> 'paper_key' is null and w #>> '{question_paper,drive_id}' = 'viewer_qpxx' and w -> 'mark_scheme' = 'null'::jsonb
     and jsonb_array_length(w -> 'boundaries') = 1, 'no paper number: opens, but has no key';
  assert public.paper_view(tests.id('qp99')) is null, 'a hidden paper stays hidden';
  assert public.paper_view(gen_random_uuid()) is null, 'no such file';
end $$;
-- visitors write nothing and read no table
do $$
declare q text;
begin
  foreach q in array array[
      $q$select public.paper_progress_set('0580|2023|May/Jun|4|2', true)$q$, $q$select public.mock_start('0580|2023|May/Jun|4|2')$q$,
      $q$select public.mock_finish(gen_random_uuid(), 'finished')$q$, $q$select public.mock_set_mark(gen_random_uuid(), 1)$q$,
      $q$select public.annotations_save('0580|2023|May/Jun|4|2', 'qp', 1, '[{}]')$q$, $q$select public.report_paper(gen_random_uuid(), 'blurry')$q$,
      $q$select public.paper_reports_resolve(array[gen_random_uuid()], 'fixed')$q$, $q$select public.my_papers(gen_random_uuid())$q$,
      $q$select public.paper_known_facts('0580|2023|May/Jun|4|2')$q$, 'select public.annotation_space_full()',
      'select * from public.paper_facts', 'select * from public.grade_boundaries', 'select * from public.paper_progress', 'select * from public.mock_attempts',
      'select * from public.paper_annotations', 'select id from public.paper_reports',
      $q$insert into public.paper_progress (user_id, paper_key, done_at) values ('00000000-0000-4000-8000-00000000000a', '0580|2023|May/Jun|4|2', now())$q$,
      $q$insert into public.grade_boundaries (scope, applies_to, max_mark, grades) values ('paper', '0580|2023|May/Jun|1|1', 100, '[{"grade":"A","min":70}]')$q$] loop
    perform tests.expect_error(q, '42501', 'visitor');
  end loop;
end $$;
select tests.logout();

-- ------------------------------------------------------------ done, bookmark, the list
select tests.login(tests.id('a'));
do $$
declare v jsonb; k text := '0580|2023|May/Jun|4|2';
begin
  v := public.paper_progress_set(k, p_done => true);
  assert v ->> 'done_at' is not null and v ->> 'bookmarked_at' is null, 'done';
  v := public.paper_progress_set(k, p_bookmarked => true);
  assert v ->> 'done_at' is not null and v ->> 'bookmarked_at' is not null, 'the bookmark leaves done alone';
  perform public.paper_progress_set('0580|2022|May/Jun|2|2', p_bookmarked => true);
  perform public.paper_progress_set('0625|2023|May/Jun|4|2', true);
  assert public.my_papers(tests.id('syl')) = '{"done": ["0580|2023|May/Jun|4|2"], "bookmarked": ["0580|2022|May/Jun|2|2", "0580|2023|May/Jun|4|2"]}', 'the list, this subject only';
  v := public.paper_view(tests.id('qp42'));
  assert v #>> '{me,done_at}' is not null and v #> '{me,mock}' = 'null'::jsonb, 'the viewer knows';
  perform public.paper_progress_set('0580|2022|May/Jun|2|2', p_bookmarked => false);
  assert (select count(*) from public.paper_progress) = 2, 'nothing left to remember, no row';
  perform tests.expect_error($q$select public.paper_progress_set('0580 paper 4', true)$q$, '22023', 'bad key');
  perform tests.expect_error($q$insert into public.paper_progress (user_id, paper_key, done_at) values (auth.uid(), '0580|2023|May/Jun|1|1', now())$q$, '42501', 'only through the function');
end $$;

-- ------------------------------------------------------------ mocks
do $$
declare v jsonb; k text := '0580|2023|May/Jun|4|2';
begin
  v := public.mock_start(k, 5, 5);
  assert (v ->> 'minutes')::int = 150 and (v ->> 'total_marks')::int = 15, 'known time and marks win over the student''s';
  insert into ids values ('mock', (v ->> 'id')::uuid);
  assert (v ->> 'ends_at')::timestamptz - (v ->> 'now')::timestamptz = interval '150 minutes', 'time left comes from the server';
  perform tests.expect_error('update public.mock_attempts set started_at = now()', '42501', 'the clock cannot be moved');
  perform tests.expect_error('update public.mock_attempts set minutes = 600', '42501', 'nor stretched');
  perform tests.expect_error('delete from public.mock_attempts', '42501', 'nor thrown away');
  perform tests.expect_error($q$insert into public.mock_attempts (user_id, paper_key, started_at, minutes, total_marks) values (auth.uid(), '0580|2023|May/Jun|4|2', now() + interval '1 day', 90, 80)$q$, '42501', 'nor made up');
  perform tests.expect_error($q$select public.mock_start('0580|2023|May/Jun|2|2')$q$, '23505', 'one at a time');
  perform tests.expect_error(format('select public.mock_set_mark(%L, 10)', tests.id('mock')), '22023', 'no mark while it runs');
end $$;
select tests.logout();
-- 40 minutes later (now() stands still inside a transaction, so the start goes back instead)
update public.mock_attempts set started_at = now() - interval '40 minutes' where id = tests.id('mock');
select tests.login(tests.id('a'));
do $$
declare v jsonb := public.mock_start('0580|2023|May/Jun|4|2');
begin
  assert v ->> 'id' = tests.id('mock')::text and (v ->> 'started_at')::timestamptz = now() - interval '40 minutes', 'starting again does not reset the clock';
  assert public.paper_view(tests.id('qp42')) #>> '{me,mock,id}' = tests.id('mock')::text, 'a refresh finds the running mock';
end $$;
select tests.login(tests.id('b'));
select tests.expect_error(format('select public.mock_finish(%L, ''finished'')', tests.id('mock')), 'P0002', 'somebody else''s mock');
select tests.expect_error(format('select public.mock_set_mark(%L, 1)', tests.id('mock')), 'P0002', 'somebody else''s mark');
select tests.login(tests.id('a'));
do $$
declare v jsonb := public.mock_finish(tests.id('mock'), 'time_up');
begin
  assert v ->> 'end_reason' = 'finished' and (v ->> 'ended_at')::timestamptz = now(), 'time was not up yet';
  assert public.mock_finish(tests.id('mock'), 'left_fullscreen') ->> 'end_reason' = 'finished', 'the first ending counts';
  perform tests.expect_error(format('select public.mock_set_mark(%L, 16)', tests.id('mock')), '22023', 'more than the paper has');
  perform tests.expect_error(format('select public.mock_set_mark(%L, -1)', tests.id('mock')), '22023', 'below zero');
  assert (public.mock_set_mark(tests.id('mock'), 12) ->> 'mark')::int = 12 and public.mock_set_mark(tests.id('mock'), null) ->> 'mark' is null, 'own mark';
  perform tests.expect_error($q$select public.mock_start('0580|2023|May/Jun|7|7', null, 80)$q$, '22023', 'unknown time must be given');
  perform tests.expect_error($q$select public.mock_start('0580|2023|May/Jun|7|7', 90)$q$, '22023', 'unknown marks must be given');
  v := public.mock_start('0580|2023|May/Jun|7|7', 90, 80);
  assert (v ->> 'minutes')::int = 90 and (v ->> 'total_marks')::int = 80, 'the student''s numbers for an unknown paper';
end $$;
select tests.logout();
update ids set v = (select id from public.mock_attempts where ended_at is null) where k = 'mock';
-- the browser was closed and the time ran out: the next start closes it at the right moment
update public.mock_attempts set started_at = now() - interval '3 hours' where id = tests.id('mock');
select tests.login(tests.id('a'));
do $$
declare n int := 0; v jsonb; v_state text; v_hint text;
begin
  v := public.mock_start('0580|2023|May/Jun|4|2');
  assert (select end_reason = 'time_up' and ended_at = started_at + interval '90 minutes' from public.mock_attempts where id = tests.id('mock')), 'closed at its own end';
  perform public.mock_finish((v ->> 'id')::uuid, 'left_fullscreen');
  begin
    loop
      perform public.mock_finish((public.mock_start('0580|2023|May/Jun|4|2') ->> 'id')::uuid, 'finished');
      n := n + 1;
      exit when n > 30;
    end loop;
  exception when others then get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
  end;
  assert v_state = '53400' and v_hint = 'daily', 'the daily limit stops it: ' || coalesce(v_state, 'nothing');
end $$;
do $$
declare n int := 0;
begin
  while (select count(*) from public.mock_attempts) < 20 loop
    perform public.mock_finish((public.mock_start('0580|2023|May/Jun|4|2') ->> 'id')::uuid, 'finished'); n := n + 1;
  end loop;
  assert n = 17, 'twenty fit in a day';
  perform tests.expect_error($q$select public.mock_start('0580|2023|May/Jun|4|2')$q$, '53400', 'the 21st does not');
end $$;

-- ------------------------------------------------------------ drawings
do $$
declare v jsonb; k text := '0580|2023|May/Jun|4|2'; s1 jsonb := '[{"t":"pen","p":[10.5,20,11,21]}]'; s2 jsonb := '[{"t":"pen","p":[1,2]}]';
begin
  assert public.annotations_save(k, 'qp', 1, '[]') = '{"saved": true, "revision": 0}' and (select count(*) from public.paper_annotations) = 0, 'nothing drawn, no row';
  assert public.annotations_save(k, 'qp', 1, s1) = '{"saved": true, "revision": 1}', 'first save';
  assert public.annotations_save(k, 'qp', 1, s2, 1) = '{"saved": true, "revision": 2}', 'second save';
  v := public.annotations_save(k, 'qp', 1, s1, 1);
  assert v ->> 'saved' = 'false' and (v ->> 'revision')::int = 2 and v -> 'strokes' = s2, 'an old tab gets the newer drawing and changes nothing';
  assert (select strokes = s2 from public.paper_annotations), 'really nothing';
  assert public.annotations_save(k, 'qp', 1, '[]', 2) = '{"saved": true, "revision": 3}', 'clear page';
  assert public.annotations_save(k, 'qp', 1, s2, 2) ->> 'saved' = 'false', 'an old tab cannot bring a cleared page back';
  perform public.annotations_save(k, 'ms', 1, s1);
  assert (select count(*) from public.paper_annotations) = 2, 'paper and mark scheme apart';
  perform tests.expect_error($q$select public.annotations_save('0580|2023', 'qp', 1, '[{}]')$q$, '22023', 'bad key');
  perform tests.expect_error(format('select public.annotations_save(%L, ''er'', 1, ''[{}]'')', k), '22023', 'bad document');
  perform tests.expect_error(format('select public.annotations_save(%L, ''qp'', 0, ''[{}]'')', k), '22023', 'bad page');
  perform tests.expect_error(format('select public.annotations_save(%L, ''qp'', 201, ''[{}]'')', k), '22023', 'bad page');
  perform tests.expect_error(format('select public.annotations_save(%L, ''qp'', 2, ''{}'')', k), '22023', 'not a list');
  perform tests.expect_error(format('select public.annotations_save(%L, ''qp'', 2, ''[1]'')', k), '22023', 'not a stroke');
  perform tests.expect_error(format('select public.annotations_save(%L, ''qp'', 2, jsonb_build_array(jsonb_build_object(''t'', repeat(''x'', 200000))))', k), '53400', 'page too big');
  perform tests.expect_error('update public.paper_annotations set revision = 1', '42501', 'no direct writing');
  perform tests.expect_error($q$insert into public.paper_annotations (user_id, paper_key, document, page, strokes, bytes) values (auth.uid(), '0580|2023|May/Jun|4|2', 'qp', 9, '[]', 1)$q$, '42501', 'no direct writing');
  for i in 2..59 loop perform public.annotations_save(k, 'qp', i, s1); end loop;
  perform tests.expect_error(format('select public.annotations_save(%L, ''qp'', 60, ''[{}]'')', k), '53400', 'the 61st page of one paper');
  assert public.annotations_save('0580|2023|May/Jun|2|2', 'qp', 1, s1) ->> 'saved' = 'true', 'another paper still works';
end $$;
select tests.logout();
-- fill the person's space to the edge
insert into public.paper_annotations (user_id, paper_key, document, page, strokes, bytes)
  select tests.id('a'), '0625|2022|Jan|4|2', 'qp', i, '[{}]', 200000 from generate_series(1, 19) i;
select tests.login(tests.id('a'));
do $$
declare v_state text; v_hint text;
begin
  begin
    perform public.annotations_save('0580|2023|May/Jun|2|2', 'qp', 2, jsonb_build_array(jsonb_build_object('t', repeat('x', 190000))));
  exception when others then get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
  end;
  assert v_state = '53400' and v_hint = 'total', 'the person''s space is full: ' || coalesce(v_state, 'nothing');
  assert public.annotations_save('0625|2022|Jan|4|2', 'qp', 1, '[]', 1) ->> 'saved' = 'true', 'erasing works';
  assert public.annotations_save('0580|2023|May/Jun|2|2', 'qp', 2, jsonb_build_array(jsonb_build_object('t', repeat('x', 190000)))) ->> 'saved' = 'true', 'and makes room';
end $$;
select tests.logout();
do $$ begin assert not public.annotation_space_full(), 'the site has room'; end $$;
create or replace function public.annotation_space_full() returns boolean language sql stable as 'select true';
select tests.login(tests.id('b'));
select tests.expect_error($q$select public.annotations_save('0580|2023|May/Jun|4|2', 'qp', 1, '[{}]')$q$, '53400', 'the site is full');

-- ------------------------------------------------------------ b sees and changes nothing of a
do $$
declare v jsonb := public.paper_view(tests.id('qp42'));
begin
  assert (select count(*) from public.paper_progress) = 0 and (select count(*) from public.mock_attempts) = 0
     and (select count(*) from public.paper_annotations) = 0, 'no rows of somebody else';
  assert v #>> '{me,done_at}' is null and v #>> '{me,bookmarked_at}' is null and v #> '{me,mock}' = 'null'::jsonb, 'nor through the viewer';
  assert public.my_papers(tests.id('syl')) = '{"done": [], "bookmarked": []}', 'nor in the list';
  perform tests.expect_error('delete from public.paper_annotations', '42501', 'no deleting');
  perform tests.expect_error('update public.paper_progress set done_at = null', '42501', 'no changing');
  perform public.paper_progress_set('0580|2023|May/Jun|4|2', false, false);
end $$;
select tests.logout();
do $$ begin assert (select count(*) from public.paper_progress where user_id = tests.id('a')) = 2, 'a''s ticks are untouched by b'; end $$;

-- ------------------------------------------------------------ reports
select tests.login(tests.id('a'));
do $$
declare v_id uuid;
begin
  v_id := (public.report_paper(tests.id('ms42'), 'blurry', 3, '  cannot read it ') ->> 'id')::uuid;
  insert into ids values ('report', v_id);
  assert (select paper_key = '0580|2023|May/Jun|4|2' and document = 'ms' and page = 3 and note = 'cannot read it' and file_name = 'ms42.pdf' and status = 'open'
          from public.paper_reports where id = v_id), 'filled in from the file';
  perform tests.expect_error(format('select public.report_paper(%L, ''blurry'', 3)', tests.id('ms42')), '23505', 'the same report twice');
  perform public.report_paper(tests.id('ms42'), 'blurry', 4);
  perform public.report_paper(tests.id('qp42'), 'blurry', 4);
  perform public.report_paper(tests.id('qpxx'), 'wrong_file');
  perform tests.expect_error(format('select public.report_paper(%L, ''blurry'')', tests.id('qp99')), 'P0002', 'a hidden paper');
  perform tests.expect_error(format('select public.report_paper(%L, ''ugly'')', tests.id('qp42')), '22023', 'unknown reason');
  perform tests.expect_error(format('select public.report_paper(%L, ''other'', 1, repeat(''x'', 501))', tests.id('qp42')), '22023', 'long note');
  perform tests.expect_error('select reporter_id from public.paper_reports', '42501', 'who reported is not readable');
  perform tests.expect_error(format('select public.paper_reports_resolve(array[%L]::uuid[], ''fixed'')', v_id), '42501', 'students do not close reports');
  perform tests.expect_error($q$update public.paper_reports set status = 'dismissed'$q$, '42501', 'no direct writing');
  for i in 5..20 loop perform public.report_paper(tests.id('qp42'), 'blurry', i); end loop;
  perform tests.expect_error(format('select public.report_paper(%L, ''blurry'', 21)', tests.id('qp42')), '53400', 'the 21st report of the day');
end $$;
select tests.login(tests.id('b'));
do $$ begin assert (select count(id) from public.paper_reports) = 0, 'not for other students'; end $$;
select tests.login(tests.id('reviewer'));
do $$ begin
  assert (select count(id) from public.paper_reports where status = 'open') = 20, 'staff read them';
  perform tests.expect_error('select reporter_id from public.paper_reports', '42501', 'staff do not see who');
  assert public.paper_reports_resolve(array[tests.id('report')], 'fixed') = '{"closed": 1}', 'closed';
  assert (select status = 'resolved' and resolution = 'fixed' and resolved_at is not null from public.paper_reports where id = tests.id('report')), 'and marked';
  perform tests.expect_error(format('select public.paper_reports_resolve(array[%L]::uuid[], ''fixed'')', tests.id('report')), 'P0002', 'only once');
  assert public.paper_view(tests.id('qp99')) #>> '{file,drive_id}' = 'viewer_qp99' and public.paper_view(tests.id('qp22')) -> 'mark_scheme' <> 'null'::jsonb, 'staff see hidden files';
end $$;
select tests.logout();

-- ------------------------------------------------------------ the one switch, a replaced file, a deleted account
update public.app_settings set value = '{"on": false}' where key = 'library.show_originals';
select tests.login(tests.id('a'));
do $$ begin assert public.paper_view(tests.id('qp42')) is null, 'the switch closes the viewer'; end $$;
select tests.logout();
update public.app_settings set value = '{"on": true}' where key = 'library.show_originals';

-- both reported files had "blurry, page 4": losing both must not clash
delete from public.library_files where drive_id in ('viewer_qp42', 'viewer_ms42');
do $$ begin
  assert (select count(*) from public.paper_reports where file_id is null and file_name in ('qp42.pdf', 'ms42.pdf')) = 19, 'reports outlive the file';
end $$;
insert into public.library_files (provider, drive_id, file_name, syllabus_id, year, series, paper_number, variant)
  values ('gdrive', 'viewer_new42', 'new42.pdf', tests.id('syl'), 2023, 'May/Jun', '4', '2');
insert into ids select 'new42', id from public.library_files where drive_id = 'viewer_new42';
select tests.login(tests.id('a'));
do $$ begin assert public.paper_view(tests.id('new42')) #>> '{me,done_at}' is not null, 'a replaced file keeps the student''s tick'; end $$;
select tests.logout();

delete from auth.users where id = tests.id('reviewer');
do $$ begin assert (select resolved_by is null and status = 'resolved' from public.paper_reports where id = tests.id('report')), 'a staff account can go, the report stays closed'; end $$;
delete from auth.users where id = tests.id('a');
do $$ begin
  assert (select count(*) from public.paper_progress) + (select count(*) from public.mock_attempts) + (select count(*) from public.paper_annotations)
       + (select count(*) from public.paper_reports) = 0, 'a deleted account takes everything with it';
end $$;

-- the helpers are not for the browser
do $$ begin
  assert not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
      and p.proname in ('paper_known_facts', 'mock_json', 'annotation_space_full', 'paper_key_of')
      and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))), 'internal functions stay internal';
end $$;
rollback;
