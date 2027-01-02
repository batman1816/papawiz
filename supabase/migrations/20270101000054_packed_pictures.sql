-- The question pictures move from Supabase storage (1 GB on the free plan) to packs on the owner's Google Drive.
-- Undo: supabase/undo/20270101000054_packed_pictures.sql (only while the pictures are still in Supabase storage too).
--
--  * A pack is a zip without compression with a few hundred pictures (small PDFs), so one picture is a run of bytes that
--    can be read on its own. `drive_ids` lists the same pack on one or more Drives: the site tries them in order.
--  * A picture's address stays its old path (question_assets.storage_path): no other row changes. Its uuid is the key here.
--  * Made by tools/drive/pack.py with the importer's own account (content_editor). What isn't listed here is read from
--    Supabase storage, as before.

create table public.packs (
  id         int generated always as identity primary key,
  name       text not null unique check (length(name) between 1 and 200),
  drive_ids  text[] not null check (cardinality(drive_ids) between 1 and 4 and array_to_string(drive_ids, ' ') ~ '^[A-Za-z0-9_-]{10,100}( [A-Za-z0-9_-]{10,100})*$'),
  bytes      int not null check (bytes > 0),
  sha256     text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
comment on table public.packs is 'Files on Google Drive that hold question pictures, one after the other.';

create table public.packed_pictures (
  id    uuid primary key,
  pack  int not null references public.packs (id),
  start int not null check (start >= 0),
  size  int not null check (size > 0)
);
comment on table public.packed_pictures is 'id: the uuid in question_assets.storage_path. Where its bytes are inside the pack.';
create index packed_pictures_pack_idx on public.packed_pictures (pack);

alter table public.packs enable row level security;
alter table public.packed_pictures enable row level security;
revoke all on public.packs, public.packed_pictures from public, anon, authenticated;
grant select, insert, update, delete on public.packs, public.packed_pictures to authenticated;
create policy staff_read on public.packs for select to authenticated using ((select public.is_staff()));
create policy editor_insert on public.packs for insert to authenticated with check ((select public.is_staff(array['content_editor']::public.staff_role[])));
create policy editor_update on public.packs for update to authenticated using ((select public.is_staff(array['content_editor']::public.staff_role[]))) with check ((select public.is_staff(array['content_editor']::public.staff_role[])));
create policy editor_delete on public.packs for delete to authenticated using ((select public.is_staff(array['content_editor']::public.staff_role[])));
create policy staff_read on public.packed_pictures for select to authenticated using ((select public.is_staff()));
create policy editor_insert on public.packed_pictures for insert to authenticated with check ((select public.is_staff(array['content_editor']::public.staff_role[])));
create policy editor_update on public.packed_pictures for update to authenticated using ((select public.is_staff(array['content_editor']::public.staff_role[]))) with check ((select public.is_staff(array['content_editor']::public.staff_role[])));
create policy editor_delete on public.packed_pictures for delete to authenticated using ((select public.is_staff(array['content_editor']::public.staff_role[])));

-- One picture at a time, for anyone: the pictures are public, the list of all of them is not.
create function public.picture_place(p_id uuid)
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp'
as $function$
  select jsonb_build_object('drive_ids', p.drive_ids, 'start', x.start, 'size', x.size)
  from public.packed_pictures x join public.packs p on p.id = x.pack
  where x.id = p_id
$function$;
revoke all on function public.picture_place(uuid) from public, anon, authenticated;
grant execute on function public.picture_place(uuid) to anon, authenticated;
