-- Packs of question pictures on Drive (migration 054): editors write, everybody finds one picture at a time, nobody lists them.
begin;
\ir _helpers.sql
create temp table ids (k text primary key, v uuid);
grant all on ids to public;
insert into ids values ('student', '00000000-0000-4000-8000-00000000000a'), ('editor', '00000000-0000-4000-8000-0000000000e1'), ('reviewer', '00000000-0000-4000-8000-0000000000e2');

select tests.login((select v from ids where k = 'editor'));
insert into public.packs (name, drive_ids, bytes, sha256) values ('0580-001.zip', array['1jdzgl115U25NcAAAA', '1jdzgl115U25NcBBBB'], 5000, repeat('a', 64));
insert into public.packed_pictures (id, pack, start, size) select '598ac0ad-2e1e-4e1b-a8d1-11d5cbb9fb5d', id, 63, 1200 from public.packs;
do $$
begin
  perform tests.expect_error($q$insert into public.packs (name, drive_ids, bytes, sha256) values ('x', array['../../etc'], 1, repeat('a', 64))$q$, '23514', 'not a drive id');
  perform tests.expect_error($q$insert into public.packs (name, drive_ids, bytes, sha256) values ('x', array[]::text[], 1, repeat('a', 64))$q$, '23514', 'on no drive');
  perform tests.expect_error($q$insert into public.packed_pictures (id, pack, start, size) select gen_random_uuid(), id, -1, 5 from public.packs$q$, '23514', 'before the start');
  perform tests.expect_error($q$insert into public.packed_pictures (id, pack, start, size) values (gen_random_uuid(), 999, 0, 5)$q$, '23503', 'no such pack');
end $$;
select tests.logout();

do $$
declare who text; n int;
begin
  foreach who in array array['student', 'reviewer'] loop
    perform tests.login((select v from ids where k = who));
    if who = 'student' then
      assert (select count(*) from public.packs) = 0 and (select count(*) from public.packed_pictures) = 0, 'a student lists nothing';
    end if;
    perform tests.expect_error($q$insert into public.packs (name, drive_ids, bytes, sha256) values ('x', array['1jdzgl115U25NcAAAA'], 1, repeat('a', 64))$q$, '42501', who || ' adds a pack');
    update public.packs set drive_ids = array['evil_evil_evil'];
    get diagnostics n = row_count;
    assert n = 0, who || ' changes a pack';
    delete from public.packed_pictures;
    get diagnostics n = row_count;
    assert n = 0, who || ' deletes a picture';
    assert public.picture_place('598ac0ad-2e1e-4e1b-a8d1-11d5cbb9fb5d') = '{"drive_ids": ["1jdzgl115U25NcAAAA", "1jdzgl115U25NcBBBB"], "start": 63, "size": 1200}', who || ' finds a picture';
    perform tests.logout();
  end loop;
  perform tests.login_anon();
  perform tests.expect_error('select * from public.packs', '42501', 'a visitor reads the packs');
  perform tests.expect_error('select * from public.packed_pictures', '42501', 'a visitor reads the list');
  assert (public.picture_place('598ac0ad-2e1e-4e1b-a8d1-11d5cbb9fb5d') ->> 'start')::int = 63, 'a visitor finds a picture';
  assert public.picture_place('00000000-0000-4000-8000-000000000001') is null, 'not packed: null';
  perform tests.logout();
end $$;
rollback;
