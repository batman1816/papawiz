-- DRAFT, waiting for the owner's OK. Not run on the live database. Plain words: docs/viewer-database.md.
-- Undo: supabase/undo/20261226000051_paper_viewer.sql
--
-- What the paper viewer saves. Only new tables and functions; nothing that exists is altered.
--  * Everything is kept by PAPER, not by file, because refreshing a Drive folder can replace the file rows. A paper key is
--    code|year|series|paper|variant, for example 0625|2023|May/Jun|4|2 (the variant is empty when there is none).
--  * People only write through the functions below: the tables give students SELECT on their own rows and nothing else.
--    That is why those functions are SECURITY DEFINER. Each one works on auth.uid() only and never takes a user id.
--  * Limits (free plan, 500 MB, about 334 used): 200 kB per drawn page, 60 drawn pages per paper, 4 MB of drawings per
--    person, 80 MB of drawings for the whole site, 2,000 ticked or saved papers, 20 mocks a day (the newest 300 are kept),
--    20 paper reports a day. Drawings are counted as text; on disk they take about half of that.
--  * Error codes follow the rest of the site: 42501 not allowed, 22023 bad value, P0002 not found, 23505 already there,
--    53400 limit reached (the hint says which one).

-- ---------------------------------------------------------------- keys and checks
create function public.is_paper_key(p_key text)
returns boolean language sql immutable set search_path to 'public', 'pg_temp'
as $$ select coalesce(p_key ~ '^[A-Z0-9]{2,12}\|(19|20)[0-9]{2}\|(Jan|Feb/Mar|May/Jun|Oct/Nov)\|[A-Z0-9][A-Z0-9./()-]{0,11}\|[A-Z0-9./()-]{0,6}$', false) $$;

create function public.is_session_key(p_key text)
returns boolean language sql immutable set search_path to 'public', 'pg_temp'
as $$ select coalesce(p_key ~ '^[A-Z0-9]{2,12}\|(19|20)[0-9]{2}\|(Jan|Feb/Mar|May/Jun|Oct/Nov)$', false) $$;

-- Null when the paper cannot be named for sure (no paper number yet): then nothing can be saved for it.
create function public.paper_key_of(p_code text, p_year int, p_series text, p_paper text, p_variant text)
returns text language sql immutable set search_path to 'public', 'pg_temp'
as $$
  select k.key from (select concat_ws('|', upper(p_code), p_year::text, p_series,
                                      upper(regexp_replace(p_paper, '\s', '', 'g')),
                                      upper(regexp_replace(coalesce(p_variant, ''), '\s', '', 'g'))) as key) k
  where public.is_paper_key(k.key)
$$;

-- [{"grade": "A*", "min": 72}, ...] highest first: any grade names, no U, whole marks, strictly going down, 0 to the max mark.
create function public.grade_rows_ok(p_rows jsonb, p_max int)
returns boolean language plpgsql immutable set search_path to 'public', 'pg_temp'
as $function$
declare
  r      jsonb;
  v_name text;
  v_min  numeric;
  v_prev numeric;
  v_seen text[] := '{}';
begin
  if p_max is null or jsonb_typeof(p_rows) is distinct from 'array' then return false; end if;
  if jsonb_array_length(p_rows) not between 1 and 20 then return false; end if;
  for r in select t.e from jsonb_array_elements(p_rows) with ordinality t (e, o) order by t.o loop
    if jsonb_typeof(r) <> 'object' or jsonb_typeof(r -> 'grade') is distinct from 'string'
       or jsonb_typeof(r -> 'min') is distinct from 'number' then return false; end if;
    if (r - 'grade' - 'min') <> '{}'::jsonb then return false; end if;
    v_name := r ->> 'grade';
    v_min := (r ->> 'min')::numeric;
    if v_name !~ '^[A-Za-z0-9]([A-Za-z0-9 *+-]{0,10}[A-Za-z0-9*+-])?$' or upper(v_name) = 'U' or v_name = any (v_seen) then return false; end if;
    if v_min <> trunc(v_min) or v_min < 0 or v_min > p_max or v_min >= v_prev then return false; end if;
    v_prev := v_min;
    v_seen := v_seen || v_name;
  end loop;
  return true;
end
$function$;

-- ---------------------------------------------------------------- facts and grade boundaries (editors write)
create table public.paper_facts (
  paper_key        text primary key check (public.is_paper_key(paper_key)),
  duration_minutes int check (duration_minutes between 1 and 600),
  total_marks      int check (total_marks between 1 and 1000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint paper_facts_says_something check (num_nonnulls(duration_minutes, total_marks) > 0)
);
comment on table public.paper_facts is 'Time and total marks set by an editor. They win over exam_papers; what neither knows stays unknown.';

create table public.grade_boundaries (
  id          uuid primary key default gen_random_uuid(),
  scope       text not null check (scope in ('paper', 'combined')),
  applies_to  text not null,
  option_code text not null default '' check (option_code ~ '^[A-Z0-9]{0,8}$'),
  papers      text[] check (cardinality(papers) between 1 and 30 and array_position(papers, null) is null),
  max_mark    int not null check (max_mark between 1 and 2000),
  grades      jsonb not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint grade_boundaries_target check (
    (scope = 'paper' and public.is_paper_key(applies_to) and option_code = '' and papers is null)
    or (scope = 'combined' and public.is_session_key(applies_to))),
  constraint grade_boundaries_grades check (public.grade_rows_ok(grades, max_mark)),
  constraint grade_boundaries_one_each unique (applies_to, option_code)
);
comment on column public.grade_boundaries.applies_to is 'scope paper: a paper key. scope combined: code|year|series, the marks of all papers of an entry option added up.';
comment on column public.grade_boundaries.papers is 'combined only: the papers in this option, written like 42 or 1HR. Null shows the option on every paper of the session.';
comment on column public.grade_boundaries.grades is '[{"grade": "A*", "min": 72}, ...], highest first. Leave U out.';

create trigger set_updated_at before update on public.paper_facts for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.grade_boundaries for each row execute function public.set_updated_at();
create trigger audit_row_change after insert or update or delete on public.paper_facts for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.grade_boundaries for each row execute function public.audit_row_change();

-- ---------------------------------------------------------------- what a student saves
create table public.paper_progress (
  user_id       uuid not null references auth.users (id) on delete cascade,
  paper_key     text not null check (public.is_paper_key(paper_key)),
  done_at       timestamptz,
  bookmarked_at timestamptz,
  primary key (user_id, paper_key)
);

create table public.mock_attempts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  paper_key   text not null check (public.is_paper_key(paper_key)),
  started_at  timestamptz not null default now(),
  minutes     int not null check (minutes between 1 and 600),
  total_marks int not null check (total_marks between 1 and 1000),
  ended_at    timestamptz,
  end_reason  text check (end_reason in ('finished', 'time_up', 'left_fullscreen')),
  mark        int,
  constraint mock_attempts_ended check ((ended_at is null) = (end_reason is null) and ended_at >= started_at),
  constraint mock_attempts_mark check (mark is null or (ended_at is not null and mark between 0 and total_marks))
);
create unique index mock_attempts_one_running on public.mock_attempts (user_id) where ended_at is null;
create index mock_attempts_user_idx on public.mock_attempts (user_id, started_at desc);

create table public.paper_annotations (
  user_id    uuid not null references auth.users (id) on delete cascade,
  paper_key  text not null check (public.is_paper_key(paper_key)),
  document   text not null check (document in ('qp', 'ms')),
  page       int not null check (page between 1 and 200),
  strokes    jsonb not null check (jsonb_typeof(strokes) = 'array'),
  revision   int not null default 1 check (revision > 0),
  bytes      int not null check (bytes between 1 and 200200),
  updated_at timestamptz not null default now(),
  primary key (user_id, paper_key, document, page)
) with (autovacuum_vacuum_scale_factor = 0.05, toast.autovacuum_vacuum_scale_factor = 0.05);  -- autosave rewrites rows: tidy often
comment on column public.paper_annotations.strokes is 'Drawings in PDF points. Put coordinates in one flat list rounded to 0.1 ("p": [x, y, x, y]): it is the smallest.';
comment on column public.paper_annotations.revision is 'Goes up by one on each save. A cleared page keeps its (empty) row, so an old tab cannot bring the drawing back.';
comment on column public.paper_annotations.bytes is 'Length of strokes as text plus 200 for the row itself; the limits count this.';

create table public.paper_reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid not null references auth.users (id) on delete cascade,
  paper_key   text check (paper_key is null or public.is_paper_key(paper_key)),  -- null when the file has no paper number yet
  file_id     uuid references public.library_files (id) on delete set null,
  file_name   text not null check (length(file_name) <= 300),  -- a copy, so the report still says what it was about
  document    text check (document in ('qp', 'ms')),          -- null for booklets and other files
  page        int check (page between 1 and 200),
  reason      text not null check (reason in ('wrong_file', 'missing_page', 'blurry', 'wrong_mark_scheme', 'other')),
  note        text check (length(note) <= 500),
  status      text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  resolution  text check (resolution in ('fixed', 'dismissed')),
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  created_at  timestamptz not null default now(),
  constraint paper_reports_resolved check ((status = 'open') = (resolved_at is null) and (status = 'open') = (resolution is null))
);
-- the file must be part of the condition: rows whose file is gone would clash with each other
create unique index paper_reports_one_open on public.paper_reports (reporter_id, file_id, reason, page) nulls not distinct
  where status = 'open' and file_id is not null;
create index paper_reports_open_idx on public.paper_reports (created_at desc) where status = 'open';
create index paper_reports_reporter_idx on public.paper_reports (reporter_id, created_at desc);
create index paper_reports_file_idx on public.paper_reports (file_id) where file_id is not null;
create index paper_reports_resolved_by_idx on public.paper_reports (resolved_by) where resolved_by is not null;

-- ---------------------------------------------------------------- who may touch the tables
alter table public.paper_facts enable row level security;
alter table public.grade_boundaries enable row level security;
alter table public.paper_progress enable row level security;
alter table public.mock_attempts enable row level security;
alter table public.paper_annotations enable row level security;
alter table public.paper_reports enable row level security;
revoke all on public.paper_facts, public.grade_boundaries, public.paper_progress, public.mock_attempts, public.paper_annotations,
  public.paper_reports from public, anon, authenticated;
grant select, insert, update, delete on public.paper_facts, public.grade_boundaries to authenticated;
grant select on public.paper_progress, public.mock_attempts, public.paper_annotations to authenticated;
-- not reporter_id and resolved_by: staff see what was reported, never who reported it
grant select (id, paper_key, file_id, file_name, document, page, reason, note, status, resolution, resolved_at, created_at)
  on public.paper_reports to authenticated;

create policy staff_read on public.paper_facts for select to authenticated using ((select public.is_staff()));
create policy editor_insert on public.paper_facts for insert to authenticated with check ((select public.is_staff(array['content_editor']::public.staff_role[])));
create policy editor_update on public.paper_facts for update to authenticated using ((select public.is_staff(array['content_editor']::public.staff_role[]))) with check ((select public.is_staff(array['content_editor']::public.staff_role[])));
create policy editor_delete on public.paper_facts for delete to authenticated using ((select public.is_staff(array['content_editor']::public.staff_role[])));
create policy staff_read on public.grade_boundaries for select to authenticated using ((select public.is_staff()));
create policy editor_insert on public.grade_boundaries for insert to authenticated with check ((select public.is_staff(array['content_editor']::public.staff_role[])));
create policy editor_update on public.grade_boundaries for update to authenticated using ((select public.is_staff(array['content_editor']::public.staff_role[]))) with check ((select public.is_staff(array['content_editor']::public.staff_role[])));
create policy editor_delete on public.grade_boundaries for delete to authenticated using ((select public.is_staff(array['content_editor']::public.staff_role[])));
create policy own_read on public.paper_progress for select to authenticated using (user_id = (select auth.uid()));
create policy own_read on public.mock_attempts for select to authenticated using (user_id = (select auth.uid()));
create policy own_read on public.paper_annotations for select to authenticated using (user_id = (select auth.uid()));
create policy own_read on public.paper_reports for select to authenticated using (reporter_id = (select auth.uid()));
create policy staff_read on public.paper_reports for select to authenticated using ((select public.is_staff()));

-- ---------------------------------------------------------------- reading
-- Time and marks of a paper: the editor's numbers, else exam_papers, else null. Internal.
create function public.paper_known_facts(p_key text, out duration_minutes int, out total_marks int)
language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  k text[] := string_to_array(p_key, '|');
begin
  if not public.is_paper_key(p_key) then return; end if;
  select ep.duration_minutes, ep.total_marks into duration_minutes, total_marks
  from public.syllabuses sy
  join public.syllabus_versions sv on sv.syllabus_id = sy.id
  join public.exam_papers ep on ep.syllabus_version_id = sv.id
  join public.exam_sessions es on es.id = ep.session_id
  where sy.code = k[1] and es.year = k[2]::int
    -- exam_sessions.series is free text: the importer writes the short name, older rows can have the long one
    and es.series in (k[3], case k[3] when 'Jan' then 'January' when 'Feb/Mar' then 'February/March'
                                      when 'May/Jun' then 'May/June' else 'October/November' end)
    -- a Cambridge file called qp_02 is read as paper 0 variant 2, and is paper 2 without a variant in exam_papers
    and ((ep.paper_number = k[4] and coalesce(ep.variant, '') = k[5]) or (k[4] = '0' and ep.paper_number = k[5] and ep.variant is null))
  order by ep.duration_minutes nulls last, ep.id limit 1;
  if duration_minutes not between 1 and 600 then duration_minutes := null; end if;
  if total_marks not between 1 and 1000 then total_marks := null; end if;
  select coalesce(f.duration_minutes, paper_known_facts.duration_minutes), coalesce(f.total_marks, paper_known_facts.total_marks)
  into duration_minutes, total_marks
  from (select 1) one left join public.paper_facts f on f.paper_key = p_key;
end
$function$;

-- One attempt as the viewer gets it. "now" is the server's clock: time left = ends_at - now, whatever the device thinks. Internal.
create function public.mock_json(m public.mock_attempts)
returns jsonb language sql stable set search_path to 'public', 'pg_temp'
as $$
  select jsonb_build_object('id', m.id, 'paper_key', m.paper_key, 'started_at', m.started_at, 'minutes', m.minutes,
    'ends_at', m.started_at + make_interval(mins => m.minutes), 'total_marks', m.total_marks,
    'ended_at', m.ended_at, 'end_reason', m.end_reason, 'mark', m.mark, 'now', now())
$$;

-- Everything the viewer needs for one file, in one call. library_file() decides what may be seen, for the opened file and
-- for the ones that belong to it, so there is one rule. Null = no such file for this reader.
create function public.paper_view(p_file uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_open  jsonb := public.library_file(p_file);
  v_uid   uuid := auth.uid();
  v_sy    record;
  v_facts record;
  v_key   text;
  v_files jsonb := '{}'::jsonb;
  v_me    jsonb;
begin
  if v_open is null then return null; end if;
  select sy.code, su.name as subject, qu.name as level, coalesce(eb.short_name, eb.name) as board into v_sy
  from public.syllabuses sy
  join public.subjects su on su.id = sy.subject_id
  join public.qualifications qu on qu.id = sy.qualification_id
  join public.exam_boards eb on eb.id = sy.board_id
  where sy.id = (v_open ->> 'syllabus_id')::uuid;
  v_key := public.paper_key_of(v_sy.code, (v_open ->> 'year')::int, v_open ->> 'series', v_open ->> 'paper_number', v_open ->> 'variant');

  -- the question paper and mark scheme with the same subject, year, session, paper and variant; the opened file comes first
  select coalesce(jsonb_object_agg(x.kind, x.file), '{}'::jsonb) into v_files from (
    select distinct on (f.kind) f.kind::text as kind, s.file
    from public.library_files f
    cross join lateral (select public.library_file(f.id) as file) s
    where f.kind in ('question_paper', 'mark_scheme') and s.file is not null
      and (f.id = p_file
           or (f.syllabus_id = (v_open ->> 'syllabus_id')::uuid and f.year = (v_open ->> 'year')::int and f.series = v_open ->> 'series'
               and f.paper_number = v_open ->> 'paper_number' and f.variant is not distinct from v_open ->> 'variant'))
    order by f.kind, (f.id = p_file) desc, f.hidden, f.file_name, f.id) x;

  select * into v_facts from public.paper_known_facts(v_key);

  if v_uid is not null then
    v_me := jsonb_build_object('done_at', null, 'bookmarked_at', null)
      || coalesce((select jsonb_build_object('done_at', p.done_at, 'bookmarked_at', p.bookmarked_at)
                   from public.paper_progress p where p.user_id = v_uid and p.paper_key = v_key), '{}'::jsonb)
      -- can belong to another paper (see its paper_key) or be past its end: then the viewer finishes it with 'time_up'
      || jsonb_build_object('mock', (select public.mock_json(m) from public.mock_attempts m where m.user_id = v_uid and m.ended_at is null));
  end if;

  return jsonb_build_object(
    'file', v_open,
    -- where drawings and reports on the opened file belong; null for booklets and other files, which cannot be drawn on
    'document', case v_open ->> 'kind' when 'question_paper' then 'qp' when 'mark_scheme' then 'ms' end,
    'question_paper', v_files -> 'question_paper', 'mark_scheme', v_files -> 'mark_scheme',
    'paper_key', v_key,
    'board', v_sy.board, 'level', v_sy.level, 'subject', v_sy.subject, 'code', v_sy.code,
    'year', v_open -> 'year', 'series', v_open -> 'series', 'paper_number', v_open -> 'paper_number', 'variant', v_open -> 'variant',
    'duration_minutes', v_facts.duration_minutes, 'total_marks', v_facts.total_marks,
    'boundaries', (
      select coalesce(jsonb_agg(jsonb_build_object('scope', b.scope, 'option', nullif(b.option_code, ''), 'papers', b.papers,
                                                   'max_mark', b.max_mark, 'grades', b.grades) order by b.scope desc, b.option_code), '[]'::jsonb)
      from public.grade_boundaries b
      where b.applies_to in (v_key, concat_ws('|', v_sy.code, v_open ->> 'year', v_open ->> 'series'))
        and (b.papers is null or split_part(v_key, '|', 4) || split_part(v_key, '|', 5) = any (b.papers))),
    'me', v_me);
end
$function$;

-- The ticks in the past papers list: this person's done and saved papers of one syllabus.
create function public.my_papers(p_syllabus uuid)
returns jsonb language sql stable security invoker set search_path to 'public', 'pg_temp'
as $$
  select jsonb_build_object(
    'done', coalesce(jsonb_agg(p.paper_key order by p.paper_key) filter (where p.done_at is not null), '[]'::jsonb),
    'bookmarked', coalesce(jsonb_agg(p.paper_key order by p.paper_key) filter (where p.bookmarked_at is not null), '[]'::jsonb))
  from public.paper_progress p
  join public.syllabuses s on s.id = p_syllabus and starts_with(p.paper_key, s.code || '|')
  where p.user_id = (select auth.uid())
$$;

-- ---------------------------------------------------------------- done and bookmark
-- True or false sets it, null leaves it as it is. Pressing done twice keeps the first date.
create function public.paper_progress_set(p_key text, p_done boolean default null, p_bookmarked boolean default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
  v_row public.paper_progress;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if not public.is_paper_key(p_key) then raise exception 'unknown paper' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('viewer:' || v_uid::text, 0));
  select * into v_row from public.paper_progress p where p.user_id = v_uid and p.paper_key = p_key;
  if not found and (select count(*) from public.paper_progress p where p.user_id = v_uid) >= 2000 then
    raise exception 'you can tick or save 2000 papers' using errcode = '53400', hint = 'total';
  end if;
  v_row.done_at := case when p_done is null then v_row.done_at when p_done then coalesce(v_row.done_at, now()) end;
  v_row.bookmarked_at := case when p_bookmarked is null then v_row.bookmarked_at when p_bookmarked then coalesce(v_row.bookmarked_at, now()) end;
  if num_nonnulls(v_row.done_at, v_row.bookmarked_at) = 0 then
    delete from public.paper_progress p where p.user_id = v_uid and p.paper_key = p_key;
  else
    insert into public.paper_progress (user_id, paper_key, done_at, bookmarked_at) values (v_uid, p_key, v_row.done_at, v_row.bookmarked_at)
    on conflict (user_id, paper_key) do update set done_at = excluded.done_at, bookmarked_at = excluded.bookmarked_at;
  end if;
  return jsonb_build_object('done_at', v_row.done_at, 'bookmarked_at', v_row.bookmarked_at);
end
$function$;

-- ---------------------------------------------------------------- mocks
-- Starts the clock on the server. Starting the same paper again while it runs gives back the running one, clock untouched.
-- Known time and marks always win; the student's numbers are only used for what nobody knows.
create function public.mock_start(p_key text, p_minutes int default null, p_total_marks int default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid   uuid := auth.uid();
  v_facts record;
  m       public.mock_attempts;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if not public.is_paper_key(p_key) then raise exception 'unknown paper' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('viewer:' || v_uid::text, 0));

  select * into m from public.mock_attempts a where a.user_id = v_uid and a.ended_at is null;
  if found then
    if now() < m.started_at + make_interval(mins => m.minutes) then
      if m.paper_key = p_key then return public.mock_json(m); end if;
      raise exception 'you already have a mock running on another paper' using errcode = '23505', hint = m.paper_key;
    end if;
    -- left open (browser closed) and its time is over
    update public.mock_attempts a set ended_at = m.started_at + make_interval(mins => m.minutes), end_reason = 'time_up'
    where a.id = m.id and a.ended_at is null;
  end if;

  if (select count(*) from public.mock_attempts a where a.user_id = v_uid and a.started_at > now() - interval '1 day') >= 20 then
    raise exception 'you can start 20 mocks a day' using errcode = '53400', hint = 'daily';
  end if;
  select * into v_facts from public.paper_known_facts(p_key);
  v_facts.duration_minutes := coalesce(v_facts.duration_minutes, p_minutes);
  v_facts.total_marks := coalesce(v_facts.total_marks, p_total_marks);
  if v_facts.duration_minutes is null or v_facts.duration_minutes not between 1 and 600 then
    raise exception 'say how long the paper is, 1 to 600 minutes' using errcode = '22023', hint = 'minutes';
  end if;
  if v_facts.total_marks is null or v_facts.total_marks not between 1 and 1000 then
    raise exception 'say how many marks the paper has, 1 to 1000' using errcode = '22023', hint = 'total_marks';
  end if;

  insert into public.mock_attempts (user_id, paper_key, started_at, minutes, total_marks)
  values (v_uid, p_key, now(), v_facts.duration_minutes, v_facts.total_marks) returning * into m;
  delete from public.mock_attempts a
  where a.id in (select o.id from public.mock_attempts o where o.user_id = v_uid order by o.started_at desc, o.id offset 300);
  return public.mock_json(m);
end
$function$;

-- Ends a mock. The server decides whether the time was really up, and time used is never more than the paper allows.
create function public.mock_finish(p_id uuid, p_reason text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_end timestamptz;
  m     public.mock_attempts;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if p_reason is null or p_reason not in ('finished', 'time_up', 'left_fullscreen') then raise exception 'unknown reason' using errcode = '22023'; end if;
  select * into m from public.mock_attempts a where a.id = p_id and a.user_id = auth.uid() for update;
  if not found then raise exception 'mock not found' using errcode = 'P0002'; end if;
  if m.ended_at is not null then return public.mock_json(m); end if;  -- a second tab or a retry
  v_end := m.started_at + make_interval(mins => m.minutes);
  update public.mock_attempts a set
    ended_at = least(now(), v_end),
    -- a device clock can be a few seconds off, not more
    end_reason = case when now() >= v_end then 'time_up' when p_reason = 'time_up' and now() < v_end - interval '5 seconds' then 'finished' else p_reason end
  where a.id = p_id returning * into m;
  return public.mock_json(m);
end
$function$;

-- The mark the student gives themselves afterwards. Null clears it.
create function public.mock_set_mark(p_id uuid, p_mark int)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  m public.mock_attempts;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  select * into m from public.mock_attempts a where a.id = p_id and a.user_id = auth.uid() for update;
  if not found then raise exception 'mock not found' using errcode = 'P0002'; end if;
  if m.ended_at is null then raise exception 'finish the mock first' using errcode = '22023'; end if;
  if p_mark not between 0 and m.total_marks then raise exception 'the mark must be between 0 and %', m.total_marks using errcode = '22023'; end if;
  update public.mock_attempts a set mark = p_mark where a.id = p_id returning * into m;
  return public.mock_json(m);
end
$function$;

-- ---------------------------------------------------------------- drawings
-- The whole site's share. The file size is a quick look; it does not shrink when people erase, so when it is over the limit
-- the drawings themselves are counted (150 MB as text is about 70 MB on disk). Internal.
create function public.annotation_space_full()
returns boolean language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if pg_total_relation_size('public.paper_annotations') < 80 * 1024 * 1024 then return false; end if;
  return (select coalesce(sum(a.bytes), 0) from public.paper_annotations a) > 150000000;
end
$function$;

-- Autosave for one page. p_revision is the revision this tab last saw (0 = nothing saved yet). When another tab saved in the
-- meantime nothing is written: the answer is saved = false with the newer drawing. An empty list clears the page.
-- Reading is a plain select on paper_annotations (own rows only).
create function public.annotations_save(p_key text, p_document text, p_page int, p_strokes jsonb, p_revision int default 0)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid   uuid := auth.uid();
  v_bytes int;
  v_old   public.paper_annotations;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if not public.is_paper_key(p_key) then raise exception 'unknown paper' using errcode = '22023'; end if;
  if p_document is null or p_document not in ('qp', 'ms') then raise exception 'say qp or ms' using errcode = '22023'; end if;
  if p_page is null or p_page not between 1 and 200 then raise exception 'unknown page' using errcode = '22023'; end if;
  if jsonb_typeof(p_strokes) is distinct from 'array' then raise exception 'strokes must be a list' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_strokes) e where jsonb_typeof(e) <> 'object') then
    raise exception 'each stroke must be an object' using errcode = '22023';
  end if;
  v_bytes := octet_length(p_strokes::text);
  if v_bytes > 200000 then raise exception 'this page is full of drawings' using errcode = '53400', hint = 'page'; end if;
  v_bytes := v_bytes + 200;

  perform pg_advisory_xact_lock(hashtextextended('viewer:' || v_uid::text, 0));
  select * into v_old from public.paper_annotations a
  where a.user_id = v_uid and a.paper_key = p_key and a.document = p_document and a.page = p_page;
  if coalesce(v_old.revision, 0) <> coalesce(p_revision, 0) then
    return jsonb_build_object('saved', false, 'revision', coalesce(v_old.revision, 0), 'strokes', coalesce(v_old.strokes, '[]'::jsonb));
  end if;
  if v_old.revision is null then
    if jsonb_array_length(p_strokes) = 0 then return jsonb_build_object('saved', true, 'revision', 0); end if;
    if (select count(*) from public.paper_annotations a where a.user_id = v_uid and a.paper_key = p_key) >= 60 then
      raise exception 'you can draw on 60 pages of one paper' using errcode = '53400', hint = 'paper';
    end if;
  end if;
  -- limits only stop growing: erasing always works
  if v_bytes > coalesce(v_old.bytes, 0) then
    if (select coalesce(sum(a.bytes), 0) from public.paper_annotations a where a.user_id = v_uid) - coalesce(v_old.bytes, 0) + v_bytes > 4000000 then
      raise exception 'your drawings are full. clear some old pages first' using errcode = '53400', hint = 'total';
    end if;
    if public.annotation_space_full() then
      raise exception 'there is no room for new drawings right now' using errcode = '53400', hint = 'site';
    end if;
  end if;
  insert into public.paper_annotations as a (user_id, paper_key, document, page, strokes, bytes)
  values (v_uid, p_key, p_document, p_page, p_strokes, v_bytes)
  on conflict (user_id, paper_key, document, page) do update
    set strokes = excluded.strokes, bytes = excluded.bytes, revision = a.revision + 1, updated_at = now()
  returning * into v_old;
  return jsonb_build_object('saved', true, 'revision', v_old.revision);
end
$function$;

-- ---------------------------------------------------------------- reports
-- p_file is the PDF the report is about (question paper or mark scheme). The paper, document and file name come from it.
create function public.report_paper(p_file uuid, p_reason text, p_page int default null, p_note text default null)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid  uuid := auth.uid();
  v_file jsonb := public.library_file(p_file);
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_id   uuid;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if v_file is null then raise exception 'paper not found' using errcode = 'P0002'; end if;
  if p_reason is null or p_reason not in ('wrong_file', 'missing_page', 'blurry', 'wrong_mark_scheme', 'other') then
    raise exception 'pick what is wrong' using errcode = '22023';
  end if;
  if p_page not between 1 and 200 then raise exception 'unknown page' using errcode = '22023'; end if;
  if length(v_note) > 500 then raise exception 'the note is too long' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('viewer:' || v_uid::text, 0));
  if exists (select 1 from public.paper_reports r where r.reporter_id = v_uid and r.file_id = p_file and r.reason = p_reason
             and r.page is not distinct from p_page and r.status = 'open') then
    raise exception 'you already reported this' using errcode = '23505';
  end if;
  if (select count(*) from public.paper_reports r where r.reporter_id = v_uid and r.created_at > now() - interval '1 day') >= 20 then
    raise exception 'you can send 20 paper reports a day' using errcode = '53400', hint = 'daily';
  end if;
  insert into public.paper_reports (reporter_id, paper_key, file_id, file_name, document, page, reason, note)
  select v_uid, public.paper_key_of(sy.code, (v_file ->> 'year')::int, v_file ->> 'series', v_file ->> 'paper_number', v_file ->> 'variant'),
         p_file, v_file ->> 'file_name', case v_file ->> 'kind' when 'question_paper' then 'qp' when 'mark_scheme' then 'ms' end,
         p_page, p_reason, v_note
  from (select 1) one left join public.syllabuses sy on sy.id = (v_file ->> 'syllabus_id')::uuid
  returning id into v_id;
  return jsonb_build_object('id', v_id);
end
$function$;

-- Staff close reports, one or a group. They read them with a plain select on paper_reports.
create function public.paper_reports_resolve(p_ids uuid[], p_action text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_n int;
begin
  if not public.is_staff(array['reviewer', 'content_editor']::public.staff_role[]) then raise exception 'staff only' using errcode = '42501'; end if;
  if p_action is null or p_action not in ('fixed', 'dismissed') then raise exception 'unknown action' using errcode = '22023'; end if;
  if p_ids is null or cardinality(p_ids) not between 1 and 200 then raise exception 'pick 1 to 200 reports' using errcode = '22023'; end if;
  update public.paper_reports r set
    status = case p_action when 'fixed' then 'resolved' else 'dismissed' end, resolution = p_action, resolved_by = auth.uid(), resolved_at = now()
  where r.id = any (p_ids) and r.status = 'open';
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'no open reports there' using errcode = 'P0002'; end if;
  return jsonb_build_object('closed', v_n);
end
$function$;

-- ---------------------------------------------------------------- who may call what
-- internal: only the functions above use these
revoke all on function public.paper_known_facts(text), public.mock_json(public.mock_attempts), public.annotation_space_full(),
  public.paper_key_of(text, int, text, text, text) from public, anon, authenticated;
-- the table checks run them as the editor who saves
revoke all on function public.is_paper_key(text), public.is_session_key(text), public.grade_rows_ok(jsonb, int) from public, anon, authenticated;
grant execute on function public.is_paper_key(text), public.is_session_key(text), public.grade_rows_ok(jsonb, int) to authenticated;
-- visitors: only the page itself
revoke all on function public.paper_view(uuid) from public, anon, authenticated;
grant execute on function public.paper_view(uuid) to anon, authenticated;
-- signed in
revoke all on function public.my_papers(uuid), public.paper_progress_set(text, boolean, boolean), public.mock_start(text, int, int),
  public.mock_finish(uuid, text), public.mock_set_mark(uuid, int), public.annotations_save(text, text, int, jsonb, int),
  public.report_paper(uuid, text, int, text), public.paper_reports_resolve(uuid[], text) from public, anon, authenticated;
grant execute on function public.my_papers(uuid), public.paper_progress_set(text, boolean, boolean), public.mock_start(text, int, int),
  public.mock_finish(uuid, text), public.mock_set_mark(uuid, int), public.annotations_save(text, text, int, jsonb, int),
  public.report_paper(uuid, text, int, text), public.paper_reports_resolve(uuid[], text) to authenticated;
