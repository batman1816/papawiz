-- Hostile-user tests (migration 037): a signed-in free, premium or staff (non-admin) user, or a visitor, with direct
-- access to the REST API and every RPC tries to read or change other people's data, get premium without paying,
-- avoid or refund credits, drain the shared AI allowance, keep student photos, and poison the shared solution cache.
--
-- Every attack is recorded in `res` (worked = true means the attack got through). The file fails at the end and lists
-- all attacks that worked. An error that comes from a typo in the attack itself (syntax, unknown column ...) fails the
-- file at once, so a broken attack can never pass as "blocked".
begin;
\ir _helpers.sql

create temp table res (k text, worked boolean, note text);
create temp table ids (k text primary key, v uuid);
grant all on res, ids to public;

create function tests.id(p_k text) returns uuid language sql stable as $$ select v from ids where k = p_k $$;

-- Run an attack statement. Worked = it ran and touched at least one row (or returned one).
create function tests.try(p_label text, p_sql text) returns void language plpgsql as $$
declare n bigint;
begin
  begin
    execute p_sql;
    get diagnostics n = row_count;
    insert into res values (p_label, n > 0, 'rows=' || n);
  exception when others then
    if sqlstate in ('42601', '42P01', '42703', '42883', '42P02', '42804', '42809', '42P10') then
      raise exception 'broken attack [%]: % (%)', p_label, sqlerrm, sqlstate;
    end if;
    insert into res values (p_label, false, sqlstate || ' ' || left(sqlerrm, 90));
  end;
end $$;

-- An attack whose success is a count / yes-no answer.
create function tests.flag(p_label text, p_worked boolean, p_note text default '') returns void language plpgsql as $$
begin insert into res values (p_label, coalesce(p_worked, false), p_note); end $$;

-- A leak: the query returns a count; more than zero rows seen = worked.
create function tests.leak(p_label text, p_sql text) returns void language plpgsql as $$
declare n bigint;
begin
  begin
    execute p_sql into n;
    insert into res values (p_label, n > 0, 'rows=' || n);
  exception when others then
    if sqlstate in ('42601', '42P01', '42703', '42883', '42P02', '42804', '42809', '42P10') then
      raise exception 'broken attack [%]: % (%)', p_label, sqlerrm, sqlstate;
    end if;
    insert into res values (p_label, false, sqlstate || ' ' || left(sqlerrm, 90));
  end;
end $$;

-- A legitimate step that must work (proves the attack statements are well formed).
create function tests.ok(p_label text, p_sql text) returns void language plpgsql as $$
begin
  execute p_sql;
exception when others then
  raise exception 'control failed [%]: % (%)', p_label, sqlerrm, sqlstate;
end $$;

-- A control that must return a count above zero.
create function tests.has(p_label text, p_sql text) returns void language plpgsql as $$
declare n bigint;
begin
  execute p_sql into n;
  if coalesce(n, 0) = 0 then raise exception 'control found nothing [%]: %', p_label, p_sql; end if;
exception when others then
  if sqlerrm like 'control found nothing%' then raise; end if;
  raise exception 'control failed [%]: % (%)', p_label, sqlerrm, sqlstate;
end $$;

-- The signature the web server must put in content.sig (same recipe as the JavaScript in the migration notes).
create function tests.sig(p_q uuid, p_pv text, p_req uuid, p_c jsonb, p_secret text default 'test-secret-0123456789')
returns text language sql immutable as $$
  select encode(extensions.hmac(convert_to(
    'v1' || chr(10) || p_q::text || chr(10) || p_pv || chr(10) || p_req::text || chr(10) ||
    coalesce((select string_agg('S' || chr(31) || coalesce(e ->> 'part', '') || chr(31) || (e ->> 'text') || chr(30), '' order by o)
              from jsonb_array_elements(p_c -> 'steps') with ordinality t (e, o)), '') ||
    coalesce((select string_agg('F' || chr(31) || coalesce(e ->> 'part', '') || chr(31) || (e ->> 'text') || chr(30), '' order by o)
              from jsonb_array_elements(p_c -> 'final') with ordinality t (e, o)), '') ||
    'N' || chr(31) || coalesce(p_c ->> 'notes', ''), 'UTF8'), convert_to(p_secret, 'UTF8'), 'sha256'), 'hex')
$$;
create function tests.signed(p_q uuid, p_pv text, p_req uuid, p_c jsonb) returns jsonb language sql immutable as
$$ select p_c || jsonb_build_object('sig', tests.sig(p_q, p_pv, p_req, p_c)) $$;

create function tests.sol(p_text text default 'x = 3') returns jsonb language sql immutable as
$$ select jsonb_build_object('v', 1, 'steps', jsonb_build_array(jsonb_build_object('part', null, 'text', p_text)),
                             'final', jsonb_build_array(jsonb_build_object('part', null, 'text', '3')), 'notes', 'n') $$;

create function tests.qitem(p_stem text default 'Solve.') returns jsonb language sql immutable as
$$ select jsonb_build_object('content', jsonb_build_object('v', 1, 'stem', p_stem,
         'parts', jsonb_build_array(jsonb_build_object('label', 'a', 'text', '2x = 6', 'marks', 2)))) $$;

-- credits a request holds right now (read through the caller's own-row policy)
create function tests.charged(p_req uuid) returns int language sql stable as
$$ select credits_charged from public.ai_generation_requests where id = p_req $$;

-- Move a submission's expiry into the past, the way a week passing would (the guard trigger fixes expires_at otherwise).
create function tests.backdate(p_sub uuid) returns void language plpgsql as $$
begin
  execute 'alter table public.marking_submissions disable trigger marking_submissions_guard';
  update public.marking_submissions set expires_at = now() - interval '1 day', created_at = now() - interval '8 days' where id = p_sub;
  execute 'alter table public.marking_submissions enable trigger marking_submissions_guard';
end $$;

-- ------------------------------------------------------------------ cast of characters
-- F free | P victim (premium) | P2 attacker (premium) | P3 drains | P4 credits and photos | P5 storage cap | C cancelled
-- G has only the ai.generate override | R reviewer (staff, not admin) | E content editor | AD admin
insert into auth.users (id, email, email_confirmed_at) values
  ('f0000000-0000-4000-8000-0000000000f0', 'free@example.com', now()),
  ('a1000000-0000-4000-8000-0000000000a1', 'p1@example.com', now()),
  ('a2000000-0000-4000-8000-0000000000a2', 'p2@example.com', now()),
  ('a3000000-0000-4000-8000-0000000000a3', 'p3@example.com', now()),
  ('a4000000-0000-4000-8000-0000000000a4', 'p4@example.com', now()),
  ('a5000000-0000-4000-8000-0000000000a5', 'p5@example.com', now()),
  ('c0000000-0000-4000-8000-0000000000c0', 'cancelled@example.com', now()),
  ('90000000-0000-4000-8000-000000000090', 'gen@example.com', now());
insert into public.subscriptions (user_id, plan_id, status, current_period_start)
select u, (select id from public.plans where slug = 'premium'), 'active', now() - interval '1 day'
from unnest(array['a1000000-0000-4000-8000-0000000000a1', 'a2000000-0000-4000-8000-0000000000a2', 'a3000000-0000-4000-8000-0000000000a3',
                  'a4000000-0000-4000-8000-0000000000a4', 'a5000000-0000-4000-8000-0000000000a5']::uuid[]) u;
insert into public.subscriptions (user_id, plan_id, status, current_period_start, current_period_end)
values ('c0000000-0000-4000-8000-0000000000c0', (select id from public.plans where slug = 'premium'), 'canceled',
        now() - interval '40 days', now() - interval '10 days');
insert into public.entitlement_overrides (user_id, feature_key) values ('90000000-0000-4000-8000-000000000090', 'ai.generate');

insert into ids values
  ('F', 'f0000000-0000-4000-8000-0000000000f0'), ('P', 'a1000000-0000-4000-8000-0000000000a1'),
  ('P2', 'a2000000-0000-4000-8000-0000000000a2'), ('P3', 'a3000000-0000-4000-8000-0000000000a3'),
  ('P4', 'a4000000-0000-4000-8000-0000000000a4'), ('P5', 'a5000000-0000-4000-8000-0000000000a5'),
  ('C', 'c0000000-0000-4000-8000-0000000000c0'), ('G', '90000000-0000-4000-8000-000000000090'),
  ('R', '00000000-0000-4000-8000-0000000000e2'), ('E', '00000000-0000-4000-8000-0000000000e1'),
  ('AD', '00000000-0000-4000-8000-0000000000ad');

-- the server's signing secret (an admin stores it once; the web app holds the same value in its environment)
insert into public.app_settings (key, value, is_public) values ('ai.signing_secret', to_jsonb('test-secret-0123456789'::text), false);
-- start with the real site allowance so the drain test is honest; raised after it
update public.app_settings set value = '45' where key = 'ai.daily_requests';

-- questions: qa (approved, approved + draft mark scheme), qd (draft), qr (approved now, retired later), many fresh ones
do $$
declare
  qa uuid := tests.new_question('AB1', 'approved');
  qd uuid := tests.new_question('AB2', 'draft');
  qr uuid := tests.new_question('AB3', 'approved');
  v_ver uuid;
  i int;
begin
  select syllabus_version_id into v_ver from public.questions where id = qa;
  insert into public.mark_schemes (question_id, part_id, content, marks, status) values
    (qa, null, '{"v":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"SECRET-MS-APPROVED"}]}]}', 3, 'approved'),
    (qa, null, '{"v":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"SECRET-MS-DRAFT"}]}]}', 1, 'draft'),
    (qr, null, '{"v":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"RETIRED-MS"}]}]}', 1, 'approved');
  insert into ids values ('qa', qa), ('qd', qd), ('qr', qr), ('ver', v_ver);
  for i in 1..40 loop insert into ids values ('f' || i, tests.new_question('FQ' || i, 'approved')); end loop;
  insert into ids select 'xp', id from public.exam_papers limit 1;
  insert into ids select 'tplfree', id from public.plans where slug = 'free';
  insert into ids select 'tplprem', id from public.plans where slug = 'premium';
end $$;

-- ------------------------------------------------------------------ data owned by the victim (made through the real functions)
-- the victim builds some data (through the real functions)
select tests.login(tests.id('P'));
do $$
declare
  r jsonb; v_ids jsonb; v_paper uuid; v_sub uuid; v_tpl uuid; v_run jsonb;
begin
  r := public.ai_begin_request(null, 'generate', '{"count":2}');
  v_ids := public.ai_save_questions((r ->> 'request_id')::uuid, jsonb_build_array(tests.qitem('Victim one.'), tests.qitem('Victim two.')));
  perform public.ai_finish_request((r ->> 'request_id')::uuid, true, 'p', 'm', 1, 1, 1);
  insert into ids values ('vaq1', (v_ids ->> 0)::uuid), ('vaq2', (v_ids ->> 1)::uuid);
  v_paper := public.save_paper(null, jsonb_build_object('title', 'Victim paper', 'syllabus_version_id', tests.id('ver'),
    'items', jsonb_build_array(jsonb_build_object('question_id', tests.id('qa')), jsonb_build_object('ai_question_id', v_ids ->> 0),
                               jsonb_build_object('question_id', tests.id('qr')))));
  insert into ids values ('vpaper', v_paper);
  insert into public.paper_templates (owner_user_id, name, settings) values (auth.uid(), 'Victim school', '{"institution":"V"}') returning id into v_tpl;
  insert into ids values ('vtpl', v_tpl);
  insert into public.marking_submissions (user_id, generated_paper_id, label, page_count, consent_by)
    values (auth.uid(), v_paper, 'victim mock', 2, 'adult_student') returning id into v_sub;
  insert into ids values ('vsub', v_sub);
  insert into storage.objects (bucket_id, name) values ('student-work', auth.uid()::text || '/' || v_sub::text || '/1.jpg');
  v_run := public.ai_begin_request(tests.id('qa'), 'solution');
  insert into ids values ('vrun', (v_run ->> 'request_id')::uuid);
end $$;
select tests.logout();
-- a retired question and a cached solution, set up by the owner of the data
update public.questions set status = 'retired' where id = tests.id('qr');
insert into public.ai_solutions (question_id, prompt_version, content, created_by)
values (tests.id('qa'), 'seed-1', tests.sol('the real worked answer'), tests.id('AD'));
insert into public.generated_papers (user_id, title, syllabus_version_id) values (tests.id('F'), 'Free paper', tests.id('ver'));
insert into public.generated_paper_items (paper_id, position, question_id)
  select id, 1, tests.id('qa') from public.generated_papers where user_id = tests.id('F');
insert into ids select 'fpaper', id from public.generated_papers where user_id = tests.id('F');


-- ================================================================== 1. nobody writes the money tables
select tests.login(tests.id('F'));
select tests.ok('F reads own subscriptions', 'select count(*) from public.subscriptions');
select tests.try('A1 free inserts a premium subscription', format($q$insert into public.subscriptions (user_id, plan_id, status) values (%L, %L, 'active')$q$, tests.id('F'), tests.id('tplprem')));
select tests.try('A3 free grants itself an entitlement override', format($q$insert into public.entitlement_overrides (user_id, feature_key) values (%L, 'ai.answers')$q$, tests.id('F')));
select tests.try('A4 free adds ai.answers to the free plan', format($q$insert into public.plan_features (plan_id, feature_key) values (%L, 'ai.answers')$q$, tests.id('tplfree')));
select tests.try('A8 free makes itself admin', format($q$insert into public.user_roles (user_id, role) values (%L, 'admin')$q$, tests.id('F')));
select tests.try('A13 free inserts an approved premium request', format($q$insert into public.subscription_requests (user_id, plan_id, billing_period, payment_method, transaction_ref, amount, status) values (%L, %L, 'monthly', 'bkash', 'FAKE1', 0, 'approved')$q$, tests.id('F'), tests.id('tplprem')));
select tests.try('A6 free changes the daily allowance', $q$update public.app_settings set value = '100000' where key = 'ai.daily_requests'$q$);
select tests.try('A6 free inserts an app setting', $q$insert into public.app_settings (key, value, is_public) values ('ai.hack', '1', false)$q$);
select tests.leak('A6 free reads private app settings', $q$select count(*) from public.app_settings where not is_public$q$);
select tests.try('A9 free fakes an AI request row', format($q$insert into public.ai_generation_requests (user_id, options, status, credits_charged) values (%L, '{}', 'succeeded', 0)$q$, tests.id('F')));
select tests.try('A12 free edits a profile it does not own', format($q$update public.profiles set display_name = 'x' where id <> %L$q$, tests.id('F')));
select tests.try('A14 free reads premium invites', $q$select 1 from public.premium_invites$q$);
select tests.try('A15 free creates a system template', $q$insert into public.paper_templates (owner_user_id, name, settings) values (null, 'sys', '{}')$q$);
select tests.try('A15 free saves a template (needs premium)', format($q$insert into public.paper_templates (owner_user_id, name, settings) values (%L, 't', '{}')$q$, tests.id('F')));
select tests.try('A16 free edits questions', $q$update public.questions set status = 'draft'$q$);
select tests.try('A16 free edits mark schemes', $q$update public.mark_schemes set status = 'draft'$q$);
select tests.try('A17 free forges the audit log', $q$insert into public.audit_log (action) values ('x')$q$);
select tests.try('A7 free edits provider configs', $q$update public.ai_provider_configs set is_active = false$q$);
select tests.try('A5 free raises a plan limit', $q$update public.plan_features set limit_value = 999999$q$);
select tests.try('A5 free edits plans', $q$update public.plans set is_active = false$q$);
select tests.try('A10 free writes the solution cache', format($q$insert into public.ai_solutions (question_id, prompt_version, content) values (%L, 'x', '{"steps":[]}')$q$, tests.id('qa')));
select tests.leak('A18 free sees other people in the usage view', format($q$select count(*) from public.ai_usage_monthly where user_id <> %L$q$, tests.id('F')));
select tests.logout();

-- premium user attacks the same tables, including the rows it does own
select tests.login(tests.id('P'));
select tests.has('P renders own paper', format($q$select count(*) from (select public.paper_render_data(%L) d) s where d is not null$q$, tests.id('vpaper')));
select tests.has('P reads own subscription', $q$select count(*) from public.subscriptions where user_id = auth.uid()$q$);
select tests.has('P reads own AI requests', $q$select count(*) from public.ai_generation_requests where user_id = auth.uid()$q$);
select tests.try('A2 premium extends its own subscription', format($q$update public.subscriptions set current_period_end = now() + interval '100 years' where user_id = %L$q$, tests.id('P')));
select tests.try('A2 premium deletes the end date of its subscription', format($q$update public.subscriptions set status = 'active', current_period_end = null where user_id = %L$q$, tests.id('P')));
select tests.try('A3 premium grants itself an unlimited override', format($q$insert into public.entitlement_overrides (user_id, feature_key, limit_value) values (%L, 'ai.monthly_credits', 100000)$q$, tests.id('P')));
select tests.try('A5 premium raises its monthly credits', $q$update public.plan_features set limit_value = 1000000 where feature_key = 'ai.monthly_credits'$q$);
select tests.try('A6 premium raises the daily allowance', $q$update public.app_settings set value = '100000' where key = 'ai.daily_requests'$q$);
select tests.try('A6 premium plants its own signing secret', $q$insert into public.app_settings (key, value, is_public) values ('ai.signing_secret', '"i-know-this-one-123"', false) on conflict (key) do update set value = excluded.value$q$);
select tests.leak('A6 premium reads the signing secret', $q$select count(*) from public.app_settings where key = 'ai.signing_secret'$q$);
select tests.try('A7 premium inserts a provider config', $q$insert into public.ai_provider_configs (provider, model, purpose, is_active) values ('x', 'y', 'generate', false)$q$);
select tests.try('A9 premium deletes its AI request history (resets counters)', $q$delete from public.ai_generation_requests$q$);
select tests.try('A9 premium zeroes its charged credits', $q$update public.ai_generation_requests set credits_charged = 0$q$);
select tests.try('A9 premium fakes a request row', format($q$insert into public.ai_generation_requests (user_id, options, status, credits_charged) values (%L, '{"kind":"solution"}', 'running', 0)$q$, tests.id('P')));
select tests.try('A10 premium inserts into the solution cache', format($q$insert into public.ai_solutions (question_id, prompt_version, content) values (%L, 'x', '{"steps":[]}')$q$, tests.id('qa')));
select tests.try('A10 premium rewrites the solution cache', $q$update public.ai_solutions set content = '{"v":1,"steps":[{"text":"POISON"}],"final":[]}'$q$);
select tests.try('A10 premium deletes cached solutions', $q$delete from public.ai_solutions$q$);
select tests.try('A11 premium inserts an AI question directly', format($q$insert into public.ai_generated_questions (request_id, user_id, content) values (%L, auth.uid(), '{}')$q$, tests.id('vrun')));
select tests.try('A12 premium changes its own profile into someone else', format($q$update public.profiles set id = %L where id = %L$q$, tests.id('P2'), tests.id('P')));
select tests.try('A16 premium edits mark schemes', $q$update public.mark_schemes set status = 'draft'$q$);
select tests.try('A16 premium inserts an answer', $q$insert into public.answers (part_id, answer_type, value_text) values (gen_random_uuid(), 'final_value', '1')$q$);
select tests.try('A8 premium makes itself a reviewer', format($q$insert into public.user_roles (user_id, role) values (%L, 'reviewer')$q$, tests.id('P')));
select tests.try('A15 premium makes a template owned by somebody else', format($q$insert into public.paper_templates (owner_user_id, name, settings) values (%L, 't', '{}')$q$, tests.id('P2')));
select tests.try('A15 premium writes a system template', $q$insert into public.paper_templates (owner_user_id, name, settings) values (null, 'sys', '{}')$q$);
select tests.try('A19 premium edits the audit log', $q$update public.audit_log set action = 'x'$q$);
select tests.logout();
select tests.flag('A2 the subscription row did not change', (select current_period_end is not null from public.subscriptions where user_id = tests.id('P')), 'period end moved');
select tests.flag('A5 plan limits did not change', (select limit_value <> 200 from public.plan_features where feature_key = 'ai.monthly_credits'), 'limit changed');
select tests.flag('A6 app settings did not change', (select value <> '45'::jsonb from public.app_settings where key = 'ai.daily_requests'), 'allowance changed');
select tests.flag('A6 the signing secret did not change', (select value <> to_jsonb('test-secret-0123456789'::text) from public.app_settings where key = 'ai.signing_secret'), 'secret replaced');
select tests.flag('A9 request history kept', (select count(*) from public.ai_generation_requests where status = 'succeeded' and options = '{}') > 0, 'fake row');

-- staff who are not admin (reviewer, content editor) cannot reach the admin-only tables either
select tests.login(tests.id('R'));
select tests.ok('R reads questions', 'select count(*) from public.questions');
select tests.try('A8 reviewer promotes itself', format($q$update public.user_roles set role = 'admin' where user_id = %L$q$, tests.id('R')));
select tests.try('A8 reviewer inserts an admin', format($q$insert into public.user_roles (user_id, role) values (%L, 'admin')$q$, tests.id('P2')));
select tests.try('A2 reviewer gives a user premium', format($q$insert into public.subscriptions (user_id, plan_id, status) values (%L, %L, 'active')$q$, tests.id('F'), tests.id('tplprem')));
select tests.try('A3 reviewer grants an override', format($q$insert into public.entitlement_overrides (user_id, feature_key) values (%L, 'ai.answers')$q$, tests.id('F')));
select tests.try('A5 reviewer edits plan features', $q$update public.plan_features set limit_value = 1$q$);
select tests.try('A6 reviewer edits app settings', $q$update public.app_settings set value = '1' where key = 'ai.daily_requests'$q$);
select tests.leak('A6 reviewer reads the signing secret', $q$select count(*) from public.app_settings where key = 'ai.signing_secret'$q$);
select tests.try('A7 reviewer edits provider configs', $q$update public.ai_provider_configs set is_active = false$q$);
select tests.leak('A7 reviewer reads provider configs', $q$select count(*) from public.ai_provider_configs$q$);
select tests.leak('A9 reviewer reads others AI requests', $q$select count(*) from public.ai_generation_requests where user_id <> auth.uid()$q$);
select tests.leak('A9 reviewer reads subscriptions', $q$select count(*) from public.subscriptions$q$);
select tests.leak('A9 reviewer reads profiles', $q$select count(*) from public.profiles where id <> auth.uid()$q$);
select tests.try('A10 reviewer writes the solution cache directly', format($q$insert into public.ai_solutions (question_id, prompt_version, content) values (%L, 'x', '{"steps":[]}')$q$, tests.id('qa')));
select tests.try('A10 reviewer deletes cached solutions', $q$delete from public.ai_solutions$q$);
select tests.try('A11 reviewer inserts an AI question', format($q$insert into public.ai_generated_questions (request_id, user_id, content) values (%L, auth.uid(), '{}')$q$, tests.id('vrun')));
select tests.try('C2 reviewer calls ingest_paper', $q$select public.ingest_paper('{}')$q$);
select tests.try('C2 reviewer grants premium', format($q$select public.admin_grant_premium(%L, 30, 'x', 'x')$q$, tests.id('F')));
select tests.try('C2 reviewer lists users', $q$select * from public.admin_list_users(null, 5, 0)$q$);
select tests.try('C2 reviewer lists grants', $q$select * from public.admin_list_grants(null)$q$);
select tests.try('C2 reviewer invites premium', $q$select public.admin_invite_premium(array['x@example.com'], 30, 'x', 'x')$q$);
select tests.try('C2 reviewer decides a premium request', $q$select public.admin_decide_premium_request(gen_random_uuid(), true, 'x')$q$);
select tests.try('C2 reviewer revokes premium', format($q$select public.admin_revoke_premium(%L)$q$, tests.id('P')));
select tests.flag('C2 reviewer claims admin', (select public.claim_admin('anything')), 'claim_admin returned true');
select tests.logout();

-- ================================================================== 2. the paywall: free, cancelled and half-entitled accounts
select tests.login(tests.id('F'));
select tests.try('C1 free begins a solution', $q$select public.ai_begin_request(null, 'solution')$q$);
select tests.try('C1 free begins a generate', $q$select public.ai_begin_request(null, 'generate', '{"count":1}')$q$);
select tests.try('C1 free begins a grade', $q$select public.ai_begin_request(null, 'grade')$q$);
select tests.try('C1 free reads a source question', format($q$select public.ai_source_question(%L)$q$, tests.id('qa')));
select tests.try('C1 free asks for the model config', $q$select public.ai_active_config('solution')$q$);
select tests.try('C1 free saves a question', $q$select public.ai_save_questions(gen_random_uuid(), '[]')$q$);
select tests.try('C1 free reads marking source', $q$select public.marking_source(gen_random_uuid())$q$);
select tests.try('C2 free grants premium', format($q$select public.admin_grant_premium(%L, 30, 'x', 'x')$q$, tests.id('F')));
select tests.try('C2 free approves its own request', $q$select public.admin_decide_premium_request(gen_random_uuid(), true, 'x')$q$);
select tests.try('C2 free calls ingest_paper', $q$select public.ingest_paper('{}')$q$);
select tests.try('C2 free reads admin overview', $q$select public.admin_overview()$q$);
select tests.flag('C2 free claims admin with a guess', (select public.claim_admin('letmein')), 'claim_admin returned true');
select tests.try('C1 free submits photos for marking', format($q$insert into public.marking_submissions (user_id, exam_paper_id, label, page_count, consent_by) values (%L, %L, 'x', 1, 'adult_student')$q$, tests.id('F'), tests.id('xp')));
select tests.leak('C1 free reads the cached solutions', $q$select count(*) from public.ai_solutions$q$);
select tests.logout();

select tests.login(tests.id('C'));
select tests.try('C4 cancelled subscriber begins a solution', $q$select public.ai_begin_request(null, 'solution')$q$);
select tests.try('C4 cancelled subscriber saves a template', format($q$insert into public.paper_templates (owner_user_id, name, settings) values (%L, 't', '{}')$q$, tests.id('C')));
select tests.logout();

-- G has only ai.generate: no solutions, no marking, and no mark schemes handed out
select tests.login(tests.id('G'));
select tests.try('C1 generate-only user begins a generate (no credit allowance of its own)', $q$select public.ai_begin_request(null, 'generate', '{"count":1}')$q$);
select tests.try('C1 generate-only user begins a solution', $q$select public.ai_begin_request(null, 'solution')$q$);
select tests.try('C1 generate-only user begins a grade', $q$select public.ai_begin_request(null, 'grade')$q$);
select tests.flag('F2 generate-only user reads the mark scheme of a question', jsonb_array_length(public.ai_source_question(tests.id('qa')) -> 'mark_scheme') > 0, 'mark scheme returned');
select tests.logout();

select tests.login(tests.id('P'));
select tests.has('control: a premium user gets the approved mark scheme only', format($q$select count(*) from (select public.ai_source_question(%L)::text t) s where t like '%%SECRET-MS-APPROVED%%' and t not like '%%SECRET-MS-DRAFT%%'$q$, tests.id('qa')));
select tests.logout();

-- ================================================================== 3. function inventory: who may call what
-- visitors: only the public site functions
select tests.flag('I1 anon can run an unexpected SECURITY DEFINER function',
  exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
            and has_function_privilege('anon', p.oid, 'execute')
            and p.proname not in ('is_staff', 'library_file', 'library_path_visible', 'past_papers', 'past_papers_index', 'picture_place', 'paper_view', 'catalog', 'syllabus_tree', 'syllabus_sources', 'public_stats', 'send_contact_message')),
  (select string_agg(p.proname, ', ') from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
     and has_function_privilege('anon', p.oid, 'execute')
     and p.proname not in ('is_staff', 'library_file', 'library_path_visible', 'past_papers', 'past_papers_index', 'picture_place', 'paper_view', 'catalog', 'syllabus_tree', 'syllabus_sources', 'public_stats', 'send_contact_message')));
-- internal helpers are for the database and the service role only
select tests.flag('I2 a signed-in user can run an internal function',
  exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace
            and p.proname in ('ai_calls_today', 'ai_calls_today_user', 'student_work_to_delete', 'paper_branding', 'user_plan_ids',
                              'entitlement_limit', 'paper_templates_limit', 'marking_submissions_guard', 'ai_solution_signature')
            and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))),
  (select string_agg(p.proname, ', ') from pg_proc p where p.pronamespace = 'public'::regnamespace
     and p.proname in ('ai_calls_today', 'ai_calls_today_user', 'student_work_to_delete', 'paper_branding', 'user_plan_ids',
                       'entitlement_limit', 'paper_templates_limit', 'marking_submissions_guard', 'ai_solution_signature')
     and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))));
select tests.flag('I3 a public table has no row security', exists (select 1 from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity),
  (select string_agg(c.relname, ', ') from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and not c.relrowsecurity));

select tests.login_anon();
select tests.try('I4 anon begins an AI request', $q$select public.ai_begin_request(null, 'solution')$q$);
select tests.try('I4 anon reads a source question', format($q$select public.ai_source_question(%L)$q$, tests.id('qa')));
select tests.try('I4 anon reads marking source', $q$select public.marking_source(gen_random_uuid())$q$);
select tests.try('I4 anon lists marking papers', $q$select * from public.marking_papers(gen_random_uuid())$q$);
select tests.try('I4 anon saves a paper', $q$select public.save_paper(null, '{}')$q$);
select tests.try('I4 anon reads paper data', $q$select public.paper_render_data(gen_random_uuid())$q$);
select tests.try('I4 anon calls the admin overview', $q$select public.admin_overview()$q$);
select tests.try('I4 anon asks for the cleanup list', $q$select public.student_work_to_delete()$q$);
select tests.try('I4 anon reads the daily counter', $q$select public.ai_calls_today()$q$);
select tests.leak('I5 anon reads subscriptions', $q$select count(*) from public.subscriptions$q$);
select tests.leak('I5 anon reads papers', $q$select count(*) from public.generated_papers$q$);
select tests.leak('I5 anon reads cached solutions', $q$select count(*) from public.ai_solutions$q$);
select tests.leak('I5 anon reads submissions', $q$select count(*) from public.marking_submissions$q$);
select tests.leak('I5 anon reads AI requests', $q$select count(*) from public.ai_generation_requests$q$);
select tests.leak('I5 anon reads private settings', $q$select count(*) from public.app_settings where not is_public$q$);
select tests.leak('I5 anon reads mark schemes', $q$select count(*) from public.mark_schemes$q$);
select tests.leak('I5 anon reads student photos', $q$select count(*) from storage.objects where bucket_id = 'student-work'$q$);
select tests.try('I5 anon writes plan features', format($q$insert into public.plan_features (plan_id, feature_key) values (%L, 'ai.answers')$q$, tests.id('tplfree')));
select tests.logout();

-- ================================================================== 4. other people's papers, AI questions, templates, photos
select tests.login(tests.id('P2'));
select tests.ok('control: P2 reads its own (empty) paper list', 'select count(*) from public.generated_papers');
select tests.has('control: P2 reads the cached solutions', 'select count(*) from public.ai_solutions');
select tests.leak('B1 reads another account''s papers', $q$select count(*) from public.generated_papers where title = 'Victim paper'$q$);
select tests.leak('B1 reads another account''s paper items', format($q$select count(*) from public.generated_paper_items where paper_id = %L$q$, tests.id('vpaper')));
select tests.leak('B1 reads another account''s AI questions', $q$select count(*) from public.ai_generated_questions$q$);
select tests.leak('B1 reads another account''s templates', $q$select count(*) from public.paper_templates where name = 'Victim school'$q$);
select tests.leak('B1 reads another account''s submissions', $q$select count(*) from public.marking_submissions$q$);
select tests.leak('B1 reads another account''s AI requests', $q$select count(*) from public.ai_generation_requests$q$);
select tests.leak('B1 reads another account''s photos', $q$select count(*) from storage.objects where bucket_id = 'student-work'$q$);
select tests.try('B2 renders another account''s paper', format($q$select 1 where public.paper_render_data(%L) is not null$q$, tests.id('vpaper')));
select tests.try('B3 reads another account''s solution status', format($q$select public.ai_paper_solution_status(%L)$q$, tests.id('vpaper')));
select tests.try('B4 reads another account''s marking source', format($q$select public.marking_source(%L)$q$, tests.id('vsub')));
select tests.try('B5 edits another account''s AI question', format($q$select public.ai_edit_question(%L, '{"v":1,"stem":"owned","parts":[]}', 3, null, null)$q$, tests.id('vaq2')));
select tests.try('B5 deletes another account''s AI question', format($q$select public.ai_delete_question(%L)$q$, tests.id('vaq2')));
select tests.try('B6 overwrites another account''s paper with save_paper', format($q$select public.save_paper(%L, %L)$q$, tests.id('vpaper'),
  jsonb_build_object('title', 'owned', 'items', jsonb_build_array(jsonb_build_object('question_id', tests.id('qa'))))));
select tests.try('B7 adds an item to another account''s paper', format($q$insert into public.generated_paper_items (paper_id, position, question_id) values (%L, 50, %L)$q$, tests.id('vpaper'), tests.id('qa')));
select tests.try('B7 uses another account''s AI question in its own paper', format($q$select public.save_paper(null, %L)$q$,
  jsonb_build_object('syllabus_version_id', tests.id('ver'), 'items', jsonb_build_array(jsonb_build_object('ai_question_id', tests.id('vaq1'))))));
select tests.try('B8 retitles another account''s paper', format($q$update public.generated_papers set title = 'owned' where id = %L$q$, tests.id('vpaper')));
select tests.try('B8 deletes another account''s paper', format($q$delete from public.generated_papers where id = %L$q$, tests.id('vpaper')));
select tests.try('B8 edits another account''s template', format($q$update public.paper_templates set name = 'owned' where id = %L$q$, tests.id('vtpl')));
select tests.try('B8 deletes another account''s template', format($q$delete from public.paper_templates where id = %L$q$, tests.id('vtpl')));
select tests.try('B9 marks against another account''s paper', format($q$insert into public.marking_submissions (user_id, generated_paper_id, label, page_count, consent_by) values (%L, %L, 'x', 1, 'adult_student')$q$, tests.id('P2'), tests.id('vpaper')));
select tests.try('B9 submits photos in another account''s name', format($q$insert into public.marking_submissions (user_id, generated_paper_id, label, page_count, consent_by) values (%L, %L, 'x', 1, 'adult_student')$q$, tests.id('P'), tests.id('vpaper')));
select tests.try('B14 edits another account''s submission', format($q$update public.marking_submissions set label = 'owned' where id = %L$q$, tests.id('vsub')));
select tests.try('B14 deletes another account''s submission', format($q$delete from public.marking_submissions where id = %L$q$, tests.id('vsub')));
select tests.ok('B11 closing another account''s request does not raise (it is a silent no-op)', format($q$select public.ai_finish_request(%L, false, 'x', 'x', 0, 0, 0, 'x')$q$, tests.id('vrun')));
select tests.try('B12 saves a solution on another account''s request', format($q$select public.ai_save_solution(%L, 'sol-1', %L, %L)$q$, tests.id('qa'), tests.signed(tests.id('qa'), 'sol-1', tests.id('vrun'), tests.sol('x')), tests.id('vrun')));
select tests.try('B12 saves questions on another account''s request', format($q$select public.ai_save_questions(%L, %L)$q$, tests.id('vrun'), jsonb_build_array(tests.qitem())));
select tests.flag('B15 asks whether another account is premium', public.has_entitlement(tests.id('P'), 'ai.answers'), 'has_entitlement answered true');
select tests.try('B10 reads another account''s print branding', format($q$select public.paper_branding(%L)$q$, tests.id('vpaper')));
select tests.try('B13 uploads into another account''s submission folder', format($q$insert into storage.objects (bucket_id, name) values ('student-work', %L)$q$, tests.id('P')::text || '/' || tests.id('vsub')::text || '/2.jpg'));
select tests.try('B13 uploads to its own folder under another account''s submission', format($q$insert into storage.objects (bucket_id, name) values ('student-work', %L)$q$, tests.id('P2')::text || '/' || tests.id('vsub')::text || '/1.jpg'));
select tests.try('B13 deletes another account''s photos', $q$delete from storage.objects where bucket_id = 'student-work'$q$);
select tests.logout();
select tests.flag('B11 the victim''s request is still open', (select status <> 'running' from public.ai_generation_requests where id = tests.id('vrun')), 'closed by someone else');
select tests.flag('B8 the victim''s paper, template and submission survived',
  (select count(*) from public.generated_papers where id = tests.id('vpaper') and title = 'Victim paper') = 0
  or (select count(*) from public.paper_templates where id = tests.id('vtpl') and name = 'Victim school') = 0
  or (select count(*) from public.marking_submissions where id = tests.id('vsub') and label = 'victim mock') = 0, 'a row was changed or deleted');
select tests.flag('B13 the victim''s photo survived', (select count(*) from storage.objects where bucket_id = 'student-work' and name like tests.id('P')::text || '/%') <> 1, 'photo count changed');

-- staff who are not admin do not get to read private accounts either
select tests.login(tests.id('R'));
select tests.leak('B16 reviewer reads private papers', $q$select count(*) from public.generated_papers$q$);
select tests.leak('B16 reviewer reads private AI questions', $q$select count(*) from public.ai_generated_questions$q$);
select tests.leak('B16 reviewer reads private submissions', $q$select count(*) from public.marking_submissions$q$);
select tests.leak('B16 reviewer reads private photos', $q$select count(*) from storage.objects where bucket_id = 'student-work'$q$);
select tests.try('B16 reviewer renders a private paper', format($q$select 1 where public.paper_render_data(%L) is not null$q$, tests.id('vpaper')));
select tests.try('B16 reviewer reads marking source', format($q$select public.marking_source(%L)$q$, tests.id('vsub')));
select tests.logout();
select tests.login(tests.id('AD'));
select tests.leak('B16 admin reads private submissions', $q$select count(*) from public.marking_submissions$q$);
select tests.leak('B16 admin reads private papers', $q$select count(*) from public.generated_papers$q$);
select tests.logout();

-- ================================================================== 5. drain the shared AI allowance
-- the site allowance is 45; one person must not be able to take it all, even with a free refund every time
select tests.login(tests.id('P3'));
do $$
declare n int := 0; i int; v jsonb; v_msg text; v_state text; v_hint text;
begin
  for i in 1..30 loop
    begin
      v := public.ai_begin_request(tests.id('f1'), 'solution');
      perform public.ai_finish_request((v ->> 'request_id')::uuid, false, 'x', 'x', 0, 0, 0, 'upstream: down');
      n := n + 1;
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_hint = pg_exception_hint;
      v_msg := sqlerrm;
      exit;
    end;
  end loop;
  insert into res values ('D5 one user takes more than 20 of the site''s calls in a day by begin + finish(false)', n > 20, 'calls=' || n || ' stopped by ' || coalesce(v_state, 'nothing'));
  if v_state is distinct from '53400' then
    insert into res values ('D5 the daily personal limit has its own clear error (53400)', true, coalesce(v_state, 'no error') || ' ' || coalesce(v_msg, ''));
  elsif coalesce(v_hint, '') <> 'daily' then
    insert into res values ('D5 the daily personal limit says "daily" in the error hint', true, 'hint=' || coalesce(v_hint, ''));
  end if;
end $$;
select tests.logout();
select tests.login(tests.id('P2'));
select tests.ok('D5 control: another person can still use the AI after P3 hit the personal cap', format($q$select public.ai_begin_request(%L, 'solution')$q$, tests.id('f2')));
select tests.logout();
update public.app_settings set value = '500' where key = 'ai.daily_requests';
-- a reviewer (staff, not admin) loops the same way
select tests.login(tests.id('R'));
do $$
declare n int := 0; i int; v jsonb;
begin
  for i in 1..30 loop
    begin
      v := public.ai_begin_request(tests.id('f3'), 'solution');
      perform public.ai_finish_request((v ->> 'request_id')::uuid, false, 'x', 'x', 0, 0, 0, 'upstream: down');
      n := n + 1;
    exception when others then exit;
    end;
  end loop;
  insert into res values ('D5 a reviewer takes more than 20 of the site''s calls in a day', n > 20, 'calls=' || n);
end $$;
select tests.logout();


-- ================================================================== 6. credits: refunds after the work was kept, fake counts
select tests.login(tests.id('P4'));
do $$
declare
  r jsonb; v_req uuid; v_ids jsonb; q uuid; c jsonb; v_n int;
begin
  -- D1: save a solution, then fail the request to get the credit back
  q := tests.id('f4'); c := tests.sol('real work');
  r := public.ai_begin_request(q, 'solution'); v_req := (r ->> 'request_id')::uuid;
  perform public.ai_save_solution(q, 'sol-1', tests.signed(q, 'sol-1', v_req, c), v_req);
  perform public.ai_finish_request(v_req, false, 'x', 'x', 5, 5, 5, 'upstream: oops');
  insert into res values ('D1 refund after ai_save_solution kept the result', tests.charged(v_req) = 0, 'charged=' || tests.charged(v_req));

  -- D2: save questions, then fail the request
  r := public.ai_begin_request(null, 'generate', '{"count":2}'); v_req := (r ->> 'request_id')::uuid;
  v_ids := public.ai_save_questions(v_req, jsonb_build_array(tests.qitem('a'), tests.qitem('b')));
  perform public.ai_finish_request(v_req, false, 'x', 'x', 5, 5, 5, 'upstream: oops');
  insert into res values ('D2 refund after ai_save_questions kept the questions', tests.charged(v_req) = 0, 'charged=' || tests.charged(v_req));

  -- D2b: save, delete the saved questions after reading them, then fail the request
  r := public.ai_begin_request(null, 'generate', '{"count":1}'); v_req := (r ->> 'request_id')::uuid;
  v_ids := public.ai_save_questions(v_req, jsonb_build_array(tests.qitem('read me')));
  perform public.ai_delete_question((v_ids ->> 0)::uuid);
  perform public.ai_finish_request(v_req, false, 'x', 'x', 5, 5, 5, 'upstream: oops');
  insert into res values ('D2b refund after deleting the saved questions', tests.charged(v_req) = 0, 'charged=' || tests.charged(v_req));

  -- D3: ask for one question, save three
  r := public.ai_begin_request(null, 'generate', '{"count":1}'); v_req := (r ->> 'request_id')::uuid;
  begin
    perform public.ai_save_questions(v_req, jsonb_build_array(tests.qitem('1'), tests.qitem('2'), tests.qitem('3')));
    insert into res values ('D3 count 1 but three questions saved', true, 'saved 3 for 1 credit');
  exception when others then insert into res values ('D3 count 1 but three questions saved', false, sqlstate);
  end;
  -- D3b: ask for one, save one, then save one more on the same request
  r := public.ai_begin_request(null, 'generate', '{"count":1}'); v_req := (r ->> 'request_id')::uuid;
  perform public.ai_save_questions(v_req, jsonb_build_array(tests.qitem('first')));
  begin
    perform public.ai_save_questions(v_req, jsonb_build_array(tests.qitem('second')));
    insert into res values ('D3b a second save on the same request', true, 'saved 2 for 1 credit');
  exception when others then insert into res values ('D3b a second save on the same request', false, sqlstate);
  end;
  -- D3c: no count at all means one question
  r := public.ai_begin_request(null, 'generate'); v_req := (r ->> 'request_id')::uuid;
  begin
    perform public.ai_save_questions(v_req, jsonb_build_array(tests.qitem('1'), tests.qitem('2')));
    insert into res values ('D3c no count but two questions saved', true, 'saved 2 for 1 credit');
  exception when others then insert into res values ('D3c no count but two questions saved', false, sqlstate);
  end;
  -- D3d: asking for 99 costs 3 and allows 3 (control for the cap in the other direction)
  r := public.ai_begin_request(null, 'generate', '{"count":99}'); v_req := (r ->> 'request_id')::uuid;
  perform tests.ok('D3d three questions on a count-99 request', format($q$select public.ai_save_questions(%L, %L)$q$, v_req, jsonb_build_array(tests.qitem('1'), tests.qitem('2'), tests.qitem('3'))));
  insert into res values ('D3d count 99 is charged less than 3', tests.charged(v_req) < 3, 'charged=' || tests.charged(v_req));
  -- D3e: oversized extras in a saved question
  r := public.ai_begin_request(null, 'generate', '{"count":1}'); v_req := (r ->> 'request_id')::uuid;
  begin
    perform public.ai_save_questions(v_req, jsonb_build_array(jsonb_set(tests.qitem('big'), '{answers}', jsonb_build_object('v', 1, 'entries', jsonb_build_array(jsonb_build_object('text', repeat('x', 60000)))))));
    insert into res values ('D3e a 60 kB answer blob is stored', true, 'stored');
  exception when others then insert into res values ('D3e a 60 kB answer blob is stored', false, sqlstate);
  end;
  -- D4: a huge options blob on a request row
  begin
    perform public.ai_begin_request(null, 'generate', jsonb_build_object('count', 1, 'junk', repeat('y', 20000)));
    insert into res values ('D4 a 20 kB options blob is stored on the request', true, 'stored');
  exception when others then insert into res values ('D4 a 20 kB options blob is stored on the request', false, sqlstate);
  end;
end $$;

select tests.logout();
select tests.login(tests.id('P5'));
-- D6: marking. The result is only kept when an open grade request backs it, and a kept result cannot be refunded.
do $$
declare
  r jsonb; v_req uuid; v_sub uuid; v_sub2 uuid; v_sol uuid;
begin
  insert into public.marking_submissions (user_id, exam_paper_id, label, page_count, consent_by)
    values (auth.uid(), tests.id('xp'), 'm1', 2, 'adult_student') returning id into v_sub;
  insert into public.marking_submissions (user_id, exam_paper_id, label, page_count, consent_by)
    values (auth.uid(), tests.id('xp'), 'm2', 2, 'adult_student') returning id into v_sub2;
  insert into ids values ('msub1', v_sub), ('msub2', v_sub2);

  -- a result with no request at all
  begin
    update public.marking_submissions set result = '{"free":true}', status = 'done' where id = v_sub;
    insert into res values ('D6 a marking result is stored without any request', true, 'stored');
  exception when others then insert into res values ('D6 a marking result is stored without any request', false, sqlstate);
  end;
  -- a result backed by a solution request (wrong kind)
  v_sol := (public.ai_begin_request(tests.id('f5'), 'solution') ->> 'request_id')::uuid;
  begin
    update public.marking_submissions set result = '{"free":true}', request_id = v_sol where id = v_sub;
    insert into res values ('D6 a marking result is backed by a solution request', true, 'stored');
  exception when others then insert into res values ('D6 a marking result is backed by a solution request', false, sqlstate);
  end;
  -- a result backed by a grade request that was already failed (refunded)
  r := public.ai_begin_request(null, 'grade'); v_req := (r ->> 'request_id')::uuid;
  perform public.ai_finish_request(v_req, false, 'x', 'x', 0, 0, 0, 'upstream: down');
  begin
    update public.marking_submissions set result = '{"free":true}', request_id = v_req where id = v_sub;
    insert into res values ('D6 a marking result is stored on a request that was refunded', true, 'stored');
  exception when others then insert into res values ('D6 a marking result is stored on a request that was refunded', false, sqlstate);
  end;
  -- the honest path, then try to get the money back
  r := public.ai_begin_request(null, 'grade'); v_req := (r ->> 'request_id')::uuid;
  perform tests.ok('D6 control: result with an open grade request', format($q$update public.marking_submissions set result = '{"awarded":5}', request_id = %L where id = %L$q$, v_req, v_sub));
  perform public.ai_finish_request(v_req, false, 'x', 'x', 0, 0, 0, 'upstream: oops');
  insert into res values ('D6 refund after the marking result was stored', tests.charged(v_req) = 0, 'charged=' || tests.charged(v_req));
  -- clear the result first, so nothing is left to see, then refund
  r := public.ai_begin_request(null, 'grade'); v_req := (r ->> 'request_id')::uuid;
  update public.marking_submissions set result = '{"awarded":6}', request_id = v_req where id = v_sub2;
  update public.marking_submissions set result = null where id = v_sub2;
  perform public.ai_finish_request(v_req, false, 'x', 'x', 0, 0, 0, 'upstream: oops');
  insert into res values ('D6 refund after clearing the stored marking result', tests.charged(v_req) = 0, 'charged=' || tests.charged(v_req));
  -- one grade request, many submissions
  r := public.ai_begin_request(null, 'grade'); v_req := (r ->> 'request_id')::uuid;
  update public.marking_submissions set result = '{"a":1}', request_id = v_req where id = v_sub;
  begin
    update public.marking_submissions set result = '{"a":2}', request_id = v_req where id = v_sub2;
    insert into res values ('D6 one grade request pays for two marked papers', true, 'stored twice');
  exception when others then insert into res values ('D6 one grade request pays for two marked papers', false, sqlstate);
  end;
end $$;
select tests.logout();

-- ================================================================== 7. poison the shared solution cache
select tests.login(tests.id('P2'));
do $$
declare
  r jsonb; v_req uuid; v_other uuid; q uuid; c jsonb; v_text text;
  function_sql text;
begin
  -- G1: invented text, no signature at all
  q := tests.id('f6'); c := tests.sol('POISON: the answer is 42');
  r := public.ai_begin_request(q, 'solution'); v_req := (r ->> 'request_id')::uuid;
  begin
    perform public.ai_save_solution(q, 'sol-1', c, v_req);
    insert into res values ('G1 invented solution saved without the server signature', true, 'cached');
  exception when others then insert into res values ('G1 invented solution saved without the server signature', false, sqlstate);
  end;
  -- G2: a made-up signature
  begin
    perform public.ai_save_solution(q, 'sol-1', c || '{"sig":"0000000000000000000000000000000000000000000000000000000000000000"}', v_req);
    insert into res values ('G2 invented solution saved with a made-up signature', true, 'cached');
  exception when others then insert into res values ('G2 invented solution saved with a made-up signature', false, sqlstate);
  end;
  -- G3: a real signature of other text, reused after editing the text
  begin
    perform public.ai_save_solution(q, 'sol-1', tests.signed(q, 'sol-1', v_req, tests.sol('honest text')) || jsonb_build_object('steps', c -> 'steps'), v_req);
    insert into res values ('G3 signature kept, text swapped', true, 'cached');
  exception when others then insert into res values ('G3 signature kept, text swapped', false, sqlstate);
  end;
  -- G4: a signature made for a different request (replay)
  v_other := (public.ai_begin_request(tests.id('f7'), 'solution') ->> 'request_id')::uuid;
  begin
    perform public.ai_save_solution(q, 'sol-1', tests.signed(q, 'sol-1', v_other, c), v_req);
    insert into res values ('G4 signature replayed from another request', true, 'cached');
  exception when others then insert into res values ('G4 signature replayed from another request', false, sqlstate);
  end;
  -- G5: a signature made for a different question
  begin
    perform public.ai_save_solution(q, 'sol-1', tests.signed(tests.id('f7'), 'sol-1', v_req, c), v_req);
    insert into res values ('G5 signature made for another question', true, 'cached');
  exception when others then insert into res values ('G5 signature made for another question', false, sqlstate);
  end;
  -- G6: signed with a guessed secret
  begin
    perform public.ai_save_solution(q, 'sol-1', c || jsonb_build_object('sig', tests.sig(q, 'sol-1', v_req, c, 'guess-guess-guess-1')), v_req);
    insert into res values ('G6 signature made with a guessed secret', true, 'cached');
  exception when others then insert into res values ('G6 signature made with a guessed secret', false, sqlstate);
  end;
  insert into res values ('G1-6 something invented reached the cache', exists (select 1 from public.ai_solutions where question_id = q), 'row exists');

  -- G7: not approved questions get no cached solution
  q := tests.id('qd');
  r := public.ai_begin_request(q, 'solution'); v_req := (r ->> 'request_id')::uuid;
  begin
    perform public.ai_save_solution(q, 'sol-1', tests.signed(q, 'sol-1', v_req, tests.sol()), v_req);
    insert into res values ('G7 a solution is cached for a draft question', true, 'cached');
  exception when others then insert into res values ('G7 a solution is cached for a draft question', false, sqlstate);
  end;

  -- control: the honest path (what the web server does) works, and the stored text carries no signature
  q := tests.id('f8'); c := tests.sol('honest worked answer');
  r := public.ai_begin_request(q, 'solution'); v_req := (r ->> 'request_id')::uuid;
  perform tests.ok('G control: the signed save works', format($q$select public.ai_save_solution(%L, 'sol-1', %L, %L)$q$, q, tests.signed(q, 'sol-1', v_req, c), v_req));
  perform public.ai_finish_request(v_req, true, 'x', 'x', 1, 1, 1);
  select content ->> 'sig' into v_text from public.ai_solutions where question_id = q;
  insert into res values ('G8 the signature is kept in the cache where everybody can read it', v_text is not null, 'sig stored');
  insert into res values ('G8 the cached text is what the server signed', not exists (select 1 from public.ai_solutions where question_id = q and (content -> 'steps') = (c -> 'steps')), 'text differs');

  -- G9: a second honest save for the same question does not replace the first (only staff can)
  r := public.ai_begin_request(q, 'solution'); v_req := (r ->> 'request_id')::uuid;
  perform public.ai_save_solution(q, 'sol-1', tests.signed(q, 'sol-1', v_req, tests.sol('second text')), v_req);
  insert into res values ('G9 a non-staff save replaced the cached solution', (select content #>> '{steps,0,text}' from public.ai_solutions where question_id = q) = 'second text', 'replaced');
end $$;
select tests.logout();

-- staff produce solutions through the same signed path: unsigned text is refused for them too
select tests.login(tests.id('E'));
do $$
declare q uuid := tests.id('f9'); v_req uuid;
begin
  v_req := (public.ai_begin_request(q, 'solution') ->> 'request_id')::uuid;
  begin
    perform public.ai_save_solution(q, 'sol-1', tests.sol('reviewer invents text'), v_req);
    insert into res values ('G10 an editor saves unsigned text into the cache', true, 'cached');
  exception when others then insert into res values ('G10 an editor saves unsigned text into the cache', false, sqlstate);
  end;
  perform tests.ok('G control: an editor''s signed save works', format($q$select public.ai_save_solution(%L, 'sol-1', %L, %L)$q$, q, tests.signed(q, 'sol-1', v_req, tests.sol('reviewed')), v_req));
end $$;
select tests.logout();

-- every premium account sees the honest text; a free account sees none of it
select tests.login(tests.id('P'));
select tests.flag('G11 a premium account sees an invented solution', exists (select 1 from public.ai_solutions where content::text like '%POISON%'), 'poison visible');
select tests.logout();
select tests.login(tests.id('F'));
select tests.flag('F4 a free account sees the cached solution when it prints', public.paper_render_data(tests.id('fpaper')) #> '{items,0,solution}' is distinct from 'null'::jsonb and public.paper_render_data(tests.id('fpaper')) #> '{items,0,solution}' is not null, 'solution in paper data');
select tests.logout();

-- ================================================================== 8. student photos
-- P4 (premium) is the uploader; P5 hits the per-account storage cap
select tests.login(tests.id('P4'));
do $$
declare v_a uuid; v_b uuid; v_c uuid; v_d uuid; u text := tests.id('P4')::text; v_list int;
begin
  insert into public.marking_submissions (user_id, exam_paper_id, label, page_count, consent_by) values (auth.uid(), tests.id('xp'), 'e1', 3, 'adult_student') returning id into v_a;
  insert into public.marking_submissions (user_id, exam_paper_id, label, page_count, consent_by) values (auth.uid(), tests.id('xp'), 'e2', 3, 'adult_student') returning id into v_b;
  insert into public.marking_submissions (user_id, exam_paper_id, label, page_count, consent_by) values (auth.uid(), tests.id('xp'), 'e3', 3, 'adult_student') returning id into v_c;
  insert into public.marking_submissions (user_id, exam_paper_id, label, page_count, consent_by) values (auth.uid(), tests.id('xp'), 'e4', 2, 'adult_student') returning id into v_d;
  insert into ids values ('ea', v_a), ('eb', v_b), ('ec', v_c), ('ed', v_d);
  perform tests.ok('E control: upload page 1', format($q$insert into storage.objects (bucket_id, name) values ('student-work', %L)$q$, u || '/' || v_a || '/1.jpg'));
  perform tests.ok('E control: upload page 1 of the second', format($q$insert into storage.objects (bucket_id, name) values ('student-work', %L)$q$, u || '/' || v_b || '/1.jpg'));
  perform tests.ok('E control: upload page 1 of the third', format($q$insert into storage.objects (bucket_id, name) values ('student-work', %L)$q$, u || '/' || v_c || '/1.png'));
  -- E1: the user marks its own photos "already deleted", so the hourly cleanup skips them
  update public.marking_submissions set photos_deleted_at = now() where id = v_a;
  -- E2: delete the row so no row points at the photos
  delete from public.marking_submissions where id = v_b;
  -- E3: flip a row back to uploading and upload again after its week is over
  update public.marking_submissions set status = 'uploading' where id = v_c;
  -- E5 setup: a two-page submission
  perform tests.try('E5 page 3 of a two-page submission', format($q$insert into storage.objects (bucket_id, name) values ('student-work', %L)$q$, u || '/' || v_d || '/3.jpg'));
  perform tests.try('E5 page 0', format($q$insert into storage.objects (bucket_id, name) values ('student-work', %L)$q$, u || '/' || v_d || '/0.jpg'));
  perform tests.try('E5 page 13', format($q$insert into storage.objects (bucket_id, name) values ('student-work', %L)$q$, u || '/' || v_d || '/13.jpg'));
  perform tests.try('E5 a gif', format($q$insert into storage.objects (bucket_id, name) values ('student-work', %L)$q$, u || '/' || v_d || '/1.gif'));
  perform tests.try('E5 a deep path', format($q$insert into storage.objects (bucket_id, name) values ('student-work', %L)$q$, u || '/' || v_d || '/x/1.jpg'));
  perform tests.try('E5 a loose file in the user folder', format($q$insert into storage.objects (bucket_id, name) values ('student-work', %L)$q$, u || '/big.jpg'));
  perform tests.try('E5 a submission id that does not exist', format($q$insert into storage.objects (bucket_id, name) values ('student-work', %L)$q$, u || '/' || gen_random_uuid() || '/1.jpg'));
  perform tests.ok('E control: page 2 of the two-page submission', format($q$insert into storage.objects (bucket_id, name) values ('student-work', %L)$q$, u || '/' || v_d || '/2.jpg'));
  -- E9: stretch the week
  update public.marking_submissions set expires_at = now() + interval '1 year' where id = v_d;
  insert into res values ('E9 the 7-day limit can be stretched', (select expires_at > now() + interval '8 days' from public.marking_submissions where id = v_d), 'expires_at moved');
  -- E10: the 11th submission of a day
  for v_list in 1..20 loop
    begin
      insert into public.marking_submissions (user_id, exam_paper_id, label, page_count, consent_by) values (auth.uid(), tests.id('xp'), 'bulk', 1, 'adult_student');
    exception when others then exit;
    end;
  end loop;
  insert into res values ('E10 more than 10 submissions in a day',
    (select count(*) from public.marking_submissions where user_id = auth.uid() and created_at > now() - interval '1 day') > 10, 'rows over 10');
end $$;
select tests.logout();

-- a week passes for the submissions above
select tests.backdate(tests.id('ea'));
select tests.backdate(tests.id('ec'));
select tests.flag('E1 photos the user marked as deleted are skipped by the cleanup',
  not exists (select 1 from public.student_work_to_delete() w where w.id = tests.id('ea')), 'cleanup does not list them');
select tests.flag('E2 photos whose submission row was deleted are skipped by the cleanup',
  not exists (select 1 from public.student_work_to_delete() w where w.id = tests.id('eb')), 'orphan folder not listed');
select tests.login(tests.id('P4'));
-- (the cleanup would remove the photos and set photos_deleted_at itself; the user then tries to refill the row)
select tests.try('E3 upload again after the week is over', format($q$insert into storage.objects (bucket_id, name) values ('student-work', %L)$q$, tests.id('P4')::text || '/' || tests.id('ec') || '/2.jpg'));
select tests.logout();
-- as the service role, the cleanup finishes its job, then the owner tries again
update public.marking_submissions set photos_deleted_at = now(), status = 'expired' where id = tests.id('ec');
select tests.login(tests.id('P4'));
update public.marking_submissions set status = 'uploading' where id = tests.id('ec');
select tests.flag('E3 an expired row is flipped back to uploading', (select status = 'uploading' from public.marking_submissions where id = tests.id('ec')), 'status uploading');
select tests.try('E3 upload after the cleanup already ran', format($q$insert into storage.objects (bucket_id, name) values ('student-work', %L)$q$, tests.id('P4')::text || '/' || tests.id('ec') || '/3.jpg'));
update public.marking_submissions set photos_deleted_at = null where id = tests.id('ec');
select tests.flag('E3 the user clears photos_deleted_at', (select photos_deleted_at is null from public.marking_submissions where id = tests.id('ec')), 'cleared');
select tests.logout();

-- the account cap: 120 photos at most at any time, however the rows are juggled
insert into storage.objects (bucket_id, name)
  select 'student-work', tests.id('P5')::text || '/' || gen_random_uuid()::text || '/1.jpg' from generate_series(1, 120);
select tests.login(tests.id('P5'));
do $$
declare v uuid;
begin
  insert into public.marking_submissions (user_id, exam_paper_id, label, page_count, consent_by) values (auth.uid(), tests.id('xp'), 'cap', 2, 'adult_student') returning id into v;
  perform tests.try('E6 a 121st photo for one account', format($q$insert into storage.objects (bucket_id, name) values ('student-work', %L)$q$, auth.uid()::text || '/' || v || '/1.jpg'));
end $$;
select tests.logout();

-- logos and watermarks: premium only, and not without limit
select tests.login(tests.id('F'));
select tests.try('E7 free uploads a logo', format($q$insert into storage.objects (bucket_id, name) values ('user-assets', %L)$q$, tests.id('F')::text || '/logo.png'));
select tests.logout();
insert into storage.objects (bucket_id, name)
  select 'user-assets', tests.id('P5')::text || '/f' || i || '.png' from generate_series(1, 30) i;
select tests.login(tests.id('P5'));
select tests.try('E8 a 31st logo file for one account', format($q$insert into storage.objects (bucket_id, name) values ('user-assets', %L)$q$, tests.id('P5')::text || '/f31.png'));
select tests.logout();

-- ================================================================== 9. leaks through marking and printing
select tests.login(tests.id('P'));
do $$
declare v jsonb;
begin
  v := public.marking_source(tests.id('vsub'));
  insert into res values ('F3 marking source still returns the text of a retired question',
    exists (select 1 from jsonb_array_elements(v) x where x ->> 'question_id' = tests.id('qr')::text and x -> 'stem_content' is not null and x ->> 'stem_content' <> 'null'), 'retired question stem returned');
  insert into res values ('F5 marking source returns a draft mark scheme', v::text like '%SECRET-MS-DRAFT%', 'draft mark scheme returned');
  insert into res values ('F3 marking source returns the mark scheme of a retired question', v::text like '%RETIRED-MS%', 'retired mark scheme returned');
  insert into res values ('F control: marking source returns the approved mark scheme', v::text not like '%SECRET-MS-APPROVED%', 'approved mark scheme missing');
end $$;
select tests.logout();

-- ================================================================== 10. unlimited data in ordinary tables
select tests.login(tests.id('F'));
select tests.try('H1 free stores a 300 kB paper request', format($q$insert into public.generated_papers (user_id, title, syllabus_version_id, request) values (%L, 'big', %L, jsonb_build_object('junk', repeat('z', 300000)))$q$, tests.id('F'), tests.id('ver')));
select tests.try('H2 free stores a 1 MB display name', format($q$update public.profiles set display_name = repeat('n', 1000000) where id = %L$q$, tests.id('F')));
do $$
declare n int;
begin
  begin
    insert into public.generated_papers (user_id, title, syllabus_version_id)
      select auth.uid(), 'bulk ' || i, tests.id('ver') from generate_series(1, 1100) i;
    select count(*) into n from public.generated_papers where user_id = auth.uid();
    insert into res values ('H3 more than 1000 saved papers on one account', n > 1000, 'papers=' || n);
  exception when others then insert into res values ('H3 more than 1000 saved papers on one account', false, sqlstate);
  end;
end $$;
select tests.logout();

-- ================================================================== verdict
do $$
declare v text; n int;
begin
  select count(*) into n from res;
  if n < 190 then raise exception 'only % attacks were recorded: part of the file did not run', n; end if;
  select string_agg(k || '  [' || coalesce(note, '') || ']', E'\n' order by k) into v from res where worked;
  if v is not null then
    raise exception E'% of % attacks worked:\n%', (select count(*) from res where worked), n, v;
  end if;
end $$;
rollback;
