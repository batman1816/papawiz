-- Row Level Security (docs/database.md §7) for anon, ordinary users, staff roles and the service role.
begin;
\ir _helpers.sql

-- setup as superuser: papers, AI rows and a subscription for users a and b
create temporary table ids (k text primary key, v uuid);
grant select on ids to public;
do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  b uuid := '00000000-0000-4000-8000-00000000000b';
  v_ver uuid := (select syllabus_version_id from public.questions where status = 'approved' limit 1);
  v_paper_b uuid;
  v_req uuid;
begin
  insert into ids values ('ver', v_ver);
  insert into ids select 'q', id from public.questions where status = 'approved' and syllabus_version_id = v_ver limit 1;
  insert into public.generated_papers (user_id, title, syllabus_version_id) values (b, 'B''s paper', v_ver) returning id into v_paper_b;
  insert into ids values ('paper_b', v_paper_b);
  insert into public.generated_paper_items (paper_id, position, question_id) values (v_paper_b, 1, (select v from ids where k = 'q'));
  insert into public.ai_generation_requests (user_id, status) values (a, 'succeeded') returning id into v_req;
  insert into ids values ('req_a', v_req);
  insert into public.ai_generation_requests (user_id, status) values (b, 'succeeded');
  insert into public.subscriptions (user_id, plan_id, status, current_period_end)
    values (b, (select id from public.plans where slug = 'premium'), 'active', now() + interval '30 days');
  -- one inactive board that nobody outside staff may see
  insert into public.exam_boards (slug, name, is_active) values ('hidden-board', 'Hidden board', false);
end $$;

-- anonymous visitors: active catalogue only, no question content, no user data
do $$
begin
  perform tests.login_anon();
  assert (select count(*) from public.exam_boards) = 4, 'anon sees the 4 active boards (2 sample, 2 reference)';
  assert not exists (select 1 from public.exam_boards where slug = 'hidden-board'), 'anon does not see inactive boards';
  assert (select count(*) from public.syllabus_nodes) > 0, 'anon reads the topic tree';
  assert (select count(*) from public.question_types) = 7, 'anon reads question types';
  assert (select count(*) from public.questions) = 0, 'anon: no questions';
  assert (select count(*) from public.question_parts) = 0, 'anon: no parts';
  assert (select count(*) from public.mark_schemes) = 0, 'anon: no mark schemes';
  assert (select count(*) from public.answers) = 0, 'anon: no answers';
  assert (select count(*) from public.source_documents) = 0, 'anon: no source documents';
  assert (select count(*) from public.generated_papers) = 0, 'anon: no papers';
  assert (select count(*) from public.paper_templates) = 1, 'anon reads the system template';
  assert (select count(*) from public.plans) = 0, 'anon: plan catalogue is for signed-in users';
  perform tests.expect_error('insert into public.exam_boards (slug, name) values (''x'', ''x'')', '42501', 'anon insert board');
  perform tests.logout();
end $$;

-- an ordinary signed-in user
do $$
declare
  a uuid := '00000000-0000-4000-8000-00000000000a';
  b uuid := '00000000-0000-4000-8000-00000000000b';
  v_paper uuid;
  v_n int;
begin
  perform tests.login(a);

  -- catalogue yes, question content no
  assert (select count(*) from public.exam_boards) = 4, 'user sees active boards';
  assert (select count(*) from public.questions) = 0, 'user cannot read questions';
  assert (select count(*) from public.question_parts) = 0, 'user cannot read parts';
  assert (select count(*) from public.question_assets) = 0, 'user cannot read assets';
  assert (select count(*) from public.mark_schemes) = 0, 'user cannot read mark schemes';
  assert (select count(*) from public.answers) = 0, 'user cannot read answers';
  assert (select count(*) from public.question_topics) = 0, 'user cannot read question topics';
  assert (select count(*) from public.audit_log) = 0, 'user cannot read the audit log';
  assert (select count(*) from public.review_items) = 0, 'user cannot read the review queue';

  -- an UPDATE on invisible rows changes nothing
  update public.questions set status = 'retired' where id = (select v from ids where k = 'q');
  get diagnostics v_n = row_count;
  assert v_n = 0, 'user cannot update questions';

  -- own generated papers only
  insert into public.generated_papers (user_id, title, syllabus_version_id) values (a, 'A''s paper', (select v from ids where k = 'ver'))
    returning id into v_paper;
  insert into public.generated_paper_items (paper_id, position, question_id) values (v_paper, 1, (select v from ids where k = 'q'));
  assert (select total_marks from public.generated_papers where id = v_paper) > 0, 'user paper total computed without reading questions';
  assert (select count(*) from public.generated_papers) = 1, 'user sees only own papers';
  assert (select count(*) from public.generated_paper_items) = 1, 'user sees only own items';
  assert not exists (select 1 from public.generated_papers where id = (select v from ids where k = 'paper_b')), 'B''s paper invisible';
  perform tests.expect_error(format('insert into public.generated_papers (user_id, title, syllabus_version_id) values (%L, %L, %L)',
    b, 'forged', (select v from ids where k = 'ver')), '42501', 'paper for another user');
  perform tests.expect_error(format('insert into public.generated_paper_items (paper_id, position, question_id) values (%L, 5, %L)',
    (select v from ids where k = 'paper_b'), (select v from ids where k = 'q')), '42501', 'item in B''s paper');
  delete from public.generated_papers where id = (select v from ids where k = 'paper_b');
  get diagnostics v_n = row_count;
  assert v_n = 0, 'cannot delete B''s paper';

  -- renders are server-written
  perform tests.expect_error(format('insert into public.paper_renders (paper_id, watermark_policy) values (%L, %L)',
    v_paper, '{"platform_watermark": false}'), '42501', 'user cannot write renders');

  -- AI: read own, never insert
  assert (select count(*) from public.ai_generation_requests) = 1, 'user sees only own AI requests';
  assert (select count(*) from public.ai_usage_monthly) = 1, 'usage view filtered by RLS';
  perform tests.expect_error(format('insert into public.ai_generation_requests (user_id) values (%L)', a), '42501', 'user cannot insert AI requests');
  perform tests.expect_error(format('insert into public.ai_generated_questions (request_id, user_id, content) values (%L, %L, %L)',
    (select v from ids where k = 'req_a'), a, '{}'), '42501', 'user cannot insert AI questions');

  -- subscriptions / entitlements / roles: read own at most, never write
  assert (select count(*) from public.subscriptions) = 0, 'a has no subscription and cannot see b''s';
  perform tests.expect_error(format('insert into public.subscriptions (user_id, plan_id, status) values (%L, %L, %L)',
    a, (select id from public.plans where slug = 'premium'), 'active'), '42501', 'user cannot grant itself premium');
  perform tests.expect_error(format('insert into public.entitlement_overrides (user_id, feature_key) values (%L, %L)', a, 'ai.generate'), '42501', 'user cannot add overrides');
  perform tests.expect_error(format('insert into public.user_roles (user_id, role) values (%L, %L)', a, 'admin'), '42501', 'user cannot make itself admin');
  assert (select count(*) from public.plans) = 2, 'signed-in users read the plan catalogue';

  -- templates: free user cannot save one
  perform tests.expect_error(format('insert into public.paper_templates (owner_user_id, name) values (%L, %L)', a, 'Mine'), '42501', 'free user cannot save templates');
  perform tests.expect_error(format('insert into public.user_assets (user_id, kind, storage_path) values (%L, %L, %L)', a, 'logo', 'x.png'), '42501', 'free user cannot upload logos');

  -- profiles: own row only
  assert (select count(*) from public.profiles) = 1 and exists (select 1 from public.profiles where id = a), 'own profile only';
  update public.profiles set display_name = 'Tester' where id = b;
  get diagnostics v_n = row_count;
  assert v_n = 0, 'cannot edit another profile';

  perform tests.logout();
end $$;

-- a premium user: reads own subscription, may save templates
do $$
declare
  b uuid := '00000000-0000-4000-8000-00000000000b';
begin
  perform tests.login(b);
  assert (select count(*) from public.subscriptions) = 1, 'b reads own subscription';
  update public.subscriptions set current_period_end = now() + interval '10 years';
  assert (select current_period_end from public.subscriptions) < now() + interval '1 year', 'b cannot extend own subscription';
  insert into public.paper_templates (owner_user_id, name) values (b, 'School template');
  assert (select count(*) from public.paper_templates) = 2, 'b sees system + own template';
  perform tests.expect_error(format('insert into public.paper_templates (owner_user_id, name) values (%L, %L)',
    '00000000-0000-4000-8000-00000000000a', 'Forged'), '42501', 'b cannot create templates for a');
  perform tests.logout();
end $$;

-- staff
do $$
declare
  editor uuid := '00000000-0000-4000-8000-0000000000e1';
  reviewer uuid := '00000000-0000-4000-8000-0000000000e2';
  admin uuid := '00000000-0000-4000-8000-0000000000ad';
  v_q uuid := (select v from ids where k = 'q');
  v_n int;
begin
  -- content editor: reads and writes content, sees inactive rows, cannot hard-delete questions
  perform tests.login(editor);
  assert (select count(*) from public.questions where status = 'approved') >= 120, 'editor reads questions';
  assert (select count(*) from public.mark_schemes) > 0, 'editor reads mark schemes';
  assert exists (select 1 from public.exam_boards where slug = 'hidden-board'), 'staff see inactive boards';
  update public.question_parts set sort_order = sort_order where question_id = v_q;
  get diagnostics v_n = row_count;
  assert v_n > 0, 'editor updates parts';
  assert (select count(*) from public.generated_papers) = 0, 'staff cannot read other people''s papers (migration 028)';
  assert (select count(*) from public.audit_log) = 0, 'audit log is admin-only';
  assert (select count(*) from public.ai_provider_configs) = 0, 'AI provider config is admin-only';
  perform tests.expect_error(format('insert into public.subscriptions (user_id, plan_id, status) values (%L, %L, %L)',
    editor, (select id from public.plans where slug = 'premium'), 'active'), '42501', 'editor cannot grant subscriptions');
  perform tests.logout();

  -- reviewer: reads and approves, cannot create content
  perform tests.login(reviewer);
  assert (select count(*) from public.questions) >= 120, 'reviewer reads questions';
  update public.questions set status = 'retired' where id = v_q;
  get diagnostics v_n = row_count;
  assert v_n = 1, 'reviewer can change question status';
  perform tests.expect_error(format('insert into public.tags (slug, name) values (%L, %L)', 'rev-tag', 'Reviewer tag'), '42501', 'reviewer cannot insert content');
  perform tests.expect_error(format('insert into public.generated_papers (user_id, title, syllabus_version_id) values (%L, %L, %L)',
    '00000000-0000-4000-8000-00000000000a', 'staff forged', (select v from ids where k = 'ver')), '42501', 'staff cannot write user papers');
  perform tests.logout();

  -- admin: audit log, roles, subscriptions
  perform tests.login(admin);
  assert (select count(*) from public.audit_log) > 0, 'admin reads audit log';
  insert into public.user_roles (user_id, role) values ('00000000-0000-4000-8000-00000000000b', 'reviewer');
  insert into public.subscriptions (user_id, plan_id, status) values ('00000000-0000-4000-8000-00000000000a', (select id from public.plans where slug = 'premium'), 'active');
  perform tests.expect_error('update public.audit_log set action = ''delete''', '42501', 'admin cannot edit audit log');
  perform tests.logout();
end $$;

-- service role (used by the server) bypasses RLS, e.g. to create AI requests
do $$
begin
  set local role service_role;
  insert into public.ai_generation_requests (user_id) values ('00000000-0000-4000-8000-00000000000a');
  assert (select count(*) from public.questions) >= 120, 'service role reads questions';
  reset role;
end $$;

rollback;
