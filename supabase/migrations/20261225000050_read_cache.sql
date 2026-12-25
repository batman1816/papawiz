-- Ready-made copies of the slow public lists. The subject list, topic trees and paper lists are counted from every approved
-- question; on the free database that can pass the 3 second limit when anything else is running, and the page then fails.
-- The counting functions keep their code under a new name (*_live). The public ones answer from read_cache, which
-- refresh_read_cache() rebuilds when the question bank has changed (pg_cron, every 10 minutes, live project only):
--   select cron.schedule('refresh-read-cache', '*/10 * * * *', 'select public.refresh_read_cache()');
-- A missing copy, or one not checked for 3 hours, is ignored and the list is counted as before.

create table if not exists public.read_cache (
  key text primary key,
  value jsonb not null,
  checked_at timestamptz not null default now()
);
alter table public.read_cache enable row level security;
revoke all on public.read_cache from public, anon, authenticated;
comment on table public.read_cache is 'Copies of public lists, internal. Read only through catalog(), public_stats(), past_papers_index(), syllabus_tree(), syllabus_sources().';

alter function public.catalog() rename to catalog_live;
alter function public.public_stats() rename to public_stats_live;
alter function public.syllabus_tree(uuid) rename to syllabus_tree_live;
alter function public.syllabus_sources(uuid) rename to syllabus_sources_live;
revoke all on function public.catalog_live(), public.public_stats_live(), public.syllabus_tree_live(uuid), public.syllabus_sources_live(uuid)
  from public, anon, authenticated;

create function public.read_cached(p_key text) returns jsonb
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select c.value from public.read_cache c where c.key = p_key and c.checked_at > now() - interval '3 hours'
$function$;

-- Papers with approved questions per syllabus (the uploaded files are always counted live, so hiding them works at once).
create function public.past_papers_bank_live() returns jsonb
language sql stable security definer set search_path to 'public', 'pg_temp' as $function$
  select coalesce(jsonb_object_agg(b.syllabus_id, b.papers), '{}'::jsonb) from (
    select v.syllabus_id, count(*)::int as papers
    from public.exam_papers ep
    join public.syllabus_versions v on v.id = ep.syllabus_version_id
    where exists (select 1 from public.questions q where q.exam_paper_id = ep.id and q.status = 'approved')
    group by v.syllabus_id) b
$function$;

create function public.catalog() returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
begin
  return coalesce(public.read_cached('catalog'), public.catalog_live());
end $function$;

create function public.public_stats() returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
begin
  return coalesce(public.read_cached('public_stats'), public.public_stats_live());
end $function$;

create or replace function public.past_papers_index() returns jsonb
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
declare
  v_bank jsonb := coalesce(public.read_cached('past_papers_bank'), public.past_papers_bank_live());
begin
  return (
    with bank as (select e.key::uuid as syllabus_id, e.value::int as papers from jsonb_each_text(v_bank) e),
    files as (
      select f.syllabus_id, count(*)::int as files
      from public.library_files f
      where public.library_is_open() and not f.hidden and f.syllabus_id is not null and f.year is not null and f.series is not null
      group by f.syllabus_id)
    select coalesce(jsonb_agg(jsonb_build_object('syllabus_id', coalesce(b.syllabus_id, f.syllabus_id),
             'papers', coalesce(b.papers, 0), 'files', coalesce(f.files, 0))), '[]'::jsonb)
    from bank b full join files f on f.syllabus_id = b.syllabus_id);
end $function$;

create function public.syllabus_tree(p_version uuid)
returns table(id uuid, parent_id uuid, level public.syllabus_node_level, code text, title text, sort_order integer, depth integer, questions integer)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
declare v jsonb := public.read_cached('tree:' || p_version);
begin
  if v is null then return query select * from public.syllabus_tree_live(p_version); return; end if;
  return query select r.* from jsonb_array_elements(v) with ordinality e(row, n)
    cross join lateral jsonb_to_record(e.row) as r(id uuid, parent_id uuid, level public.syllabus_node_level, code text, title text,
      sort_order integer, depth integer, questions integer)
    order by e.n;
end $function$;

create function public.syllabus_sources(p_version uuid)
returns table(year integer, session_id uuid, series text, paper_number text, variant text, questions integer)
language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $function$
declare v jsonb := public.read_cached('sources:' || p_version);
begin
  if v is null then return query select * from public.syllabus_sources_live(p_version); return; end if;
  return query select r.* from jsonb_array_elements(v) with ordinality e(row, n)
    cross join lateral jsonb_to_record(e.row) as r(year integer, session_id uuid, series text, paper_number text, variant text, questions integer)
    order by e.n;
end $function$;

-- Rebuilds the copies when a table behind them has changed since the last time; otherwise it only notes the check.
create function public.refresh_read_cache(p_force boolean default false) returns text
language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  v_sign jsonb;
  v_ver uuid;
begin
  if not pg_try_advisory_xact_lock(hashtext('refresh_read_cache')) then return 'busy'; end if;
  select to_jsonb(coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0)::text) into v_sign
  from pg_stat_user_tables
  where schemaname = 'public' and relname in ('questions', 'question_assets', 'question_topics', 'question_syllabus_validity', 'exam_papers',
    'exam_sessions', 'exam_boards', 'qualifications', 'subjects', 'syllabuses', 'syllabus_versions', 'syllabus_nodes');
  if not p_force and exists (select 1 from public.read_cache where key = 'signature' and value = v_sign) then
    update public.read_cache set checked_at = now();
    return 'unchanged';
  end if;
  insert into public.read_cache as c (key, value) values
    ('catalog', public.catalog_live()),
    ('public_stats', public.public_stats_live()),
    ('past_papers_bank', public.past_papers_bank_live())
  on conflict (key) do update set value = excluded.value, checked_at = now();
  for v_ver in select id from public.syllabus_versions where status <> 'draft' loop
    insert into public.read_cache as c (key, value) values
      ('tree:' || v_ver, (select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.syllabus_tree_live(v_ver) t)),
      ('sources:' || v_ver, (select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb) from public.syllabus_sources_live(v_ver) s))
    on conflict (key) do update set value = excluded.value, checked_at = now();
  end loop;
  insert into public.read_cache as c (key, value) values ('signature', v_sign)
  on conflict (key) do update set value = excluded.value, checked_at = now();
  return 'refreshed';
end $function$;

revoke all on function public.read_cached(text), public.past_papers_bank_live(), public.refresh_read_cache(boolean) from public, anon, authenticated;
revoke all on function public.catalog(), public.public_stats(), public.syllabus_tree(uuid), public.syllabus_sources(uuid) from public;
grant execute on function public.catalog(), public.public_stats(), public.syllabus_tree(uuid), public.syllabus_sources(uuid) to anon, authenticated, service_role;
grant execute on function public.refresh_read_cache(boolean) to service_role;
