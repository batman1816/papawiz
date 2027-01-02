-- Repairing a badly cut paper (migration 20270101180000): only the named questions change, ids and topics stay,
-- students' saved papers are safe, and the undo puts every row back.
begin;
\ir _helpers.sql
create temp table ids (k text primary key, v text);
grant all on ids to public;

create function tests.q(p_n text, p_marks int, p_status text, p_label text default null) returns jsonb language sql as $$
  select jsonb_build_object('question_number', p_n, 'sort_order', p_n::int, 'type', 'short_answer', 'difficulty', 'easy',
    'status', p_status, 'page_start', 2, 'page_end', 2, 'content_hash', 'h' || p_n || p_marks, 'extraction_confidence', 0.9,
    'review', jsonb_build_object('reason', 'test reason'),
    'parts', jsonb_build_array(jsonb_build_object('key', 'q', 'label', p_n, 'display_label', p_n, 'marks', p_marks, 'sort_order', 1,
      'content', jsonb_build_object('v', 1, 'blocks', jsonb_build_array(jsonb_build_object('type', 'paragraph',
        'inlines', jsonb_build_array(jsonb_build_object('type', 'text', 'text', coalesce(p_label, 'question ' || p_n)))))))),
    'assets', jsonb_build_array(jsonb_build_object('kind', 'page_crop', 'storage_path', 'qa/' || p_n || '-' || p_marks || '.pdf',
      'mime_type', 'application/pdf', 'page_number', 2, 'bbox', jsonb_build_array(40, 60, 560, 200))))
$$;

do $$
declare
  v_ver uuid := (select v.id from public.syllabus_versions v join public.syllabuses s on s.id = v.syllabus_id
                 join public.exam_boards b on b.id = s.board_id where b.slug = 'cambridge' and s.code = '0580');
  v_res jsonb; v_paper uuid; q1 public.questions; q2 public.questions; v_add uuid := gen_random_uuid();
  v_node uuid; v_before jsonb; v_plan jsonb;
begin
  perform tests.login('00000000-0000-4000-8000-0000000000e1');
  v_res := public.ingest_paper(jsonb_build_object('syllabus_version_id', v_ver,
    'session', jsonb_build_object('year', 2019, 'series', 'm', 'month', 3),
    'paper', jsonb_build_object('paper_number', '2', 'variant', '2', 'component_code', '22', 'total_marks', 9),
    'licence', jsonb_build_object('status', 'owner_authorised'),
    'documents', jsonb_build_array(jsonb_build_object('key', 'qp', 'kind', 'question_paper', 'file_name', 'r.pdf', 'sha256', repeat('e', 64))),
    'questions', jsonb_build_array(tests.q('1', 0, 'needs_review'), tests.q('2', 7, 'approved', 'two questions in one'))));
  v_paper := (v_res ->> 'exam_paper_id')::uuid;
  select * into q1 from public.questions where exam_paper_id = v_paper and question_number = '1';
  select * into q2 from public.questions where exam_paper_id = v_paper and question_number = '2';
  v_node := (public.ingest_syllabus_tree(v_ver, '[{"key": "c", "level": "chapter", "code": "1", "title": "Number"}]'::jsonb, true) ->> 'c')::uuid;
  insert into public.question_topics (question_id, syllabus_node_id, is_primary, source) values (q2.id, v_node, true, 'admin');

  -- the rows as repair.py saves them for the undo
  select jsonb_build_object('added', jsonb_build_array(v_add), 'questions', jsonb_agg(jsonb_build_object(
      'question', to_jsonb(q) - 'search',
      'parts', (select jsonb_agg(to_jsonb(x)) from public.question_parts x where x.question_id = q.id),
      'assets', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.question_assets x where x.question_id = q.id),
      'mark_schemes', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.mark_schemes x where x.question_id = q.id),
      'answers', '[]'::jsonb,
      'review_items', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.review_items x where x.entity_id = q.id))))
    into v_before from public.questions q where q.exam_paper_id = v_paper;

  v_plan := jsonb_build_object('exam_paper_id', v_paper, 'changes', jsonb_build_array(
    jsonb_build_object('action', 'marks', 'id', q1.id, 'updated_at', q1.updated_at, 'status', 'approved',
      'parts', jsonb_build_array(jsonb_build_object('display_label', '1', 'marks', 2))),
    jsonb_build_object('action', 'replace', 'id', q2.id, 'updated_at', q2.updated_at, 'question', tests.q('2', 3, 'approved')),
    jsonb_build_object('action', 'add', 'id', v_add, 'question', tests.q('3', 4, 'needs_review'))));

  perform tests.logout();
  perform tests.login('00000000-0000-4000-8000-00000000000a');
  perform tests.expect_error(format('select public.repair_paper(%L::jsonb)', v_plan), '42501', 'students cannot repair');
  perform tests.expect_error(format('select public.repair_undo(%L::jsonb)', v_before), '42501', 'students cannot undo');
  perform tests.logout();
  perform tests.login('00000000-0000-4000-8000-0000000000e1');

  v_res := public.repair_paper(v_plan);
  assert v_res = '{"added": 1, "replaced": 1, "marks": 1, "text": 0, "retired": 0}'::jsonb, 'counts: ' || v_res;
  assert (select total_marks from public.questions where id = q1.id) = 2 and (select status from public.questions where id = q1.id) = 'approved', 'marks';
  assert (select storage_path from public.question_assets where question_id = q1.id) = 'qa/1-0.pdf', 'marks keep the picture';
  assert (select total_marks from public.questions where id = q2.id) = 3, 'replaced';
  assert (select storage_path from public.question_assets where question_id = q2.id) = 'qa/2-3.pdf', 'new picture';
  assert (select count(*) from public.question_topics where question_id = q2.id) = 1, 'topics stay';
  assert (select total_marks from public.questions where id = v_add) = 4, 'added';
  assert (select count(*) from public.review_items where entity_id = v_add and status = 'open') = 1, 'added one waits for review';
  assert (select count(*) from public.review_items where entity_id = q1.id and status = 'open') = 0, 'review closed';
  perform tests.expect_error(format('select public.repair_paper(%L::jsonb)', jsonb_build_object('exam_paper_id', v_paper, 'changes',
    jsonb_build_array(jsonb_build_object('action', 'replace', 'id', q2.id, 'updated_at', '2000-01-01', 'question', tests.q('2', 9, 'approved'))))),
    '40001', 'stale plan');

  v_res := public.repair_undo(v_before);
  assert v_res = '{"removed": 1, "restored": 2}'::jsonb, 'undo counts: ' || v_res;
  assert (select count(*) from public.questions where exam_paper_id = v_paper) = 2, 'added question gone';
  assert (select total_marks from public.questions where id = q1.id) = 0 and (select status from public.questions where id = q1.id) = 'needs_review', 'q1 back';
  assert (select total_marks from public.questions where id = q2.id) = 7, 'q2 back';
  assert (select storage_path from public.question_assets where question_id = q2.id) = 'qa/2-7.pdf', 'old picture back';
  assert (select count(*) from public.review_items where entity_id = q1.id and status = 'open') = 1, 'review item back';

  -- a thing that is no question is retired, and the undo brings it back
  select * into q1 from public.questions where id = q1.id;
  perform public.repair_paper(jsonb_build_object('exam_paper_id', v_paper, 'changes', jsonb_build_array(
    jsonb_build_object('action', 'retire', 'id', q1.id, 'updated_at', q1.updated_at))));
  assert (select status from public.questions where id = q1.id) = 'retired', 'retired';
  perform public.repair_undo(jsonb_build_object('added', '[]'::jsonb, 'questions', jsonb_build_array(v_before -> 'questions' -> 0, v_before -> 'questions' -> 1)));
  assert (select count(*) from public.questions where exam_paper_id = v_paper and status = 'retired') = 0, 'retire undone';

  -- a question in a saved paper: marks only
  insert into ids values ('paper', v_paper), ('q2', q2.id);
  perform tests.logout();
  perform tests.login('00000000-0000-4000-8000-00000000000b');
  perform public.save_paper(null, jsonb_build_object('title', 'Mine', 'syllabus_version_id', v_ver, 'target_marks', 7,
    'items', jsonb_build_array(jsonb_build_object('question_id', q2.id))));
  perform tests.logout();
  perform tests.login('00000000-0000-4000-8000-0000000000e1');
  select * into q2 from public.questions where id = q2.id;
  assert public.repair_used(v_paper) = jsonb_build_array(q2.id), 'used questions are listed';
  perform tests.expect_error(format('select public.repair_paper(%L::jsonb)', jsonb_build_object('exam_paper_id', v_paper, 'changes',
    jsonb_build_array(jsonb_build_object('action', 'replace', 'id', q2.id, 'updated_at', q2.updated_at, 'question', tests.q('2', 3, 'approved'))))),
    'P0001', 'used questions are not replaced');
  perform public.repair_paper(jsonb_build_object('exam_paper_id', v_paper, 'changes', jsonb_build_array(jsonb_build_object(
    'action', 'marks', 'id', q2.id, 'updated_at', q2.updated_at, 'status', 'approved',
    'parts', jsonb_build_array(jsonb_build_object('display_label', '2', 'marks', 8))))));
  assert (select total_marks from public.questions where id = q2.id) = 8, 'used question: marks corrected';
  perform tests.logout();
end $$;
rollback;
