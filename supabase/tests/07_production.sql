-- Production layer (migrations 017-019): reference data, public catalogue RPCs, the premium
-- request flow, the one-time admin claim, contact messages and past-paper ingestion.
begin;
\ir _helpers.sql

create temporary table ids (k text primary key, v uuid);
grant select, insert, update on ids to public;

-- reference data (018)
do $$
begin
  assert (select count(*) from public.syllabuses s join public.exam_boards b on b.id = s.board_id
          where b.slug in ('cambridge', 'edexcel')) = 63, '63 reference syllabuses';
  assert (select count(*) from public.syllabus_versions v join public.syllabuses s on s.id = v.syllabus_id
          join public.exam_boards b on b.id = s.board_id
          where b.slug in ('cambridge', 'edexcel') and v.status = 'active') = 63, 'one active version each';
  assert (select count(*) from public.question_types) = 7, '7 question types';
  assert (select count(*) from public.difficulty_levels) = 3, '3 difficulty levels';
  assert (select array_agg(slug order by slug) from public.plans) = array['free', 'premium'], 'plans';
  assert (select count(*) from public.plan_features f join public.plans p on p.id = f.plan_id
          where p.slug = 'premium') = 8, '8 premium features';
  assert exists (select 1 from public.app_settings where key = 'billing.prices' and is_public), 'prices are public';
end $$;

-- anonymous visitors: catalogue and stats; nothing private
do $$
declare
  c jsonb;
begin
  perform tests.login_anon();
  c := public.catalog();
  assert jsonb_array_length(c) = 4, 'catalogue lists the 4 active boards';
  assert (select count(*) from jsonb_array_elements(c) b, jsonb_array_elements(b -> 'qualifications') q,
          jsonb_array_elements(q -> 'syllabuses') s) = 65, 'catalogue lists 65 syllabuses';
  assert (select max((s ->> 'questions')::int) from jsonb_array_elements(c) b, jsonb_array_elements(b -> 'qualifications') q,
          jsonb_array_elements(q -> 'syllabuses') s) > 0, 'sample syllabuses have usable questions';
  assert (public.public_stats() ->> 'questions')::int > 0, 'public stats count usable questions (with a printable asset)';
  assert (select count(*) from public.app_settings) = (select count(*) from public.app_settings where is_public),
    'anon reads public settings only';
  perform tests.expect_error('select * from public.engine_pool(null)', '42501', 'anon engine_pool');
  perform tests.expect_error('select public.my_account()', '42501', 'anon my_account');
  perform tests.expect_error($q$select public.request_premium('monthly', 'bkash', 'TX123456')$q$, '42501', 'anon request');
  perform tests.expect_error($q$select public.claim_admin('x')$q$, '42501', 'anon claim');
  perform tests.expect_error($q$select public.ingest_paper('{}')$q$, '42501', 'anon ingest');
  perform public.send_contact_message('Rahim', 'Rahim@Example.com', 'billing', 'I paid but premium is not active yet.');
  perform tests.logout();
  assert (select email from public.contact_messages) = 'rahim@example.com', 'contact message stored, email lower-cased';
end $$;

-- a signed-in user asks for premium; an admin approves
do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  v_req uuid;
begin
  perform tests.login(a);
  assert (public.my_account() -> 'subscription') is null or jsonb_typeof(public.my_account() -> 'subscription') = 'null',
    'no subscription yet';
  v_req := public.request_premium('monthly', 'bKash', 'TX-0001', '01700000000', 'first');
  insert into ids values ('req', v_req);
  assert (select amount from public.subscription_requests where id = v_req) = 299, 'price kept on the request';
  assert (select payment_method from public.subscription_requests where id = v_req) = 'bkash', 'method normalised';
  perform tests.expect_error($q$select public.request_premium('yearly', 'nagad', 'TX-0002')$q$, 'P0001', 'one pending request');
  perform tests.expect_error($q$select public.request_premium('weekly', 'nagad', 'TX-0003')$q$, '22023', 'bad period');
  perform tests.expect_error(format('select public.admin_decide_premium_request(%L, true)', v_req), '42501', 'user cannot approve');
  perform tests.expect_error(format('select public.admin_grant_premium(%L, 30)', a), '42501', 'user cannot grant');
  perform tests.expect_error('select public.admin_overview()', '42501', 'user cannot read overview');
  assert not public.has_entitlement(a, 'pdf.no_platform_watermark'), 'not premium before approval';
  assert (public.my_account() -> 'pending_request' ->> 'id')::uuid = v_req, 'pending request shown on the account';
  perform tests.logout();

  perform tests.login('00000000-0000-4000-8000-00000000000b');
  assert (select count(*) from public.subscription_requests) = 0, 'other users do not see the request';
  perform tests.logout();
end $$;

do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  v_sub uuid;
  v_req uuid := (select v from ids where k = 'req');
begin
  perform tests.login('00000000-0000-4000-8000-0000000000ad');
  v_sub := public.admin_decide_premium_request(v_req, true, 'paid');
  assert v_sub is not null, 'approval creates a subscription';
  assert public.has_entitlement(a, 'pdf.no_platform_watermark'), 'premium after approval';
  assert (select current_period_end = current_period_start + interval '1 month' from public.subscriptions where id = v_sub),
    'monthly period';
  perform tests.expect_error(format('select public.admin_decide_premium_request(%L, true)', v_req), 'P0001', 'decided once');
  -- a manual grant starts when the current period ends
  v_sub := public.admin_grant_premium(a, 30, 'gift');
  assert (select current_period_start from public.subscriptions where id = v_sub)
       >= (select max(current_period_end) from public.subscriptions where user_id = a and id <> v_sub), 'grant is appended';
  assert (public.admin_overview() ->> 'pending_requests')::int = 0, 'overview counts pending requests';
  assert (select count(*) from public.admin_list_users()) >= 5, 'admin lists users';
  perform tests.logout();
end $$;

-- the one-time admin claim
do $$
declare
  b uuid := '00000000-0000-4000-8000-00000000000b';
begin
  insert into public.app_settings (key, value)
  values ('admin.claim_code', jsonb_build_object('hash', extensions.crypt('let-me-in-123', extensions.gen_salt('bf'))));
  perform tests.login(b);
  assert not public.claim_admin('let-me-in-123'), 'refused while an admin exists';
  assert (select count(*) from public.app_settings where key = 'admin.claim_code') = 0, 'claim code is not readable';
  perform tests.logout();
  delete from public.user_roles where role = 'admin';
  perform tests.login(b);
  assert not public.claim_admin('wrong'), 'wrong code refused';
  assert public.claim_admin('let-me-in-123'), 'right code accepted';
  assert public.is_staff(array['admin']::public.staff_role[]), 'b is an admin now';
  perform tests.logout();
  assert not exists (select 1 from public.app_settings where key = 'admin.claim_code'), 'code used up';
end $$;

-- ingestion: topic tree, a paper with one approved and one uncertain question, re-ingest rules
do $$
declare
  editor uuid := '00000000-0000-4000-8000-0000000000e1';
  v_ver uuid := (select v.id from public.syllabus_versions v join public.syllabuses s on s.id = v.syllabus_id
                 join public.exam_boards b on b.id = s.board_id where b.slug = 'cambridge' and s.code = '0580');
  v_nodes jsonb;
  v_res jsonb;
  v_payload jsonb;
  v_q uuid;
begin
  perform tests.login('00000000-0000-4000-8000-00000000000a');
  perform tests.expect_error(format('select public.ingest_syllabus_tree(%L, %L)', v_ver, '[]'), '42501', 'users cannot ingest');
  perform tests.logout();

  perform tests.login(editor);
  v_nodes := public.ingest_syllabus_tree(v_ver, '[
    {"key": "c1", "level": "chapter", "code": "1", "title": "Number"},
    {"key": "t1", "parent_key": "c1", "level": "topic", "code": "1.1", "title": "Types of number"},
    {"key": "c2", "level": "chapter", "code": "2", "title": "Algebra"}]'::jsonb);
  assert (select count(*) from public.syllabus_nodes where syllabus_version_id = v_ver) = 3, 'tree stored';

  v_payload := jsonb_build_object(
    'syllabus_version_id', v_ver,
    'session', jsonb_build_object('year', 2024, 'series', 'm', 'month', 3),
    'paper', jsonb_build_object('paper_number', '2', 'variant', '2', 'component_code', '22', 'total_marks', 7),
    'licence', jsonb_build_object('status', 'owner_authorised', 'rights_holder', 'Test rights holder', 'notes', 'test'),
    'documents', jsonb_build_array(
      jsonb_build_object('key', 'qp', 'kind', 'question_paper', 'file_name', '0580_m24_qp_22.pdf', 'sha256', repeat('a', 64), 'page_count', 12),
      jsonb_build_object('key', 'ms', 'kind', 'mark_scheme', 'file_name', '0580_m24_ms_22.pdf', 'sha256', repeat('b', 64), 'page_count', 8)),
    'questions', jsonb_build_array(
      jsonb_build_object('question_number', '1', 'sort_order', 1, 'type', 'short_answer', 'difficulty', 'easy',
        'status', 'approved', 'page_start', 2, 'page_end', 2, 'content_hash', 'h1', 'extraction_confidence', 0.95,
        'parts', jsonb_build_array(
          jsonb_build_object('key', 'p', 'label', '1', 'display_label', '1', 'marks', 2, 'sort_order', 1, 'selectable_alone', true,
            'content', '{"v":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"Write 3.567 to 2 significant figures."}]}]}'::jsonb)),
        'assets', jsonb_build_array(jsonb_build_object('kind', 'page_crop', 'storage_path', 'qa/test-1.pdf', 'mime_type', 'application/pdf',
          'page_number', 2, 'bbox', jsonb_build_array(40, 60, 560, 200), 'meta', jsonb_build_object('segments', 1))),
        'mark_schemes', jsonb_build_array(jsonb_build_object('part_key', 'p', 'page_number', 3, 'marks', 2, 'status', 'approved',
          'content', '{"v":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"3.6"}]}]}'::jsonb)),
        'answers', jsonb_build_array(jsonb_build_object('part_key', 'p', 'answer_type', 'final_value', 'value_text', '3.6')),
        'topics', jsonb_build_array(jsonb_build_object('node_id', v_nodes ->> 't1', 'is_primary', true, 'confidence', 0.8))),
      jsonb_build_object('question_number', '2', 'sort_order', 2, 'type', 'structured', 'difficulty', 'medium',
        'status', 'needs_review', 'page_start', 3, 'page_end', 4, 'extraction_confidence', 0.4,
        'review', jsonb_build_object('reason', 'marks_mismatch'),
        'parts', jsonb_build_array(
          jsonb_build_object('key', 'a', 'label', 'a', 'display_label', '2(a)', 'marks', 2, 'sort_order', 1,
            'content', '{"v":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"Part a"}]}]}'::jsonb),
          jsonb_build_object('key', 'b', 'label', 'b', 'display_label', '2(b)', 'marks', 3, 'sort_order', 2,
            'content', '{"v":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"Part b"}]}]}'::jsonb)),
        'assets', jsonb_build_array(jsonb_build_object('kind', 'page_crop', 'storage_path', 'qa/test-2.pdf', 'mime_type', 'application/pdf', 'page_number', 3)))),
    'report', jsonb_build_object('pages', 12));

  v_res := public.ingest_paper(v_payload);
  assert (v_res ->> 'questions')::int = 2 and (v_res ->> 'needs_review')::int = 1, 'two questions, one for review';
  select id into v_q from public.questions where exam_paper_id = (v_res ->> 'exam_paper_id')::uuid and question_number = '1';
  insert into ids values ('q1', v_q), ('ver', v_ver);
  assert (select status from public.questions where id = v_q) = 'approved', 'approved question';
  assert (select licence_status from public.questions where id = v_q) = 'owner_authorised', 'licence recorded';
  assert (select total_marks from public.questions where id = v_q) = 2, 'marks from parts';
  assert exists (select 1 from public.review_items where entity_type = 'question' and reason = 'marks_mismatch'), 'review item opened';
  assert (select count(*) from public.ingestion_jobs where stage = 'ingest_paper') = 1, 'job logged';
  assert (select meta ->> 'segments' from public.question_assets where question_id = v_q) = '1', 'asset meta kept';
  assert (select questions from public.syllabus_tree(v_ver) where code = '1') = 1, 'chapter counts its topic''s question';
  assert (select count(*) from public.syllabus_sources(v_ver)) = 1, 'one source paper';

  -- re-ingesting the same paper replaces its questions
  v_res := public.ingest_paper(v_payload);
  assert (select count(*) from public.questions where exam_paper_id = (v_res ->> 'exam_paper_id')::uuid) = 2, 're-ingest replaces';
  assert (select count(*) from public.source_documents where sha256 in (repeat('a', 64), repeat('b', 64))) = 2, 'documents not duplicated';
  select id into v_q from public.questions where exam_paper_id = (v_res ->> 'exam_paper_id')::uuid and question_number = '1';
  update ids set v = v_q where k = 'q1';
  perform tests.logout();
end $$;

-- a user builds a paper from the ingested question; then re-ingest is refused
do $$
declare
  v_ver uuid := (select v from ids where k = 'ver');
  v_q uuid := (select v from ids where k = 'q1');
  v_paper uuid;
  v_render jsonb;
begin
  perform tests.login('00000000-0000-4000-8000-00000000000b');
  assert (select count(*) from public.engine_pool(v_ver)) = 1, 'pool has the one approved question';
  assert (select topics -> 0 ->> 'id' from public.engine_pool(v_ver)) is not null, 'pool carries topics';
  assert (select count(*) from public.engine_pool(v_ver, array[2023])) = 0, 'year filter';
  v_paper := public.save_paper(null, jsonb_build_object('title', 'Mock', 'syllabus_version_id', v_ver, 'target_marks', 2,
    'items', jsonb_build_array(jsonb_build_object('question_id', v_q))));
  v_render := public.paper_render_data(v_paper);
  assert jsonb_array_length(v_render -> 'items') = 1, 'render data has the item';
  assert v_render #>> '{items,0,assets,0,path}' = 'qa/test-1.pdf', 'render data has the asset path';
  -- worksheets and re-marking (migration 024)
  assert v_render #>> '{paper,kind}' = 'exam', 'papers default to exam';
  perform public.save_paper(v_paper, jsonb_build_object('title', 'Mock', 'kind', 'worksheet',
    'items', jsonb_build_array(jsonb_build_object('question_id', v_q, 'marks_override', 5))));
  v_render := public.paper_render_data(v_paper);
  assert v_render #>> '{paper,kind}' = 'worksheet', 'kind saved';
  assert (v_render #>> '{items,0,marks}')::int = 5, 'override replaces the mark';
  assert (v_render #>> '{items,0,natural_marks}')::int = (select total_marks from public.questions where id = v_q), 'board mark kept';
  assert (v_render #>> '{paper,total_marks}')::int = 5, 'paper total follows the override';
  perform tests.expect_error(format('select public.save_paper(%L, %L::jsonb)', v_paper, jsonb_build_object('items',
    jsonb_build_array(jsonb_build_object('question_id', v_q, 'marks_override', 0)))), '23514', 'override must be 1 or more');
  perform tests.expect_error(format('select public.save_paper(%L, %L::jsonb)', v_paper, jsonb_build_object('kind', 'quiz',
    'items', jsonb_build_array(jsonb_build_object('question_id', v_q)))), '23514', 'kind must be exam or worksheet');
  perform public.save_paper(v_paper, jsonb_build_object('kind', 'exam', 'items', jsonb_build_array(jsonb_build_object('question_id', v_q))));
  v_render := public.paper_render_data(v_paper);
  assert (v_render #>> '{items,0,marks}')::int = (select total_marks from public.questions where id = v_q), 'override cleared';
  assert public.record_question_usage(v_paper) = 1, 'usage recorded';
  assert (select recently_used from public.engine_pool(v_ver)), 'used question is flagged';
  perform tests.logout();

  perform tests.login('00000000-0000-4000-8000-00000000000a');
  assert public.paper_render_data(v_paper) is null, 'someone else''s paper returns nothing';
  perform tests.logout();

  perform tests.login('00000000-0000-4000-8000-0000000000e1');
  perform tests.expect_error(format('select public.ingest_paper(%L::jsonb)', (
    select jsonb_build_object('syllabus_version_id', v_ver, 'session', jsonb_build_object('year', 2024, 'series', 'm'),
      'paper', jsonb_build_object('paper_number', '2', 'variant', '2'),
      'documents', jsonb_build_array(jsonb_build_object('key', 'qp', 'kind', 'question_paper', 'file_name', 'x.pdf', 'sha256', repeat('a', 64))),
      'questions', '[]'::jsonb))), 'P0001', 'used papers are not re-ingested');
  perform tests.logout();
end $$;

rollback;
