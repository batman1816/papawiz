-- Every account is private (migration 028): staff cannot read other people's papers, and only admins
-- see personal details.
begin;
\ir _helpers.sql

insert into auth.users (id, email, email_confirmed_at) values
  ('a1000000-0000-0000-0000-0000000000a1', 'admin@example.com', now()),
  ('b2000000-0000-0000-0000-0000000000b2', 'editor@example.com', now()),
  ('c3000000-0000-0000-0000-0000000000c3', 'friend@example.com', now()),
  ('d4000000-0000-0000-0000-0000000000d4', 'owner@example.com', now());
insert into public.user_roles (user_id, role) values
  ('a1000000-0000-0000-0000-0000000000a1', 'admin'),
  ('b2000000-0000-0000-0000-0000000000b2', 'content_editor');

insert into public.generated_papers (id, user_id, title, syllabus_version_id, target_marks) values
  ('e1000000-0000-0000-0000-0000000000e1', 'c3000000-0000-0000-0000-0000000000c3', 'friend paper', (select id from public.syllabus_versions limit 1), 40),
  ('e2000000-0000-0000-0000-0000000000e2', 'd4000000-0000-0000-0000-0000000000d4', 'owner paper', (select id from public.syllabus_versions limit 1), 40);

-- a normal user sees only their own paper
select tests.login('c3000000-0000-0000-0000-0000000000c3');
do $$ begin
  assert (select count(*) from public.generated_papers) = 1, 'friend sees one paper';
  assert (select title from public.generated_papers) = 'friend paper', 'and it is their own';
  assert public.paper_render_data('e1000000-0000-0000-0000-0000000000e1') is not null, 'own print data';
  assert public.paper_render_data('e2000000-0000-0000-0000-0000000000e2') is null, 'not someone else''s print data';
  assert (select count(*) from public.profiles) = 1, 'only their own profile';
end $$;

-- an admin does not see other people's papers either, but does see people (for support)
select tests.login('a1000000-0000-0000-0000-0000000000a1');
do $$ begin
  assert (select count(*) from public.generated_papers) = 0, 'admin sees no one''s papers';
  assert (select count(*) from public.generated_paper_items) = 0, 'admin sees no one''s paper items';
  assert public.paper_render_data('e1000000-0000-0000-0000-0000000000e1') is null, 'admin cannot print someone else''s paper';
  assert (select count(*) from public.profiles) >= 4, 'admin can see profiles for support';
end $$;

-- other team members see neither papers nor personal details
select tests.login('b2000000-0000-0000-0000-0000000000b2');
do $$ begin
  assert (select count(*) from public.generated_papers) = 0, 'editor sees no papers';
  assert public.paper_render_data('e2000000-0000-0000-0000-0000000000e2') is null, 'editor cannot print a paper';
  assert (select count(*) from public.profiles where id <> 'b2000000-0000-0000-0000-0000000000b2') = 0, 'editor sees no other profiles';
  assert (select count(*) from public.subscriptions where user_id <> 'b2000000-0000-0000-0000-0000000000b2') = 0, 'editor sees no other subscriptions';
end $$;

rollback;
