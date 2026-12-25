-- Ready-made lists (migration 050): same answers as counting, private storage, and a stale copy is ignored.
begin;
\ir _helpers.sql
do $$
declare v uuid; a jsonb; b jsonb;
begin
  assert public.refresh_read_cache(true) = 'refreshed', 'first run builds the copies';
  assert public.catalog() = public.catalog_live(), 'catalog matches';
  assert public.public_stats() = public.public_stats_live(), 'stats match';
  for v in select id from public.syllabus_versions loop
    select jsonb_agg(to_jsonb(t)) into a from public.syllabus_tree(v) t;
    select jsonb_agg(to_jsonb(t)) into b from public.syllabus_tree_live(v) t;
    assert a is not distinct from b, 'tree matches, in the same order';
    select jsonb_agg(to_jsonb(t)) into a from public.syllabus_sources(v) t;
    select jsonb_agg(to_jsonb(t)) into b from public.syllabus_sources_live(v) t;
    assert a is not distinct from b, 'sources match, in the same order';
  end loop;
  update public.read_cache set value = '{"questions": -1}' where key = 'public_stats';
  assert (public.public_stats() ->> 'questions')::int = -1, 'the copy is what gets read';
  update public.read_cache set checked_at = now() - interval '4 hours' where key = 'public_stats';
  assert (public.public_stats() ->> 'questions')::int >= 0, 'an old copy is ignored';
end $$;
select tests.login_anon();
do $$ begin
  assert jsonb_typeof(public.catalog()) = 'array', 'visitors can read the list';
  perform tests.expect_error('select * from public.read_cache', '42501', 'visitors cannot read the table');
  perform tests.expect_error('select public.refresh_read_cache(true)', '42501', 'visitors cannot start a rebuild');
  perform tests.expect_error('select public.catalog_live()', '42501', 'visitors cannot call the counting version');
end $$;
select tests.logout();
rollback;
