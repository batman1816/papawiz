-- docs/database.md §6 integrity rules, one block per rule, plus duplicate-prevention uniques.
begin;
\ir _helpers.sql

-- Rule 1: a syllabus's qualification belongs to the same board (composite FK)
do $$
declare
  v_edx uuid := (select id from public.exam_boards where slug = 'pearson-edexcel');
  v_cie_qual uuid := (select q.id from public.qualifications q join public.exam_boards b on b.id = q.board_id where b.slug = 'cambridge-international');
  v_subj uuid := (select id from public.subjects where slug = 'physics');
begin
  perform tests.expect_error(format(
    'insert into public.syllabuses (board_id, qualification_id, subject_id, code, title) values (%L, %L, %L, %L, %L)',
    v_edx, v_cie_qual, v_subj, 'X1', 'Cross-board'), '23503', 'rule 1');
end $$;

-- Rule 2: a syllabus node and its parent are in the same syllabus version (composite FK); no cycles
do $$
declare
  v_v1 uuid; v_v2 uuid; v_parent_v1 uuid; v_chapter uuid; v_sub uuid;
begin
  select v.id into v_v1 from public.syllabus_versions v join public.syllabuses s on s.id = v.syllabus_id where s.code = '0580' and s.board_id = (select id from public.exam_boards where slug = 'cambridge-international') and v.status = 'retired';
  select v.id into v_v2 from public.syllabus_versions v join public.syllabuses s on s.id = v.syllabus_id where s.code = '0580' and s.board_id = (select id from public.exam_boards where slug = 'cambridge-international') and v.status = 'active';
  select id into v_parent_v1 from public.syllabus_nodes where syllabus_version_id = v_v1 and code = 'C1';
  perform tests.expect_error(format(
    'insert into public.syllabus_nodes (syllabus_version_id, parent_id, level, title) values (%L, %L, %L, %L)',
    v_v2, v_parent_v1, 'topic', 'Wrong version parent'), '23503', 'rule 2');

  -- moving a chapter under its own subtopic is refused
  select id into v_chapter from public.syllabus_nodes where syllabus_version_id = v_v2 and code = 'C2';
  select id into v_sub from public.syllabus_nodes where syllabus_version_id = v_v2 and code = 'C2.2.1';
  perform tests.expect_error(format('update public.syllabus_nodes set parent_id = %L where id = %L', v_sub, v_chapter), '23514', 'rule 2 cycle');
end $$;

-- Rule 3: question parts and their parent part are in the same question (composite FK)
do $$
declare
  v_q1 uuid := tests.new_question('R3a');
  v_q2 uuid := tests.new_question('R3b');
  v_other_part uuid := (select id from public.question_parts where question_id = v_q2 and label = 'a');
begin
  perform tests.expect_error(format(
    'insert into public.question_parts (question_id, parent_part_id, label, display_label, content, marks) values (%L, %L, %L, %L, %L, 1)',
    v_q1, v_other_part, 'i', 'R3a(a)(i)', '{"v":1,"blocks":[]}'), '23503', 'rule 3');
  -- assets and mark schemes attached to a part must be of the same question
  perform tests.expect_error(format(
    'insert into public.mark_schemes (question_id, part_id, content, marks) values (%L, %L, %L, 1)',
    v_q1, v_other_part, '{"v":1,"blocks":[]}'), '23503', 'rule 3 mark scheme');
end $$;

-- Rule 4: totals are derived (detailed cases in 03_triggers.sql)
do $$
declare
  v_q uuid := tests.new_question('R4');
begin
  update public.questions set total_marks = 99 where id = v_q;
  assert (select total_marks from public.questions where id = v_q) = 5, 'rule 4: manual total is overridden by the parts sum';
end $$;

-- Rule 5: an approved question must be verified and permitted/licensed
do $$
declare
  v_q uuid := tests.new_question('R5');
begin
  perform tests.expect_error(format('update public.questions set status = ''approved'' where id = %L', v_q), '23514', 'rule 5 unverified');
  perform tests.expect_error(format('update public.questions set status = ''approved'', verified_at = now(), licence_status = ''unknown'' where id = %L', v_q), '23514', 'rule 5 unknown licence');
  perform tests.expect_error(format('update public.questions set status = ''approved'', verified_at = now(), licence_status = ''restricted'' where id = %L', v_q), '23514', 'rule 5 restricted');
  update public.questions set status = 'approved', verified_at = now(), licence_status = 'licensed' where id = v_q;
  assert (select status from public.questions where id = v_q) = 'approved', 'rule 5: verified + licensed can be approved';
  -- an approved question cannot lose its licence or verification
  perform tests.expect_error(format('update public.questions set licence_status = ''withdrawn'' where id = %L', v_q), '23514', 'rule 5 withdraw');
end $$;

-- Rule 6: a generated paper item references exactly one source; no duplicates within a paper
do $$
declare
  v_user uuid := '00000000-0000-4000-8000-00000000000a';
  v_ver uuid := (select syllabus_version_id from public.questions where status = 'approved' limit 1);
  v_q uuid := (select id from public.questions where status = 'approved' and syllabus_version_id = v_ver limit 1);
  v_paper uuid;
  v_req uuid;
  v_ai uuid;
begin
  insert into public.generated_papers (user_id, title, syllabus_version_id) values (v_user, 'Rule 6', v_ver) returning id into v_paper;
  insert into public.ai_generation_requests (user_id, source_question_id, status) values (v_user, v_q, 'succeeded') returning id into v_req;
  insert into public.ai_generated_questions (request_id, user_id, source_question_id, content, total_marks)
    values (v_req, v_user, v_q, '{"v":1,"stem":null,"parts":[]}', 4) returning id into v_ai;

  perform tests.expect_error(format('insert into public.generated_paper_items (paper_id, position) values (%L, 1)', v_paper), '23514', 'rule 6 none');
  perform tests.expect_error(format('insert into public.generated_paper_items (paper_id, position, question_id, ai_question_id) values (%L, 1, %L, %L)', v_paper, v_q, v_ai), '23514', 'rule 6 both');

  insert into public.generated_paper_items (paper_id, position, question_id) values (v_paper, 1, v_q);
  insert into public.generated_paper_items (paper_id, position, ai_question_id) values (v_paper, 2, v_ai);
  perform tests.expect_error(format('insert into public.generated_paper_items (paper_id, position, question_id) values (%L, 3, %L)', v_paper, v_q), '23505', 'rule 6 duplicate question');
  perform tests.expect_error(format('insert into public.generated_paper_items (paper_id, position, ai_question_id) values (%L, 4, %L)', v_paper, v_ai), '23505', 'rule 6 duplicate AI question');
end $$;

-- Rule 7: AI content can only live in ai_generated_questions
do $$
declare
  v_ver uuid := (select syllabus_version_id from public.questions limit 1);
  v_doc uuid := (select id from public.source_documents limit 1);
  v_user_b uuid := '00000000-0000-4000-8000-00000000000b';
  v_req uuid;
  v_ai uuid;
  v_paper uuid;
begin
  -- a bank question needs a source document ...
  perform tests.expect_error(format(
    'insert into public.questions (syllabus_version_id, question_number) values (%L, %L)', v_ver, 'AI1'), '23502', 'rule 7 no source document');
  -- ... and cannot claim AI origin
  perform tests.expect_error(format(
    'insert into public.questions (source_document_id, syllabus_version_id, question_number, provenance) values (%L, %L, %L, %L)',
    v_doc, v_ver, 'AI2', '{"origin":"ai"}'), '23514', 'rule 7 ai provenance');
  -- AI rows are always origin = 'ai'
  insert into public.ai_generation_requests (user_id) values (v_user_b) returning id into v_req;
  perform tests.expect_error(format(
    'insert into public.ai_generated_questions (request_id, user_id, content, origin) values (%L, %L, %L, %L)',
    v_req, v_user_b, '{}', 'past_paper'), '23514', 'rule 7 origin');
  -- an AI question must belong to the requesting user
  perform tests.expect_error(format(
    'insert into public.ai_generated_questions (request_id, user_id, content) values (%L, %L, %L)',
    v_req, '00000000-0000-4000-8000-00000000000a', '{}'), '23503', 'rule 7 request owner');
  -- and can only go into its owner's papers
  insert into public.ai_generated_questions (request_id, user_id, content, total_marks) values (v_req, v_user_b, '{}', 3) returning id into v_ai;
  insert into public.generated_papers (user_id, title, syllabus_version_id) values ('00000000-0000-4000-8000-00000000000a', 'Not B''s', v_ver) returning id into v_paper;
  perform tests.expect_error(format('insert into public.generated_paper_items (paper_id, position, ai_question_id) values (%L, 1, %L)', v_paper, v_ai), '23514', 'rule 7 foreign AI question');
end $$;

-- Rule 8: source_documents.sha256 is unique
do $$
declare
  v_sha text := (select sha256 from public.source_documents limit 1);
begin
  perform tests.expect_error(format(
    'insert into public.source_documents (kind, file_name, sha256) values (%L, %L, %L)', 'question_paper', 'dup.pdf', v_sha), '23505', 'rule 8');
end $$;

-- Rule 9: questions used in a generated paper are retired, never deleted; only unused drafts can be deleted
do $$
declare
  v_used uuid := tests.new_question('R9a', 'approved');
  v_draft uuid := tests.new_question('R9b');
  v_approved uuid := tests.new_question('R9c', 'approved');
  v_paper uuid;
begin
  insert into public.generated_papers (user_id, title, syllabus_version_id)
    select '00000000-0000-4000-8000-00000000000a', 'Rule 9', syllabus_version_id from public.questions where id = v_used
    returning id into v_paper;
  insert into public.generated_paper_items (paper_id, position, question_id) values (v_paper, 1, v_used);

  perform tests.expect_error(format('delete from public.questions where id = %L', v_used), '23001', 'rule 9 used');
  update public.questions set status = 'draft' where id = v_used;
  perform tests.expect_error(format('delete from public.questions where id = %L', v_used), '23001', 'rule 9 used even as draft');
  perform tests.expect_error(format('delete from public.questions where id = %L', v_approved), '23001', 'rule 9 approved');
  update public.questions set status = 'retired' where id = v_approved;
  assert (select status from public.questions where id = v_approved) = 'retired', 'rule 9: retire works';

  delete from public.questions where id = v_draft;
  assert not exists (select 1 from public.questions where id = v_draft), 'rule 9: unused draft can be deleted';
  assert not exists (select 1 from public.question_parts where question_id = v_draft), 'rule 9: parts deleted with the draft';
end $$;

-- Rule 10: audit_log is append-only, even for the superuser
do $$
begin
  assert (select count(*) from public.audit_log) > 0, 'rule 10: seed produced audit rows';
  perform tests.expect_error('update public.audit_log set action = ''delete''', '42501', 'rule 10 update');
  perform tests.expect_error('delete from public.audit_log', '42501', 'rule 10 delete');
  perform tests.expect_error('truncate public.audit_log', '42501', 'rule 10 truncate');
end $$;

-- Every question has at least one part (checked at commit)
do $$
declare
  v_ver uuid := (select syllabus_version_id from public.questions limit 1);
  v_doc uuid := (select id from public.source_documents limit 1);
begin
  perform tests.expect_error(format(
    'insert into public.questions (source_document_id, syllabus_version_id, question_number) values (%L, %L, %L); set constraints questions_have_parts immediate',
    v_doc, v_ver, 'NOPARTS'), '23514', 'question without parts');
end $$;

-- Duplicate prevention and other structural rules
do $$
declare
  r record;
  v_q uuid := tests.new_question('DUP');
begin
  select e.* into r from public.exam_sessions e limit 1;
  perform tests.expect_error(format('insert into public.exam_sessions (board_id, year, series) values (%L, %s, %L)', r.board_id, r.year, r.series), '23505', 'duplicate session');

  -- exam paper identity uses NULLS NOT DISTINCT: a second variant-less paper 1P in the same session is refused
  select p.* into r from public.exam_papers p where p.variant is null limit 1;
  perform tests.expect_error(format('insert into public.exam_papers (syllabus_version_id, session_id, paper_number) values (%L, %L, %L)',
    r.syllabus_version_id, r.session_id, r.paper_number), '23505', 'duplicate paper (null variant)');

  -- the session and the syllabus of a paper belong to the same board
  perform tests.expect_error(format('insert into public.exam_papers (syllabus_version_id, session_id, paper_number) values (%L, %L, %L)',
    r.syllabus_version_id,
    (select s.id from public.exam_sessions s where s.board_id <> (select board_id from public.exam_sessions where id = r.session_id) limit 1),
    '9'), '23514', 'paper board mismatch');

  -- one question number per paper
  select q.* into r from public.questions q where q.exam_paper_id is not null limit 1;
  perform tests.expect_error(format('insert into public.questions (exam_paper_id, source_document_id, syllabus_version_id, question_number) values (%L, %L, %L, %L)',
    r.exam_paper_id, r.source_document_id, r.syllabus_version_id, r.question_number), '23505', 'duplicate question number');

  -- a question's paper must be from the version the question was set under
  perform tests.expect_error(format('update public.questions set syllabus_version_id = %L where id = %L',
    (select id from public.syllabus_versions where id <> r.syllabus_version_id limit 1), r.id), '23503', 'question/paper version mismatch');

  -- part labels are unique among siblings; display labels unique within the question
  perform tests.expect_error(format('insert into public.question_parts (question_id, label, display_label, content) values (%L, %L, %L, %L)',
    v_q, 'a', 'DUP(a)x', '{"v":1,"blocks":[]}'), '23505', 'duplicate part label');

  -- content must follow the {v:1, blocks:[...]} format
  perform tests.expect_error(format('insert into public.question_parts (question_id, label, display_label, content) values (%L, %L, %L, %L)',
    v_q, 'z', 'DUP(z)', '{"text":"plain"}'), '23514', 'invalid content');

  -- the same lookup slug / topic link / tag twice
  perform tests.expect_error('insert into public.question_types (slug, name) values (''essay'', ''Essay again'')', '23505', 'duplicate type');
  perform tests.expect_error(format('insert into public.user_roles (user_id, role) values (%L, %L)', '00000000-0000-4000-8000-0000000000ad', 'admin'), '23505', 'duplicate role');
  perform tests.expect_error(format('insert into public.question_topics (question_id, syllabus_node_id) select question_id, syllabus_node_id from public.question_topics where question_id = %L limit 1',
    (select question_id from public.question_topics limit 1)), '23505', 'duplicate question topic');
end $$;

rollback;
