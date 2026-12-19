-- Triggers: question totals, generated paper totals, ltree paths, part depth, derived topics,
-- validity rows, updated_at, audit rows, profile creation.
begin;
\ir _helpers.sql

-- question total_marks = sum of part marks (container parts carry no marks); search text
do $$
declare
  v_q uuid := tests.new_question('TM');
  v_c uuid;
  v_i uuid;
begin
  assert (select total_marks from public.questions where id = v_q) = 5, 'two parts 2 + 3';

  insert into public.question_parts (question_id, label, display_label, content, marks, sort_order)
    values (v_q, 'c', 'TM(c)', '{"v":1,"blocks":[]}', null, 3) returning id into v_c;
  insert into public.question_parts (question_id, parent_part_id, label, display_label, content, marks)
    values (v_q, v_c, 'i', 'TM(c)(i)', '{"v":1,"blocks":[]}', 1) returning id into v_i;
  insert into public.question_parts (question_id, parent_part_id, label, display_label, content, marks)
    values (v_q, v_c, 'ii', 'TM(c)(ii)', '{"v":1,"blocks":[]}', 4);
  assert (select total_marks from public.questions where id = v_q) = 10, 'nested parts add up to 10';

  update public.question_parts set marks = 6 where id = v_i;
  assert (select total_marks from public.questions where id = v_q) = 15, 'update part marks -> 15';

  delete from public.question_parts where id = v_c;  -- cascades to (c)(i), (c)(ii)
  assert (select total_marks from public.questions where id = v_q) = 5, 'delete container subtree -> 5';

  -- depth follows the parent chain
  insert into public.question_parts (question_id, label, display_label, content, marks)
    values (v_q, 'd', 'TM(d)', '{"v":1,"blocks":[]}', null) returning id into v_c;
  insert into public.question_parts (question_id, parent_part_id, label, display_label, content, marks)
    values (v_q, v_c, 'i', 'TM(d)(i)', '{"v":1,"blocks":[]}', 1) returning id into v_i;
  assert (select depth from public.question_parts where id = v_i) = 1, 'depth 1';

  -- search text and full-text search include stem and part content
  assert (select search_text from public.questions where id = v_q) like 'Zebra stem text%', 'search text starts with stem';
  assert (select search_text from public.questions where id = v_q) like '%x^2%', 'search text includes LaTeX';
  assert exists (select 1 from public.questions where id = v_q and search @@ plainto_tsquery('english', 'zebra')), 'tsvector search';
  assert exists (select 1 from public.questions where id = v_q and search_text % 'Zebra stem text'), 'trigram search';
end $$;

-- generated_papers.total_marks = sum of item marks; item marks derived from the source
do $$
declare
  v_user uuid := '00000000-0000-4000-8000-00000000000a';
  v_q1 uuid; v_q2 uuid; v_nested uuid; v_container uuid;
  v_ver uuid;
  v_paper uuid;
  v_item uuid;
  v_req uuid;
  v_ai uuid;
  v_expected int;
begin
  -- a seeded question with a container part that has sub-parts
  select p.question_id, p.parent_part_id into v_nested, v_container
  from public.question_parts p join public.questions q on q.id = p.question_id
  where p.depth = 1 and q.status = 'approved' limit 1;
  select syllabus_version_id into v_ver from public.questions where id = v_nested;
  select id into v_q1 from public.questions where status = 'approved' and syllabus_version_id = v_ver and id <> v_nested order by id limit 1;
  select id into v_q2 from public.questions where status = 'approved' and syllabus_version_id = v_ver and id not in (v_nested, v_q1) order by id limit 1;

  insert into public.generated_papers (user_id, title, syllabus_version_id, total_marks)
    values (v_user, 'Totals', v_ver, 77) returning id into v_paper;
  assert (select total_marks from public.generated_papers where id = v_paper) = 0, 'new paper total is 0 whatever the client sends';

  insert into public.generated_paper_items (paper_id, position, question_id, marks) values (v_paper, 1, v_q1, 999) returning id into v_item;
  assert (select marks from public.generated_paper_items where id = v_item) = (select total_marks from public.questions where id = v_q1),
    'whole-question item marks = question total (client value ignored)';

  insert into public.generated_paper_items (paper_id, position, question_id) values (v_paper, 2, v_q2);
  -- only the container part: its sub-parts' marks are included
  insert into public.generated_paper_items (paper_id, position, question_id, included_part_ids)
    values (v_paper, 3, v_nested, array[v_container]);
  select coalesce(sum(marks), 0) into v_expected from public.question_parts where parent_part_id = v_container;
  assert (select marks from public.generated_paper_items where paper_id = v_paper and position = 3) = v_expected,
    'container part item = sum of its sub-parts';

  select sum(total_marks) into v_expected from public.questions where id in (v_q1, v_q2);
  v_expected := v_expected + (select coalesce(sum(marks), 0) from public.question_parts where parent_part_id = v_container);
  assert (select total_marks from public.generated_papers where id = v_paper) = v_expected, 'paper total = sum of items';

  -- AI question item
  insert into public.ai_generation_requests (user_id, status) values (v_user, 'succeeded') returning id into v_req;
  insert into public.ai_generated_questions (request_id, user_id, content, total_marks) values (v_req, v_user, '{}', 6) returning id into v_ai;
  insert into public.generated_paper_items (paper_id, position, ai_question_id) values (v_paper, 4, v_ai);
  assert (select total_marks from public.generated_papers where id = v_paper) = v_expected + 6, 'AI item adds its marks';

  delete from public.generated_paper_items where id = v_item;
  assert (select total_marks from public.generated_papers where id = v_paper) = v_expected + 6 - (select total_marks from public.questions where id = v_q1),
    'removing an item lowers the total';

  update public.generated_papers set total_marks = 1 where id = v_paper;
  assert (select total_marks from public.generated_papers where id = v_paper) <> 1, 'paper total cannot be set by hand';

  -- reordering two items inside one transaction (deferred unique position)
  update public.generated_paper_items set position = case position when 2 then 3 else 2 end where paper_id = v_paper and position in (2, 3);

  -- included parts must belong to the question; the question must be approved
  perform tests.expect_error(format('insert into public.generated_paper_items (paper_id, position, question_id, included_part_ids) values (%L, 9, %L, array[%L]::uuid[])',
    v_paper, v_q2, (select id from public.question_parts where question_id = v_q1 limit 1)), '23514', 'foreign part');
  perform tests.expect_error(format('insert into public.generated_paper_items (paper_id, position, question_id) values (%L, 9, %L)',
    v_paper, tests.new_question('NA')), '23514', 'unapproved question');
end $$;

-- ltree paths: computed on insert, re-derived for the whole subtree on move
do $$
declare
  v_ver uuid;
  v_ch1 uuid; v_ch2 uuid; v_top uuid; v_sub uuid;
begin
  select id into v_ver from public.syllabus_versions where status = 'active' limit 1;
  insert into public.syllabus_nodes (syllabus_version_id, level, code, title) values (v_ver, 'chapter', 'T-CH1', 'Test chapter 1') returning id into v_ch1;
  insert into public.syllabus_nodes (syllabus_version_id, level, code, title) values (v_ver, 'chapter', 'T-CH2', 'Test chapter 2') returning id into v_ch2;
  insert into public.syllabus_nodes (syllabus_version_id, parent_id, level, code, title) values (v_ver, v_ch1, 'topic', 'T-T1', 'Test topic') returning id into v_top;
  insert into public.syllabus_nodes (syllabus_version_id, parent_id, level, code, title) values (v_ver, v_top, 'subtopic', 'T-S1', 'Test subtopic') returning id into v_sub;

  assert (select path from public.syllabus_nodes where id = v_ch1) = text2ltree(replace(v_ch1::text, '-', '_')), 'root path = own label';
  assert (select nlevel(path) from public.syllabus_nodes where id = v_sub) = 3, 'subtopic at level 3';
  assert (select path from public.syllabus_nodes where id = v_sub) <@ (select path from public.syllabus_nodes where id = v_ch1), 'subtopic under chapter 1';
  assert (select count(*) from public.syllabus_nodes where path <@ (select path from public.syllabus_nodes where id = v_ch1)) = 3, 'subtree query';

  update public.syllabus_nodes set parent_id = v_ch2 where id = v_top;
  assert (select path from public.syllabus_nodes where id = v_sub) <@ (select path from public.syllabus_nodes where id = v_ch2), 'subtopic moved with its topic';
  assert not ((select path from public.syllabus_nodes where id = v_sub) <@ (select path from public.syllabus_nodes where id = v_ch1)), 'no longer under chapter 1';
  assert (select count(*) from public.syllabus_nodes where path <@ (select path from public.syllabus_nodes where id = v_ch2)) = 3, 'subtree moved';

  -- seeded trees: every node's path is its parent's path plus one label
  assert not exists (select 1 from public.syllabus_nodes c join public.syllabus_nodes p on p.id = c.parent_id
                     where c.path <> p.path || text2ltree(replace(c.id::text, '-', '_'))), 'seeded paths consistent';
end $$;

-- derived rows: validity for the version a question was set under; question_topics from part topics
do $$
declare
  v_q uuid := tests.new_question('DR');
  v_part uuid := (select id from public.question_parts where question_id = v_q and label = 'a');
  v_part_b uuid := (select id from public.question_parts where question_id = v_q and label = 'b');
  v_node uuid;
begin
  assert exists (select 1 from public.question_syllabus_validity v join public.questions q on q.id = v.question_id
                 where q.id = v_q and v.syllabus_version_id = q.syllabus_version_id and v.status = 'valid'), 'own-version validity row';

  select n.id into v_node from public.syllabus_nodes n join public.questions q on q.syllabus_version_id = n.syllabus_version_id
  where q.id = v_q and n.level = 'subtopic' limit 1;
  insert into public.question_part_topics (part_id, syllabus_node_id, is_primary) values (v_part, v_node, true);
  insert into public.question_part_topics (part_id, syllabus_node_id) values (v_part_b, v_node);
  assert exists (select 1 from public.question_topics where question_id = v_q and syllabus_node_id = v_node and derived_from_parts and is_primary),
    'question topic derived from part topics';
  delete from public.question_part_topics where part_id = v_part;
  assert exists (select 1 from public.question_topics where question_id = v_q and syllabus_node_id = v_node), 'kept while another part has it';
  delete from public.question_part_topics where part_id = v_part_b;
  assert not exists (select 1 from public.question_topics where question_id = v_q and syllabus_node_id = v_node), 'removed with the last part topic';
end $$;

-- updated_at is maintained by trigger
do $$
declare
  v_id uuid := (select id from public.exam_boards limit 1);
begin
  update public.exam_boards set updated_at = '2000-01-01', name = name where id = v_id;
  assert (select updated_at from public.exam_boards where id = v_id) = now(), 'updated_at set to now()';
end $$;

-- audit rows with actor, action and before/after
do $$
declare
  v_admin uuid := '00000000-0000-4000-8000-0000000000ad';
  v_q uuid := tests.new_question('AU');
  v_board uuid;
begin
  perform set_config('request.jwt.claim.sub', v_admin::text, true);
  insert into public.exam_boards (slug, name) values ('audit-test-board', 'Audit test board') returning id into v_board;
  assert exists (select 1 from public.audit_log where table_name = 'exam_boards' and row_id = v_board and action = 'insert'
                 and actor_id = v_admin and after ->> 'slug' = 'audit-test-board' and before is null), 'insert audited';

  update public.exam_boards set name = 'Renamed' where id = v_board;
  assert exists (select 1 from public.audit_log where row_id = v_board and action = 'update'
                 and before ->> 'name' = 'Audit test board' and after ->> 'name' = 'Renamed'), 'update audited';

  update public.questions set status = 'approved', verified_at = now(), licence_status = 'permitted' where id = v_q;
  assert exists (select 1 from public.audit_log where row_id = v_q and action = 'approve'), 'approval audited as approve';

  insert into public.entitlement_overrides (user_id, feature_key) values ('00000000-0000-4000-8000-00000000000a', 'ai.generate');
  assert exists (select 1 from public.audit_log where table_name = 'entitlement_overrides' and action = 'grant'), 'grant audited';

  delete from public.exam_boards where id = v_board;
  assert exists (select 1 from public.audit_log where row_id = v_board and action = 'delete' and after is null), 'delete audited';
  perform set_config('request.jwt.claim.sub', '', true);
end $$;

-- a profile row is created on sign-up
do $$
declare
  v_new uuid := '00000000-0000-4000-8000-0000000000f1';
begin
  insert into auth.users (id) values (v_new);
  assert exists (select 1 from public.profiles where id = v_new), 'profile created by trigger';
end $$;

rollback;
