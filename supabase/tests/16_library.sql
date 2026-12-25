-- Past paper library (migration 045): who can add, who can see, and the one switch.
begin;
\ir _helpers.sql

create temp table lib (k text primary key, v uuid);
grant select, insert on lib to public;
insert into lib select 'syl', id from public.syllabuses order by code limit 1;

select tests.login('00000000-0000-4000-8000-00000000000a');
select tests.expect_error($q$insert into public.library_files (provider, drive_id, file_name) values ('gdrive', 'studentfile01', 'x.pdf')$q$, '42501', 'students cannot add papers');
select tests.expect_error('select public.set_library_open(false)', '42501', 'students cannot use the switch');
select tests.logout();

select tests.login('00000000-0000-4000-8000-0000000000e1');
insert into public.library_files (provider, drive_id, file_name, syllabus_id, year, series, paper_number, variant)
  select 'gdrive', 'visiblefile01', 'ok.pdf', v, 2023, 'May/Jun', '4', '2' from lib where k = 'syl';
insert into public.library_files (provider, drive_id, file_name, syllabus_id, year, series, hidden)
  select 'gdrive', 'hiddenfile001', 'hidden.pdf', v, 2023, 'May/Jun', true from lib where k = 'syl';
insert into public.library_files (provider, drive_id, file_name, year) values ('gdrive', 'unsortedfile1', 'unsorted.pdf', 2023);
insert into public.library_files (provider, storage_path, file_name, syllabus_id, year, series)
  select 'supabase', 'up/one.pdf', 'one.pdf', v, 2022, 'Jan' from lib where k = 'syl';
insert into lib select 'f' || left(file_name, 3), id from public.library_files where file_name in ('ok.pdf', 'hidden.pdf', 'unsorted.pdf');
select tests.expect_error($q$insert into public.library_files (provider, file_name) values ('gdrive', 'nowhere.pdf')$q$, '23514', 'a file needs a home');
select tests.expect_error($q$insert into public.library_files (provider, drive_id, file_name) values ('gdrive', 'bad id/../x', 'x.pdf')$q$, '23514', 'only real drive ids');
select tests.logout();

select tests.login_anon();
do $$
declare s uuid := (select v from lib where k = 'syl'); r jsonb := public.past_papers(s);
begin
  assert jsonb_array_length(r -> 'files') = 2, 'visitors see the two complete, visible files';
  assert (select (x ->> 'files')::int from jsonb_array_elements(public.past_papers_index()) x where x ->> 'syllabus_id' = s::text) = 2, 'index counts them';
  assert public.library_file((select v from lib where k = 'fok.')) ->> 'drive_id' = 'visiblefile01', 'opens a visible file';
  assert public.library_file((select v from lib where k = 'fhid')) is null, 'hidden stays hidden';
  assert public.library_file((select v from lib where k = 'funs')) is null, 'unsorted stays hidden';
  assert public.library_path_visible('up/one.pdf') and not public.library_path_visible('up/two.pdf'), 'storage follows the list';
end $$;
select tests.expect_error('select * from public.library_files', '42501', 'no direct reading for visitors');
select tests.expect_error('select public.library_bytes()', '42501', 'space is staff business');
select tests.logout();

select tests.login('00000000-0000-4000-8000-0000000000e1');
select public.set_library_open(false);
select tests.logout();
select tests.login_anon();
do $$
declare s uuid := (select v from lib where k = 'syl');
begin
  assert jsonb_array_length(public.past_papers(s) -> 'files') = 0, 'one switch hides every original';
  assert public.library_file((select v from lib where k = 'fok.')) is null, 'and closes the links';
  assert not public.library_path_visible('up/one.pdf'), 'and the storage';
end $$;
select tests.logout();
select tests.login('00000000-0000-4000-8000-00000000000a');
do $$ begin assert (select count(*) from public.library_files) = 0, 'a signed-in student cannot read the table'; end $$;
select tests.logout();

rollback;
