-- has_entitlement / entitlement_limit with plans, subscriptions, overrides and expiry.
begin;
\ir _helpers.sql

do $$
declare
  u uuid := '00000000-0000-4000-8000-00000000000a';
  v uuid := '00000000-0000-4000-8000-00000000000b';
  v_premium uuid := (select id from public.plans where slug = 'premium_monthly');
  v_sub uuid;
begin
  -- free user (no subscription): no premium features; nothing to count for paper generation
  assert not public.has_entitlement(u, 'ai.generate'), 'free: no ai.generate';
  assert not public.has_entitlement(u, 'pdf.no_platform_watermark'), 'free: watermark stays';
  assert public.entitlement_limit(u, 'ai.monthly_credits') = 0, 'free: 0 credits';
  assert not public.has_entitlement(null, 'ai.generate'), 'null user';

  -- active premium subscription
  insert into public.subscriptions (user_id, plan_id, status, current_period_start, current_period_end)
    values (u, v_premium, 'active', now() - interval '1 day', now() + interval '29 days') returning id into v_sub;
  assert public.has_entitlement(u, 'ai.generate'), 'premium: ai.generate';
  assert public.has_entitlement(u, 'templates.save'), 'premium: templates.save';
  assert public.entitlement_limit(u, 'ai.monthly_credits') = 200, 'premium: 200 credits';
  assert public.entitlement_limit(u, 'ai.generate') is null, 'premium: ai.generate has no numeric limit';
  assert not public.has_entitlement(u, 'feature.that_does_not_exist'), 'unknown feature';

  -- trialing also counts; past_due / canceled / expired do not
  update public.subscriptions set status = 'trialing' where id = v_sub;
  assert public.has_entitlement(u, 'ai.generate'), 'trialing counts';
  update public.subscriptions set status = 'past_due' where id = v_sub;
  assert not public.has_entitlement(u, 'ai.generate'), 'past_due does not count';
  update public.subscriptions set status = 'canceled' where id = v_sub;
  assert not public.has_entitlement(u, 'ai.generate'), 'canceled does not count';

  -- period expiry
  update public.subscriptions set status = 'active', current_period_start = now() - interval '40 days',
                                  current_period_end = now() - interval '10 days' where id = v_sub;
  assert not public.has_entitlement(u, 'ai.generate'), 'expired period';
  update public.subscriptions set current_period_end = now() + interval '10 days' where id = v_sub;
  assert public.has_entitlement(u, 'ai.generate'), 'renewed period';

  -- inactive plan grants nothing
  update public.plans set is_active = false where id = v_premium;
  assert not public.has_entitlement(u, 'ai.generate'), 'inactive plan';
  update public.plans set is_active = true where id = v_premium;

  -- override on a free user, with limit and expiry
  insert into public.entitlement_overrides (user_id, feature_key, granted, limit_value, expires_at, reason, created_at)
    values (v, 'ai.monthly_credits', true, 500, now() + interval '7 days', 'pilot', now() - interval '1 hour');
  assert public.has_entitlement(v, 'ai.monthly_credits'), 'override grants';
  assert public.entitlement_limit(v, 'ai.monthly_credits') = 500, 'override limit';
  assert not public.has_entitlement(v, 'ai.generate'), 'override is per feature';

  update public.entitlement_overrides set expires_at = now() - interval '1 minute' where user_id = v;
  assert not public.has_entitlement(v, 'ai.monthly_credits'), 'expired override no longer grants';
  assert public.entitlement_limit(v, 'ai.monthly_credits') = 0, 'expired override: limit 0';

  -- override without a limit on a premium user keeps the plan limit
  insert into public.entitlement_overrides (user_id, feature_key, granted, created_at)
    values (u, 'ai.monthly_credits', true, now() - interval '2 hours');
  assert public.entitlement_limit(u, 'ai.monthly_credits') = 200, 'plan limit kept when override has none';

  -- explicit revoke beats the plan; the newest unexpired override wins
  insert into public.entitlement_overrides (user_id, feature_key, granted, created_at)
    values (u, 'ai.generate', false, now() - interval '1 hour');
  assert not public.has_entitlement(u, 'ai.generate'), 'revoke override beats plan';
  insert into public.entitlement_overrides (user_id, feature_key, granted, expires_at, created_at)
    values (u, 'ai.generate', true, now() + interval '1 day', now());
  assert public.has_entitlement(u, 'ai.generate'), 'newer grant wins';
  update public.entitlement_overrides set expires_at = now() - interval '1 second'
    where user_id = u and feature_key = 'ai.generate' and granted;
  assert not public.has_entitlement(u, 'ai.generate'), 'grant expired: older revoke applies again';
end $$;

-- a signed-in user can check their own entitlements but not someone else's; staff can
do $$
declare
  u uuid := '00000000-0000-4000-8000-00000000000a';
  v uuid := '00000000-0000-4000-8000-00000000000b';
begin
  insert into public.entitlement_overrides (user_id, feature_key) values (v, 'templates.save');
  perform tests.login(v);
  assert public.has_entitlement(v, 'templates.save'), 'own entitlement visible';
  perform tests.logout();
  perform tests.login(u);
  assert not public.has_entitlement(v, 'templates.save'), 'other users'' entitlements hidden';
  perform tests.logout();
  perform tests.login('00000000-0000-4000-8000-0000000000ad');
  assert public.has_entitlement(v, 'templates.save'), 'admin can check any user';
  perform tests.logout();
end $$;

rollback;
