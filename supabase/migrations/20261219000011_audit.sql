-- Audit log (docs/database.md §3.8). Filled by triggers on admin-managed tables
-- (attached in the functions/triggers migration). Integrity rule 10: append-only.

create table public.audit_log (
  id         bigint generated always as identity primary key,  -- monotonic order within a transaction
  actor_id   uuid,              -- auth.uid() at the time; no FK so history survives user deletion
  action     public.audit_action not null,
  table_name text not null,
  row_id     uuid,              -- the row's id; null for tables with composite keys (see before/after)
  before     jsonb,
  after      jsonb,
  created_at timestamptz not null default now()
);

create or replace function public.audit_log_is_append_only()
returns trigger
language plpgsql
as $$
begin
  raise exception 'audit_log is append-only (% not allowed)', tg_op
    using errcode = 'insufficient_privilege';
end
$$;

create trigger audit_log_no_update_delete
  before update or delete on public.audit_log
  for each row execute function public.audit_log_is_append_only();

create trigger audit_log_no_truncate
  before truncate on public.audit_log
  for each statement execute function public.audit_log_is_append_only();

-- Belt and braces: the API roles never get write access beyond what the trigger allows.
revoke update, delete, truncate on public.audit_log from anon, authenticated, service_role;
revoke insert on public.audit_log from anon, authenticated;
