-- Free premium from admins (migration 023): grants, lifetime, email invites claimed on confirmation.
begin;
\ir _helpers.sql

insert into auth.users (id, email, email_confirmed_at) values
  ('a0000000-0000-0000-0000-00000000000a', 'boss@example.com', now()),
  ('b0000000-0000-0000-0000-00000000000b', 'kid@example.com', now());
insert into public.user_roles (user_id, role) values ('a0000000-0000-0000-0000-00000000000a', 'admin');

-- ordinary users cannot grant or invite
select tests.login('b0000000-0000-0000-0000-00000000000b');
select tests.expect_error($$select public.admin_invite_premium(array['x@example.com'], 30)$$, '42501', 'non-admin invite');
select tests.expect_error($$select public.admin_grant_premium('b0000000-0000-0000-0000-00000000000b', null)$$, '42501', 'non-admin grant');
select tests.expect_error($$select public.grant_premium_internal('b0000000-0000-0000-0000-00000000000b', null, null)$$, '42501', 'internal not callable');
do $$ begin
  assert (select count(*) from public.premium_invites) = 0, 'non-admin sees no invites';
end $$;

select tests.login('a0000000-0000-0000-0000-00000000000a');
do $$
declare
  r jsonb;
begin
  -- lifetime grant to an existing user
  perform public.admin_grant_premium('b0000000-0000-0000-0000-00000000000b', null, null, 'my students');
  assert public.has_entitlement('b0000000-0000-0000-0000-00000000000b', 'pdf.no_platform_watermark'), 'lifetime grant gives premium';
  assert (select lifetime from public.admin_list_grants() where user_id = 'b0000000-0000-0000-0000-00000000000b'), 'listed as lifetime';
  assert (select premium_lifetime and premium_label = 'my students' from public.admin_list_users('kid@')), 'users list shows lifetime + label';

  -- invite list: existing confirmed account is granted now, unknown email is invited, junk is invalid
  r := public.admin_invite_premium(array[' Boss@Example.com', 'new@school.edu', 'new@school.edu', 'not-an-email'], 14, 'trial');
  assert r -> 'granted' = '["boss@example.com"]'::jsonb, 'granted existing: ' || r::text;
  assert r -> 'invited' = '["new@school.edu"]'::jsonb, 'invited new: ' || r::text;
  assert r -> 'invalid' = '["not-an-email"]'::jsonb, 'invalid: ' || r::text;
  assert (select count(*) from public.premium_invites where email = 'new@school.edu' and claimed_at is null) = 1, 'one open invite';

  -- revoke
  assert public.admin_revoke_premium('b0000000-0000-0000-0000-00000000000b') = 1, 'revoke ends the grant';
  assert not public.has_entitlement('b0000000-0000-0000-0000-00000000000b', 'pdf.no_platform_watermark'), 'premium gone after revoke';
end $$;

-- sign-up with the invited email: nothing until confirmed, then the invite is claimed
select tests.logout();
insert into auth.users (id, email) values ('c0000000-0000-0000-0000-00000000000c', 'New@School.edu');
do $$ begin
  assert not exists (select 1 from public.subscriptions where user_id = 'c0000000-0000-0000-0000-00000000000c'), 'unconfirmed: no premium';
end $$;
update auth.users set email_confirmed_at = now() where id = 'c0000000-0000-0000-0000-00000000000c';
do $$ begin
  assert (select count(*) from public.subscriptions where user_id = 'c0000000-0000-0000-0000-00000000000c'
          and grant_label = 'trial' and current_period_end > now() + interval '13 days') = 1, 'confirmed: 14-day trial claimed';
  assert (select claimed_by from public.premium_invites where email = 'new@school.edu') = 'c0000000-0000-0000-0000-00000000000c', 'invite marked claimed';
end $$;

-- a revoked invite is not claimed
select tests.login('a0000000-0000-0000-0000-00000000000a');
do $$ begin
  perform public.admin_invite_premium(array['late@school.edu'], null, 'class 10B');
  assert public.admin_revoke_invite((select id from public.premium_invites where email = 'late@school.edu')), 'invite revoked';
end $$;
select tests.logout();
insert into auth.users (id, email, email_confirmed_at) values ('d0000000-0000-0000-0000-00000000000d', 'late@school.edu', now());
do $$ begin
  assert not exists (select 1 from public.subscriptions where user_id = 'd0000000-0000-0000-0000-00000000000d'), 'revoked invite not claimed';
end $$;

rollback;
