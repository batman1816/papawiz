-- Shared test helpers, included by each test file with \ir inside its transaction
-- (every test file ends with ROLLBACK, so nothing here persists).

create schema tests;
grant usage on schema tests to public;

-- Runs p_sql and requires it to fail (optionally with a given SQLSTATE).
create function tests.expect_error(p_sql text, p_sqlstate text default null, p_label text default null)
returns void
language plpgsql
as $$
begin
  begin
    execute p_sql;
  exception when others then
    if p_sqlstate is not null and sqlstate <> p_sqlstate then
      raise exception '[%] expected SQLSTATE % but got % (%) for: %',
        coalesce(p_label, '?'), p_sqlstate, sqlstate, sqlerrm, p_sql;
    end if;
    return;
  end;
  raise exception '[%] expected an error but statement succeeded: %', coalesce(p_label, '?'), p_sql;
end
$$;

-- Act as a signed-in user (request.jwt.claim.sub + role authenticated) for the rest of the transaction.
create function tests.login(p_user uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  execute 'set local role authenticated';
end
$$;

create function tests.login_anon()
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  execute 'set local role anon';
end
$$;

-- Back to the superuser used by the runner (bypasses RLS, like the server's service role).
create function tests.logout()
returns void
language plpgsql
as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claim.sub', '', true);
end
$$;

grant execute on all functions in schema tests to public;

-- Test users: a, b (ordinary), editor, reviewer, admin.
insert into auth.users (id) values
  ('00000000-0000-4000-8000-00000000000a'),
  ('00000000-0000-4000-8000-00000000000b'),
  ('00000000-0000-4000-8000-0000000000e1'),
  ('00000000-0000-4000-8000-0000000000e2'),
  ('00000000-0000-4000-8000-0000000000ad');
insert into public.user_roles (user_id, role) values
  ('00000000-0000-4000-8000-0000000000e1', 'content_editor'),
  ('00000000-0000-4000-8000-0000000000e2', 'reviewer'),
  ('00000000-0000-4000-8000-0000000000ad', 'admin');

-- A fresh draft question (with two parts) under the CIE maths 2023–2025 version, for tests that mutate questions.
create function tests.new_question(p_number text default 'T1', p_status public.question_status default 'draft')
returns uuid
language plpgsql
as $$
declare
  v_doc uuid;
  v_ver uuid;
  v_q   uuid;
begin
  select v.id into v_ver
  from public.syllabus_versions v join public.syllabuses s on s.id = v.syllabus_id
  where s.code = '0580' and s.board_id = (select id from public.exam_boards where slug = 'cambridge-international') and v.status = 'active';
  select d.id into v_doc from public.source_documents d where d.kind = 'syllabus' limit 1;
  insert into public.questions (source_document_id, syllabus_version_id, question_number, status, licence_status,
                                verified_at, stem)
  values (v_doc, v_ver, p_number, p_status, 'permitted',
          case when p_status = 'approved' then now() end,
          '{"v":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"Zebra stem text"}]}]}')
  returning id into v_q;
  insert into public.question_parts (question_id, label, display_label, content, marks, sort_order)
  values (v_q, 'a', p_number || '(a)', '{"v":1,"blocks":[{"type":"paragraph","inlines":[{"type":"text","text":"Part a"}]}]}', 2, 1),
         (v_q, 'b', p_number || '(b)', '{"v":1,"blocks":[{"type":"paragraph","inlines":[{"type":"math","tex":"x^2"}]}]}', 3, 2);
  return v_q;
end
$$;

grant execute on all functions in schema tests to public;
