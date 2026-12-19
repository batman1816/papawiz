-- Local-only shim so the migrations run on plain PostgreSQL 16.
-- NOT a migration: on Supabase all of this already exists (auth schema, auth.users,
-- auth.uid(), the anon/authenticated/service_role roles, the extensions schema and the
-- default privileges). Applied by supabase/tests/run.sh before the migrations.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
end $$;

create schema if not exists auth;
create schema if not exists extensions;

create table if not exists auth.users (
  id    uuid primary key,
  email text
);

-- Same contract as Supabase: the JWT "sub" claim of the current request.
create or replace function auth.uid() returns uuid
language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid
$$;

grant usage on schema auth, extensions, public to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant select on auth.users to service_role;

-- Supabase grants table privileges to the API roles and relies on RLS for row access.
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;

-- Supabase puts extensions in the "extensions" schema and has it on the search_path.
do $$
begin
  execute format('alter database %I set search_path = "$user", public, extensions', current_database());
end $$;
