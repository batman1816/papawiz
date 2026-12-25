-- Past papers library: original PDFs the owner adds, kept in Google Drive or (a few) in our own storage,
-- plus public lists so anyone can browse past papers without signing in.

create table public.library_folders (
  id             uuid primary key default gen_random_uuid(),
  drive_id       text not null unique check (drive_id ~ '^[A-Za-z0-9_-]{10,100}$'),
  name           text not null default 'Google Drive folder' check (length(name) between 1 and 300),
  last_synced_at timestamptz,
  last_found     int not null default 0,
  created_by     uuid references auth.users (id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now()
);

create table public.library_files (
  id           uuid primary key default gen_random_uuid(),
  provider     public.storage_provider not null,
  drive_id     text unique check (drive_id ~ '^[A-Za-z0-9_-]{10,100}$'),
  storage_path text unique check (length(storage_path) between 1 and 400),
  folder_id    uuid references public.library_folders (id) on delete cascade,
  file_name    text not null check (length(file_name) between 1 and 300),
  kind         public.source_document_kind not null default 'question_paper',
  syllabus_id  uuid references public.syllabuses (id) on delete set null,
  year         int check (year between 1990 and 2100),
  series       text check (series in ('Jan', 'Feb/Mar', 'May/Jun', 'Oct/Nov')),
  paper_number text check (length(paper_number) between 1 and 12),
  variant      text check (length(variant) between 1 and 6),
  hidden       boolean not null default false,
  edited       boolean not null default false,
  created_by   uuid references auth.users (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now(),
  constraint library_files_one_home check (
    (provider = 'gdrive' and drive_id is not null and storage_path is null)
    or (provider = 'supabase' and storage_path is not null and drive_id is null))
);
comment on column public.library_files.edited is 'details were set by a person: a folder refresh must not overwrite them';
create index library_files_place_idx on public.library_files (syllabus_id, year desc);
create index library_files_folder_idx on public.library_files (folder_id);
create index library_files_created_by_idx on public.library_files (created_by);
create index library_folders_created_by_idx on public.library_folders (created_by);

alter table public.library_folders enable row level security;
alter table public.library_files enable row level security;
revoke all on public.library_folders, public.library_files from anon, authenticated;
grant select, insert, update, delete on public.library_folders, public.library_files to authenticated;

create policy staff_read on public.library_folders for select to authenticated using ((select public.is_staff()));
create policy editor_insert on public.library_folders for insert to authenticated with check ((select public.is_staff(array['content_editor']::public.staff_role[])));
create policy editor_update on public.library_folders for update to authenticated using ((select public.is_staff(array['content_editor']::public.staff_role[]))) with check ((select public.is_staff(array['content_editor']::public.staff_role[])));
create policy editor_delete on public.library_folders for delete to authenticated using ((select public.is_staff(array['content_editor']::public.staff_role[])));
create policy staff_read on public.library_files for select to authenticated using ((select public.is_staff()));
create policy editor_insert on public.library_files for insert to authenticated with check ((select public.is_staff(array['content_editor']::public.staff_role[])));
create policy editor_update on public.library_files for update to authenticated using ((select public.is_staff(array['content_editor']::public.staff_role[]))) with check ((select public.is_staff(array['content_editor']::public.staff_role[])));
create policy editor_delete on public.library_files for delete to authenticated using ((select public.is_staff(array['content_editor']::public.staff_role[])));

-- One switch for every original PDF.
insert into public.app_settings (key, value, is_public) values ('library.show_originals', '{"on": true}', true)
on conflict (key) do nothing;

create or replace function public.library_is_open()
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$ select coalesce((select (value ->> 'on')::boolean from public.app_settings where key = 'library.show_originals'), false) $$;

create or replace function public.set_library_open(p_on boolean)
returns void language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if not public.is_staff(array['content_editor']::public.staff_role[]) then
    raise exception 'staff only' using errcode = '42501';
  end if;
  insert into public.app_settings (key, value, is_public)
  values ('library.show_originals', jsonb_build_object('on', coalesce(p_on, false)), true)
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

-- How much there is per syllabus (public).
create or replace function public.past_papers_index()
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  with bank as (
    select v.syllabus_id, count(*)::int as papers
    from public.exam_papers ep
    join public.syllabus_versions v on v.id = ep.syllabus_version_id
    where exists (select 1 from public.questions q where q.exam_paper_id = ep.id and q.status = 'approved')
    group by v.syllabus_id
  ), files as (
    select f.syllabus_id, count(*)::int as files
    from public.library_files f
    where public.library_is_open() and not f.hidden and f.syllabus_id is not null and f.year is not null and f.series is not null
    group by f.syllabus_id
  )
  select coalesce(jsonb_agg(jsonb_build_object('syllabus_id', coalesce(b.syllabus_id, f.syllabus_id),
                                               'papers', coalesce(b.papers, 0), 'files', coalesce(f.files, 0))), '[]'::jsonb)
  from bank b full join files f on f.syllabus_id = b.syllabus_id
$$;

-- One syllabus: the papers whose questions we have, and the original PDFs (public).
create or replace function public.past_papers(p_syllabus uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'papers', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'year', x.year, 'series', x.series, 'paper_number', x.paper_number,
                                          'variant', x.variant, 'questions', x.n, 'marks', x.m))
      from (
        select ep.id, s.year, s.series::text as series, ep.paper_number, ep.variant, count(q.id)::int as n, coalesce(sum(q.total_marks), 0)::int as m
        from public.syllabus_versions v
        join public.exam_papers ep on ep.syllabus_version_id = v.id
        join public.exam_sessions s on s.id = ep.session_id
        join public.questions q on q.exam_paper_id = ep.id and q.status = 'approved'
        where v.syllabus_id = p_syllabus
        group by ep.id, s.year, s.series
      ) x), '[]'::jsonb),
    'files', coalesce((
      select jsonb_agg(jsonb_build_object('id', f.id, 'kind', f.kind, 'year', f.year, 'series', f.series,
                                          'paper_number', f.paper_number, 'variant', f.variant, 'file_name', f.file_name)
                       order by f.file_name)
      from public.library_files f
      where public.library_is_open() and f.syllabus_id = p_syllabus and not f.hidden and f.year is not null and f.series is not null), '[]'::jsonb))
$$;

-- Where one PDF lives, only if students may see it (or the reader is staff).
create or replace function public.library_file(p_id uuid)
returns jsonb language sql stable security definer set search_path = public, pg_temp
as $$
  select jsonb_build_object('id', f.id, 'provider', f.provider, 'drive_id', f.drive_id, 'storage_path', f.storage_path,
                            'file_name', f.file_name, 'kind', f.kind, 'syllabus_id', f.syllabus_id, 'year', f.year, 'series', f.series,
                            'paper_number', f.paper_number, 'variant', f.variant)
  from public.library_files f
  where f.id = p_id
    and ((public.library_is_open() and not f.hidden and f.syllabus_id is not null and f.year is not null and f.series is not null) or public.is_staff())
$$;

-- Storage: a small private bucket for PDFs uploaded from a computer.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('past-papers', 'past-papers', false, 15728640, array['application/pdf'])
on conflict (id) do nothing;

create or replace function public.library_path_visible(p_path text)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select exists (select 1 from public.library_files f
                 where f.storage_path = p_path and public.library_is_open() and not f.hidden
                   and f.syllabus_id is not null and f.year is not null and f.series is not null)
$$;

-- Keeps uploads from eating the space the question pictures need.
create or replace function public.library_bytes()
returns bigint language sql stable security definer set search_path = public, pg_temp
as $$ select coalesce(sum((o.metadata ->> 'size')::bigint), 0)::bigint from storage.objects o where o.bucket_id = 'past-papers' $$;

-- No sub-select here: the photo-upload rule reads storage.objects, and a sub-select in a read rule makes Postgres
-- refuse that as "infinite recursion".
create policy "past-papers visible read" on storage.objects for select to anon, authenticated
  using (bucket_id = 'past-papers' and (public.library_path_visible(name) or public.is_staff()));
create policy "past-papers editors insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'past-papers' and (select public.is_staff(array['content_editor']::public.staff_role[])) and (select public.library_bytes()) < 125829120);
create policy "past-papers editors delete" on storage.objects for delete to authenticated
  using (bucket_id = 'past-papers' and (select public.is_staff(array['content_editor']::public.staff_role[])));

revoke all on function public.library_is_open(), public.set_library_open(boolean), public.past_papers_index(), public.past_papers(uuid),
  public.library_file(uuid), public.library_path_visible(text), public.library_bytes() from public, anon, authenticated;
grant execute on function public.past_papers_index(), public.past_papers(uuid), public.library_file(uuid),
  public.library_path_visible(text) to anon, authenticated;
grant execute on function public.set_library_open(boolean), public.library_bytes() to authenticated;
