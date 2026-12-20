-- Free premium given by admins: to existing users, or by email to people who haven't signed up yet
-- (students, trials). Timed (days) or lifetime (no end date). Invites are claimed only once the
-- email address is confirmed, so nobody can claim an invite with an address they don't own.

alter table public.subscriptions
  add column if not exists grant_label text check (grant_label is null or length(grant_label) <= 80);

create table if not exists public.premium_invites (
  id          uuid primary key default gen_random_uuid(),
  email       text not null check (email = lower(email) and email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  days        int check (days is null or days between 1 and 3660),   -- null = lifetime
  label       text check (label is null or length(label) <= 80),
  note        text check (note is null or length(note) <= 500),
  created_by  uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  claimed_by  uuid references auth.users (id) on delete set null,
  claimed_at  timestamptz,
  revoked_at  timestamptz
);
create unique index if not exists premium_invites_open_email
  on public.premium_invites (email) where claimed_at is null and revoked_at is null;
create index if not exists premium_invites_created_by_idx on public.premium_invites (created_by);
create index if not exists premium_invites_claimed_by_idx on public.premium_invites (claimed_by);
alter table public.premium_invites enable row level security;
drop policy if exists "admins read invites" on public.premium_invites;
create policy "admins read invites" on public.premium_invites for select to authenticated
  using (public.is_staff(array['admin']::public.staff_role[]));
revoke all on public.premium_invites from anon, authenticated;
grant select on public.premium_invites to authenticated;
drop trigger if exists audit_row_change on public.premium_invites;
create trigger audit_row_change after insert or update or delete on public.premium_invites
  for each row execute function public.audit_row_change();

-- Internal: add premium to a user. p_days null = lifetime.
create or replace function public.grant_premium_internal(p_user uuid, p_days int, p_label text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_plan  uuid;
  v_start timestamptz;
  v_id    uuid;
begin
  select id into v_plan from public.plans where slug = 'premium';
  if p_days is null then
    insert into public.subscriptions (user_id, plan_id, status, current_period_start, current_period_end,
                                      provider, provider_ref, grant_label)
    values (p_user, v_plan, 'active', now(), null, 'manual', 'admin:' || gen_random_uuid()::text, p_label)
    returning id into v_id;
    return v_id;
  end if;
  select max(s.current_period_end) into v_start from public.subscriptions s
   where s.user_id = p_user and s.status in ('active', 'trialing') and s.current_period_end > now();
  v_start := greatest(coalesce(v_start, now()), now());
  insert into public.subscriptions (user_id, plan_id, status, current_period_start, current_period_end,
                                    provider, provider_ref, grant_label)
  values (p_user, v_plan, 'active', v_start, v_start + make_interval(days => p_days), 'manual',
          'admin:' || gen_random_uuid()::text, p_label)
  returning id into v_id;
  return v_id;
end
$$;
revoke execute on function public.grant_premium_internal(uuid, int, text) from public, anon, authenticated;

-- Admin: grant to one existing user. p_days null = lifetime.
drop function if exists public.admin_grant_premium(uuid, int, text);
create or replace function public.admin_grant_premium(p_user uuid, p_days int default null,
                                                      p_note text default null, p_label text default null)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_staff(array['admin']::public.staff_role[]) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if p_days is not null and (p_days < 1 or p_days > 3660) then
    raise exception 'days must be between 1 and 3660' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users where id = p_user) then
    raise exception 'user not found' using errcode = 'P0002';
  end if;
  return public.grant_premium_internal(p_user, p_days, nullif(trim(p_label), ''));
end
$$;

-- Admin: give premium to a list of emails. Confirmed accounts get it now; anyone else gets an
-- invite that is claimed when they sign up and confirm that email.
create or replace function public.admin_invite_premium(p_emails text[], p_days int default null,
                                                       p_label text default null, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  e        text;
  v_uid    uuid;
  v_label  text := nullif(trim(p_label), '');
  granted  text[] := '{}';
  invited  text[] := '{}';
  invalid  text[] := '{}';
begin
  if not public.is_staff(array['admin']::public.staff_role[]) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if p_days is not null and (p_days < 1 or p_days > 3660) then
    raise exception 'days must be between 1 and 3660' using errcode = '22023';
  end if;
  if coalesce(array_length(p_emails, 1), 0) = 0 or array_length(p_emails, 1) > 500 then
    raise exception 'give between 1 and 500 email addresses' using errcode = '22023';
  end if;
  foreach e in array p_emails loop
    e := lower(trim(e));
    continue when e = '' or e = any(granted) or e = any(invited);
    if e !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
      invalid := invalid || e;
      continue;
    end if;
    v_uid := null;
    select u.id into v_uid from auth.users u where lower(u.email) = e and u.email_confirmed_at is not null limit 1;
    if v_uid is not null then
      perform public.grant_premium_internal(v_uid, p_days, v_label);
      granted := granted || e;
    else
      update public.premium_invites set revoked_at = now()
       where email = e and claimed_at is null and revoked_at is null;
      insert into public.premium_invites (email, days, label, note, created_by)
      values (e, p_days, v_label, nullif(trim(p_note), ''), auth.uid());
      invited := invited || e;
    end if;
  end loop;
  return jsonb_build_object('granted', to_jsonb(granted), 'invited', to_jsonb(invited), 'invalid', to_jsonb(invalid));
end
$$;

-- Admin: end all free/manual premium for a user now.
create or replace function public.admin_revoke_premium(p_user uuid)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_n int;
begin
  if not public.is_staff(array['admin']::public.staff_role[]) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  update public.subscriptions
     set status = 'canceled', current_period_end = least(coalesce(current_period_end, now()), now())
   where user_id = p_user and provider = 'manual' and status in ('active', 'trialing')
     and (current_period_end is null or current_period_end > now());
  get diagnostics v_n = row_count;
  return v_n;
end
$$;

-- Admin: cancel an invite that hasn't been claimed yet.
create or replace function public.admin_revoke_invite(p_invite uuid)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_staff(array['admin']::public.staff_role[]) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  update public.premium_invites set revoked_at = now()
   where id = p_invite and claimed_at is null and revoked_at is null;
  return found;
end
$$;

-- Admin: who has free/manual premium right now (with labels), newest first.
create or replace function public.admin_list_grants(p_label text default null)
returns table (user_id uuid, email text, display_name text, label text, since timestamptz,
               until timestamptz, lifetime boolean)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_staff(array['admin']::public.staff_role[]) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return query
  select s.user_id, u.email::text, p.display_name, s.grant_label, s.current_period_start,
         s.current_period_end, s.current_period_end is null
  from public.subscriptions s
  join auth.users u on u.id = s.user_id
  left join public.profiles p on p.id = s.user_id
  where s.provider = 'manual' and s.status in ('active', 'trialing')
    and (s.current_period_end is null or s.current_period_end > now())
    and (p_label is null or s.grant_label = p_label)
  order by s.created_at desc
  limit 500;
end
$$;

-- Claim open invites when an email address becomes confirmed (sign-up confirmation, Google sign-in,
-- or a confirmed email change). Named zz_ so it runs after the profile is created.
create or replace function public.claim_premium_invites()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r record;
begin
  if new.email is null or new.email_confirmed_at is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.email_confirmed_at is not null and old.email is not distinct from new.email then
    return new;
  end if;
  for r in select i.id, i.days, i.label from public.premium_invites i
            where i.email = lower(new.email) and i.claimed_at is null and i.revoked_at is null
            for update loop
    perform public.grant_premium_internal(new.id, r.days, r.label);
    update public.premium_invites set claimed_by = new.id, claimed_at = now() where id = r.id;
  end loop;
  return new;
end
$$;
revoke execute on function public.claim_premium_invites() from public, anon, authenticated;
drop trigger if exists zz_claim_premium_invites on auth.users;
create trigger zz_claim_premium_invites
  after insert or update of email_confirmed_at, email on auth.users
  for each row execute function public.claim_premium_invites();

-- admin_list_users: show lifetime premium and the grant label.
drop function if exists public.admin_list_users(text, int, int);
create or replace function public.admin_list_users(p_search text default null, p_limit int default 50, p_offset int default 0)
returns table (
  id uuid, email text, display_name text, created_at timestamptz, last_sign_in_at timestamptz,
  email_confirmed boolean, providers jsonb, roles text[], premium_until timestamptz, papers int,
  premium_lifetime boolean, premium_label text
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_staff(array['admin']::public.staff_role[]) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return query
  select u.id, u.email::text, p.display_name, u.created_at, u.last_sign_in_at,
         u.email_confirmed_at is not null, u.raw_app_meta_data -> 'providers',
         coalesce((select array_agg(r.role::text order by r.role) from public.user_roles r where r.user_id = u.id), '{}'),
         (select max(s.current_period_end) from public.subscriptions s
           where s.user_id = u.id and s.status in ('active', 'trialing')),
         (select count(*)::int from public.generated_papers g where g.user_id = u.id),
         exists (select 1 from public.subscriptions s where s.user_id = u.id and s.status in ('active', 'trialing')
                  and s.current_period_end is null),
         (select s.grant_label from public.subscriptions s
           where s.user_id = u.id and s.status in ('active', 'trialing') and s.grant_label is not null
             and (s.current_period_end is null or s.current_period_end > now())
           order by s.created_at desc limit 1)
  from auth.users u
  left join public.profiles p on p.id = u.id
  where p_search is null or u.email ilike '%' || p_search || '%' or p.display_name ilike '%' || p_search || '%'
  order by u.created_at desc
  limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end
$$;
