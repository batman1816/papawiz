-- Takes migration 20270101000054_packed_pictures.sql out again. The site then reads every picture from Supabase storage.
-- Only run this while the pictures are still (or again) there: tools/drive/unpack.py puts them back from the packs.
begin;
drop function public.picture_place(uuid);
drop table public.packed_pictures;
drop table public.packs;
commit;
