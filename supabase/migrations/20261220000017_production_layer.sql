-- Production layer for the live app (2026-12-20). docs/database.md §8.
--  1. Owner-authorised past papers can be approved.
--  2. Bulk ingestion skips row-level audit (the ingestion job log records it instead).
--  3. app_settings, subscription_requests (manual premium activation), contact_messages.
--  4. question_assets.meta (crop segments of a question asset).
--  5. RPCs used by the web app: catalog, syllabus tree, engine pool, render data, account,
--     premium requests, contact, admin overview/users, admin bootstrap, ingestion.
--  6. Storage buckets and policies.
-- Sign-up and sign-in use Supabase Auth itself (email confirmation, Google OAuth).

------------------------------------------------------------------------------------------
-- 1. Licence rule
------------------------------------------------------------------------------------------

alter table public.questions drop constraint questions_approved_requires_verified_licence;
alter table public.questions add constraint questions_approved_requires_verified_licence check (
  status <> 'approved'
  or (verified_at is not null and licence_status in ('permitted', 'licensed', 'owner_authorised'))
);

------------------------------------------------------------------------------------------
-- 2. Audit: skipped inside ingest_paper (which sets papawiz.bulk_ingest for its transaction)
------------------------------------------------------------------------------------------

create or replace function public.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_before jsonb;
  v_after  jsonb;
  v_action public.audit_action;
begin
  if coalesce(current_setting('papawiz.bulk_ingest', true), '') = 'on' then
    return null;
  end if;

  if tg_op = 'INSERT' then
    v_after := to_jsonb(new);
    v_action := case when tg_table_name in ('user_roles', 'entitlement_overrides', 'subscriptions')
                     then 'grant' else 'insert' end;
  elsif tg_op = 'UPDATE' then
    v_before := to_jsonb(old);
    v_after := to_jsonb(new);
    if (v_before - 'updated_at') = (v_after - 'updated_at') then
      return null;
    end if;
    v_action := 'update';
    if v_after ? 'status' and (v_after ->> 'status') is distinct from (v_before ->> 'status') then
      if v_after ->> 'status' = 'approved' then
        v_action := 'approve';
      elsif v_after ->> 'status' = 'rejected' then
        v_action := 'reject';
      end if;
    end if;
  else
    v_before := to_jsonb(old);
    v_action := 'delete';
  end if;

  insert into public.audit_log (actor_id, action, table_name, row_id, before, after)
  values (auth.uid(), v_action, tg_table_name,
          (coalesce(v_after, v_before) ->> 'id')::uuid, v_before, v_after);
  return null;
end
$$;

------------------------------------------------------------------------------------------
-- 3. New tables
------------------------------------------------------------------------------------------

create table public.app_settings (
  key        text primary key check (key ~ '^[a-z][a-z0-9_]*(\.[a-z0-9_]+)*$'),
  value      jsonb not null,
  is_public  boolean not null default false,
  updated_at timestamptz not null default now()
);

create type public.request_status as enum ('pending', 'approved', 'rejected', 'canceled');

create table public.subscription_requests (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  plan_id         uuid not null references public.plans (id) on delete restrict,
  billing_period  text not null check (billing_period in ('monthly', 'yearly')),
  payment_method  text not null check (payment_method ~ '^[a-z_]{2,20}$'),
  payer_account   text check (char_length(payer_account) <= 40),
  transaction_ref text not null check (char_length(transaction_ref) between 4 and 64),
  amount          numeric(10, 2) check (amount >= 0),
  currency        char(3) not null default 'BDT',
  note            text check (char_length(note) <= 500),
  status          public.request_status not null default 'pending',
  reviewed_by     uuid references auth.users (id) on delete set null,
  reviewed_at     timestamptz,
  review_note     text check (char_length(review_note) <= 500),
  subscription_id uuid references public.subscriptions (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint subscription_requests_review_check check ((status in ('pending', 'canceled')) = (reviewed_at is null))
);
create unique index subscription_requests_one_pending_idx
  on public.subscription_requests (user_id) where status = 'pending';

create table public.contact_messages (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid references auth.users (id) on delete set null,
  name       text not null check (char_length(btrim(name)) between 1 and 100),
  email      text not null check (char_length(email) <= 254 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  topic      text not null default 'general'
             check (topic in ('general', 'billing', 'content', 'copyright', 'bug', 'other')),
  message    text not null check (char_length(btrim(message)) between 10 and 5000),
  status     text not null default 'new' check (status in ('new', 'read', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.question_assets add column meta jsonb not null default '{}'::jsonb
  check (jsonb_typeof(meta) = 'object');

do $$
declare
  t text;
begin
  foreach t in array array['app_settings', 'subscription_requests', 'contact_messages'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format(
      'create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
end $$;

create trigger audit_row_change after insert or update or delete on public.app_settings
  for each row execute function public.audit_row_change();
create trigger audit_row_change after insert or update or delete on public.subscription_requests
  for each row execute function public.audit_row_change();

create policy public_read on public.app_settings for select to anon, authenticated using (is_public);
create policy admin_all on public.app_settings for all to authenticated
  using (public.is_staff(array['admin']::public.staff_role[]))
  with check (public.is_staff(array['admin']::public.staff_role[]));

-- Users read their own requests; writes go through request_premium / cancel_premium_request.
create policy own_read on public.subscription_requests for select to authenticated using (user_id = auth.uid());
create policy admin_all on public.subscription_requests for all to authenticated
  using (public.is_staff(array['admin']::public.staff_role[]))
  with check (public.is_staff(array['admin']::public.staff_role[]));

-- Messages arrive through send_contact_message; staff read and triage them.
create policy staff_read on public.contact_messages for select to authenticated using (public.is_staff());
create policy admin_update on public.contact_messages for update to authenticated
  using (public.is_staff(array['admin']::public.staff_role[]))
  with check (public.is_staff(array['admin']::public.staff_role[]));

create index subscription_requests_status_idx on public.subscription_requests (status, created_at);
create index subscription_requests_plan_id_fk_idx on public.subscription_requests (plan_id);
create index subscription_requests_reviewed_by_fk_idx on public.subscription_requests (reviewed_by);
create index subscription_requests_subscription_id_fk_idx on public.subscription_requests (subscription_id);
create index contact_messages_status_idx on public.contact_messages (status, created_at desc);
create index contact_messages_user_id_fk_idx on public.contact_messages (user_id);

------------------------------------------------------------------------------------------
-- 5. RPCs: public catalogue
------------------------------------------------------------------------------------------

-- Boards > qualifications > syllabuses with the number of usable questions (approved, with
-- a printable asset). Read by the landing page and the first steps of the generator.
create or replace function public.catalog()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with usable as (
    select v.syllabus_version_id, count(*)::int as questions,
           array_agg(distinct s.year order by s.year) filter (where s.year is not null) as years
    from public.question_syllabus_validity v
    join public.questions q on q.id = v.question_id and q.status = 'approved'
    left join public.exam_papers ep on ep.id = q.exam_paper_id
    left join public.exam_sessions s on s.id = ep.session_id
    where v.status = 'valid'
      and exists (select 1 from public.question_assets a where a.question_id = q.id)
    group by v.syllabus_version_id
  )
  select coalesce(jsonb_agg(b.obj order by b.name), '[]'::jsonb)
  from (
    select eb.name,
           jsonb_build_object(
             'id', eb.id, 'slug', eb.slug, 'name', eb.name, 'short_name', eb.short_name,
             'qualifications', coalesce((
               select jsonb_agg(jsonb_build_object(
                        'id', qu.id, 'slug', qu.slug, 'name', qu.name, 'level', qu.level_label,
                        'syllabuses', coalesce((
                          select jsonb_agg(jsonb_build_object(
                                   'id', sy.id, 'code', sy.code, 'title', sy.title,
                                   'subject', jsonb_build_object('id', su.id, 'slug', su.slug, 'name', su.name),
                                   'version_id', sv.id, 'version_label', sv.version_label,
                                   'questions', coalesce(u.questions, 0),
                                   'years', coalesce(to_jsonb(u.years), '[]'::jsonb))
                                 order by su.name, sy.code)
                          from public.syllabuses sy
                          join public.subjects su on su.id = sy.subject_id
                          join lateral (
                            select v.* from public.syllabus_versions v
                            where v.syllabus_id = sy.id and v.status = 'active'
                            order by v.last_exam_year desc nulls last, v.created_at desc
                            limit 1
                          ) sv on true
                          left join usable u on u.syllabus_version_id = sv.id
                          where sy.qualification_id = qu.id and sy.is_active), '[]'::jsonb))
                      order by qu.name)
               from public.qualifications qu
               where qu.board_id = eb.id and qu.is_active), '[]'::jsonb)) as obj
    from public.exam_boards eb
    where eb.is_active
  ) b
$$;

-- Topic tree of one syllabus version with usable-question counts (each node counts the
-- questions tagged with it or with any node below it).
create or replace function public.syllabus_tree(p_version uuid)
returns table (
  id uuid, parent_id uuid, level public.syllabus_node_level, code text, title text,
  sort_order int, depth int, questions int
)
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select n.id, n.parent_id, n.level, n.code, n.title, n.sort_order, nlevel(n.path) - 1,
         (select count(distinct qt.question_id)::int
            from public.syllabus_nodes d
            join public.question_topics qt on qt.syllabus_node_id = d.id
            join public.questions q on q.id = qt.question_id and q.status = 'approved'
           where d.syllabus_version_id = p_version and d.path <@ n.path)
  from public.syllabus_nodes n
  join public.syllabus_versions v on v.id = n.syllabus_version_id and v.status <> 'draft'
  where n.syllabus_version_id = p_version
  order by nlevel(n.path), n.sort_order, n.title
$$;

-- Years, sessions and papers available for the source filters of one syllabus version.
create or replace function public.syllabus_sources(p_version uuid)
returns table (year int, session_id uuid, series text, paper_number text, variant text, questions int)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.year, s.id, s.series, ep.paper_number, ep.variant, count(q.id)::int
  from public.exam_papers ep
  join public.exam_sessions s on s.id = ep.session_id
  join public.questions q on q.exam_paper_id = ep.id and q.status = 'approved'
  where ep.syllabus_version_id = p_version
    and exists (select 1 from public.question_assets a where a.question_id = q.id)
  group by s.year, s.id, s.series, ep.paper_number, ep.variant
  order by s.year desc, s.series, ep.paper_number, ep.variant
$$;

create or replace function public.public_stats()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'questions', (select count(*) from public.questions q where q.status = 'approved'
                    and exists (select 1 from public.question_assets a where a.question_id = q.id)),
    'papers', (select count(distinct q.exam_paper_id) from public.questions q where q.status = 'approved'),
    'syllabuses', (select count(*) from public.syllabuses where is_active),
    'boards', (select count(*) from public.exam_boards where is_active))
$$;

------------------------------------------------------------------------------------------
-- 5. RPCs: exam engine and rendering (signed-in users)
------------------------------------------------------------------------------------------

-- Candidate pool for the engine: metadata only, never content. Only approved questions
-- valid for the version and with a printable asset.
create or replace function public.engine_pool(
  p_version uuid,
  p_years int[] default null,
  p_paper_numbers text[] default null
)
returns table (
  question_id uuid, exam_paper_id uuid, question_number text, total_marks int,
  difficulty text, difficulty_rank int, type_ids uuid[], topics jsonb,
  content_hash text, duplicate_of_id uuid,
  year int, session_id uuid, series text, paper_number text, variant text,
  recently_used boolean, parts jsonb
)
language sql
stable
security definer
set search_path = public, extensions, pg_temp
as $$
  select q.id, q.exam_paper_id, q.question_number, q.total_marks,
         coalesce(d.slug, 'medium'), coalesce(d.rank, 2),
         array_remove(
           array[q.primary_type_id] || coalesce((
             select array_agg(distinct p.type_id) from public.question_parts p
             where p.question_id = q.id and p.type_id is not null
               and p.type_id is distinct from q.primary_type_id), '{}'::uuid[]),
           null),
         coalesce((
           select jsonb_agg(jsonb_build_object('id', t.syllabus_node_id, 'path', n.path::text, 'primary', t.is_primary))
           from public.question_topics t join public.syllabus_nodes n on n.id = t.syllabus_node_id
           where t.question_id = q.id), '[]'::jsonb),
         q.content_hash, q.duplicate_of_id,
         s.year, s.id, s.series, ep.paper_number, ep.variant,
         exists (select 1 from public.user_question_history h where h.user_id = auth.uid() and h.question_id = q.id),
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'id', p.id, 'parent_id', p.parent_part_id, 'label', p.display_label,
                    'marks', p.marks, 'alone', p.selectable_alone, 'type_id', p.type_id)
                  order by p.sort_order)
           from public.question_parts p where p.question_id = q.id), '[]'::jsonb)
  from public.question_syllabus_validity v
  join public.questions q on q.id = v.question_id and q.status = 'approved'
  left join public.difficulty_levels d on d.id = q.difficulty_level_id
  left join public.exam_papers ep on ep.id = q.exam_paper_id
  left join public.exam_sessions s on s.id = ep.session_id
  where auth.uid() is not null
    and v.syllabus_version_id = p_version and v.status = 'valid'
    and (p_years is null or s.year = any (p_years))
    and (p_paper_numbers is null or ep.paper_number = any (p_paper_numbers))
    and exists (select 1 from public.question_assets a where a.question_id = q.id)
$$;

-- Everything the PDF renderer needs for one of the caller's papers (staff: any paper).
create or replace function public.paper_render_data(p_paper uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'paper', jsonb_build_object(
      'id', g.id, 'title', g.title, 'status', g.status, 'total_marks', g.total_marks,
      'target_marks', g.target_marks, 'duration_minutes', g.duration_minutes,
      'instructions', g.instructions, 'created_at', g.created_at, 'user_id', g.user_id,
      'request', g.request),
    'syllabus', (
      select jsonb_build_object('code', sy.code, 'title', sy.title, 'subject', su.name,
                                'qualification', qu.name, 'board', eb.name, 'board_short', eb.short_name,
                                'version', sv.version_label)
      from public.syllabus_versions sv
      join public.syllabuses sy on sy.id = sv.syllabus_id
      join public.subjects su on su.id = sy.subject_id
      join public.qualifications qu on qu.id = sy.qualification_id
      join public.exam_boards eb on eb.id = sy.board_id
      where sv.id = g.syllabus_version_id),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'position', i.position, 'question_id', i.question_id, 'part_ids', i.included_part_ids,
               'marks', i.marks, 'locked', i.locked, 'question_number', q.question_number,
               'source', jsonb_build_object('year', s.year, 'series', s.series, 'paper', ep.paper_number,
                                            'variant', ep.variant, 'component', ep.component_code),
               'type', qt.slug, 'difficulty', d.slug,
               'assets', coalesce((
                 select jsonb_agg(jsonb_build_object(
                          'path', a.storage_path, 'kind', a.kind, 'mime', a.mime_type, 'part_id', a.part_id,
                          'page', a.page_number, 'bbox', a.bbox, 'width', a.width, 'height', a.height,
                          'meta', a.meta)
                        order by a.page_number nulls last, a.created_at)
                 from public.question_assets a where a.question_id = q.id), '[]'::jsonb),
               'parts', coalesce((
                 select jsonb_agg(jsonb_build_object('id', p.id, 'label', p.display_label, 'marks', p.marks,
                                                     'parent_id', p.parent_part_id)
                        order by p.sort_order)
                 from public.question_parts p where p.question_id = q.id), '[]'::jsonb),
               'mark_scheme', coalesce((
                 select jsonb_agg(jsonb_build_object('part_id', m.part_id, 'content', m.content,
                                                     'marks', m.marks, 'guidance', m.guidance)
                        order by m.page_number nulls last, m.created_at)
                 from public.mark_schemes m where m.question_id = q.id), '[]'::jsonb),
               'answers', coalesce((
                 select jsonb_agg(jsonb_build_object('part_id', an.part_id, 'type', an.answer_type,
                                                     'value', an.value_text))
                 from public.answers an join public.question_parts p on p.id = an.part_id
                 where p.question_id = q.id), '[]'::jsonb))
             order by i.position)
      from public.generated_paper_items i
      join public.questions q on q.id = i.question_id
      left join public.exam_papers ep on ep.id = q.exam_paper_id
      left join public.exam_sessions s on s.id = ep.session_id
      left join public.question_types qt on qt.id = q.primary_type_id
      left join public.difficulty_levels d on d.id = q.difficulty_level_id
      where i.paper_id = g.id), '[]'::jsonb))
  from public.generated_papers g
  where g.id = p_paper and (g.user_id = auth.uid() or public.is_staff())
$$;

-- Saves a paper and replaces its items in one transaction. Runs as the caller (RLS applies).
-- p: {title, syllabus_version_id, request, seed, engine_version, target_marks,
--     duration_minutes, instructions, shortfall, items: [{question_id, part_ids?, locked?}]}
create or replace function public.save_paper(p_paper uuid, p jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_id   uuid := p_paper;
  v_item jsonb;
  v_pos  int := 0;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if jsonb_typeof(p -> 'items') is distinct from 'array' or jsonb_array_length(p -> 'items') = 0 then
    raise exception 'a paper needs at least one question' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.generated_papers
      (user_id, title, syllabus_version_id, request, seed, engine_version, target_marks,
       duration_minutes, instructions, shortfall)
    values
      (auth.uid(), left(coalesce(nullif(btrim(p ->> 'title'), ''), 'Untitled paper'), 200),
       (p ->> 'syllabus_version_id')::uuid, coalesce(p -> 'request', '{}'::jsonb),
       (p ->> 'seed')::bigint, p ->> 'engine_version', (p ->> 'target_marks')::int,
       (p ->> 'duration_minutes')::int, nullif(p -> 'instructions', 'null'::jsonb),
       nullif(p -> 'shortfall', 'null'::jsonb))
    returning id into v_id;
  else
    update public.generated_papers set
      title = left(coalesce(nullif(btrim(p ->> 'title'), ''), title), 200),
      request = coalesce(p -> 'request', request),
      seed = coalesce((p ->> 'seed')::bigint, seed),
      target_marks = coalesce((p ->> 'target_marks')::int, target_marks),
      duration_minutes = coalesce((p ->> 'duration_minutes')::int, duration_minutes),
      instructions = case when p ? 'instructions' then nullif(p -> 'instructions', 'null'::jsonb) else instructions end,
      shortfall = case when p ? 'shortfall' then nullif(p -> 'shortfall', 'null'::jsonb) else shortfall end
    where id = v_id and user_id = auth.uid();
    if not found then
      raise exception 'paper not found' using errcode = 'P0002';
    end if;
    delete from public.generated_paper_items where paper_id = v_id;
  end if;

  for v_item in select * from jsonb_array_elements(p -> 'items') loop
    v_pos := v_pos + 1;
    insert into public.generated_paper_items (paper_id, position, question_id, included_part_ids, locked)
    values (v_id, v_pos, (v_item ->> 'question_id')::uuid,
            case when jsonb_typeof(v_item -> 'part_ids') = 'array'
                 then array(select jsonb_array_elements_text(v_item -> 'part_ids')::uuid) end,
            coalesce((v_item ->> 'locked')::boolean, false));
  end loop;
  return v_id;
end
$$;

-- Marks a paper's questions as used by the caller (feeds "avoid questions I have used").
create or replace function public.record_question_usage(p_paper uuid)
returns int
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_count int;
begin
  insert into public.user_question_history (user_id, question_id)
  select auth.uid(), i.question_id
  from public.generated_paper_items i
  join public.generated_papers g on g.id = i.paper_id and g.user_id = auth.uid()
  where i.paper_id = p_paper and i.question_id is not null
  on conflict (user_id, question_id)
    do update set last_used_at = now(), times_used = public.user_question_history.times_used + 1;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;

------------------------------------------------------------------------------------------
-- 5. RPCs: account, premium requests, contact
------------------------------------------------------------------------------------------

create or replace function public.my_account()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select case when auth.uid() is null then null else jsonb_build_object(
    'user_id', auth.uid(),
    'email', (select u.email from auth.users u where u.id = auth.uid()),
    'profile', (select jsonb_build_object('display_name', p.display_name, 'institution', p.institution,
                                          'country_code', p.country_code)
                from public.profiles p where p.id = auth.uid()),
    'roles', coalesce((select jsonb_agg(r.role order by r.role) from public.user_roles r where r.user_id = auth.uid()),
                      '[]'::jsonb),
    'subscription', (
      select jsonb_build_object('plan', pl.slug, 'plan_name', pl.name, 'status', s.status,
                                'period_start', s.current_period_start, 'period_end', s.current_period_end)
      from public.subscriptions s join public.plans pl on pl.id = s.plan_id
      where s.user_id = auth.uid() and s.status in ('trialing', 'active')
        and (s.current_period_start is null or s.current_period_start <= now())
        and (s.current_period_end is null or s.current_period_end > now())
      order by s.current_period_end desc nulls first
      limit 1),
    'entitlements', coalesce((
      select jsonb_agg(k.feature_key order by k.feature_key)
      from (select distinct pf.feature_key from public.plan_features pf
            union
            select o.feature_key from public.entitlement_overrides o where o.user_id = auth.uid()) k
      where public.has_entitlement(auth.uid(), k.feature_key)), '[]'::jsonb),
    'pending_request', (
      select jsonb_build_object('id', r.id, 'billing_period', r.billing_period, 'payment_method', r.payment_method,
                                'transaction_ref', r.transaction_ref, 'created_at', r.created_at)
      from public.subscription_requests r where r.user_id = auth.uid() and r.status = 'pending'),
    'papers', (select count(*) from public.generated_papers g where g.user_id = auth.uid()))
  end
$$;

create or replace function public.request_premium(
  p_billing_period text,
  p_payment_method text,
  p_transaction_ref text,
  p_payer_account text default null,
  p_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_plan  uuid;
  v_price numeric;
  v_id    uuid;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if p_billing_period not in ('monthly', 'yearly') then
    raise exception 'billing period must be monthly or yearly' using errcode = '22023';
  end if;
  select id into v_plan from public.plans where slug = 'premium' and is_active;
  if v_plan is null then
    raise exception 'premium is not available' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.subscription_requests where user_id = auth.uid() and status = 'pending') then
    raise exception 'you already have a request waiting for review' using errcode = 'P0001';
  end if;
  select (value #>> array['premium', p_billing_period])::numeric into v_price
  from public.app_settings where key = 'billing.prices';

  insert into public.subscription_requests
    (user_id, plan_id, billing_period, payment_method, payer_account, transaction_ref, amount, note)
  values
    (auth.uid(), v_plan, p_billing_period, lower(btrim(p_payment_method)),
     nullif(btrim(p_payer_account), ''), btrim(p_transaction_ref), v_price, nullif(btrim(p_note), ''))
  returning id into v_id;
  return v_id;
end
$$;

create or replace function public.cancel_premium_request(p_request uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.subscription_requests set status = 'canceled'
  where id = p_request and user_id = auth.uid() and status = 'pending';
  if not found then
    raise exception 'no pending request to cancel' using errcode = 'P0002';
  end if;
end
$$;

-- Admin decision. Approval adds a subscription that starts when the current one ends.
create or replace function public.admin_decide_premium_request(p_request uuid, p_approve boolean, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r       public.subscription_requests;
  v_start timestamptz;
  v_sub   uuid;
begin
  if not public.is_staff(array['admin']::public.staff_role[]) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  select * into r from public.subscription_requests where id = p_request for update;
  if not found or r.status <> 'pending' then
    raise exception 'request is not pending' using errcode = 'P0001';
  end if;

  if p_approve then
    select max(s.current_period_end) into v_start
    from public.subscriptions s
    where s.user_id = r.user_id and s.status in ('active', 'trialing') and s.current_period_end > now();
    v_start := greatest(coalesce(v_start, now()), now());
    insert into public.subscriptions
      (user_id, plan_id, status, current_period_start, current_period_end, provider, provider_ref)
    values
      (r.user_id, r.plan_id, 'active', v_start,
       v_start + case r.billing_period when 'yearly' then interval '1 year' else interval '1 month' end,
       'manual', 'request:' || r.id::text)
    returning id into v_sub;
    update public.subscription_requests
      set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(),
          review_note = nullif(btrim(p_note), ''), subscription_id = v_sub
    where id = r.id;
  else
    update public.subscription_requests
      set status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(),
          review_note = nullif(btrim(p_note), '')
    where id = r.id;
  end if;
  return v_sub;
end
$$;

create or replace function public.send_contact_message(p_name text, p_email text, p_topic text, p_message text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  if (select count(*) from public.contact_messages where created_at > now() - interval '10 minutes') >= 50 then
    raise exception 'too many messages right now, please try again later' using errcode = 'P0001';
  end if;
  insert into public.contact_messages (user_id, name, email, topic, message)
  values (auth.uid(), btrim(p_name), lower(btrim(p_email)), coalesce(nullif(p_topic, ''), 'general'), btrim(p_message))
  returning id into v_id;
  return v_id;
end
$$;

------------------------------------------------------------------------------------------
-- 5. RPCs: admin
------------------------------------------------------------------------------------------

-- First admin: the owner signs in, then enters the one-time code stored (hashed) in
-- app_settings 'admin.claim_code'. Works only while there is no admin; the code is then deleted.
create or replace function public.claim_admin(p_code text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_hash text;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if exists (select 1 from public.user_roles where role = 'admin') then
    return false;
  end if;
  select value ->> 'hash' into v_hash from public.app_settings where key = 'admin.claim_code';
  if v_hash is null or extensions.crypt(coalesce(p_code, ''), v_hash) <> v_hash then
    return false;
  end if;
  insert into public.user_roles (user_id, role) values (auth.uid(), 'admin') on conflict do nothing;
  delete from public.app_settings where key = 'admin.claim_code';
  return true;
end
$$;

create or replace function public.admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_staff() then
    raise exception 'staff only' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'questions', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.questions group by status) x),
    'usable_questions', (select count(*) from public.questions q where q.status = 'approved'
                           and exists (select 1 from public.question_assets a where a.question_id = q.id)),
    'subjects', (select count(*) from public.subjects),
    'syllabuses', (select count(*) from public.syllabuses),
    'exam_papers', (select count(*) from public.exam_papers),
    'source_documents', (select count(*) from public.source_documents),
    'documents_by_status', (select jsonb_object_agg(ingestion_status, n)
                              from (select ingestion_status, count(*) n from public.source_documents group by 1) x),
    'jobs_by_status', (select jsonb_object_agg(status, n) from (select status, count(*) n from public.ingestion_jobs group by 1) x),
    'open_reviews', (select count(*) from public.review_items where status = 'open'),
    'users', (select count(*) from auth.users),
    'active_subscriptions', (select count(*) from public.subscriptions
                               where status in ('active', 'trialing') and (current_period_end is null or current_period_end > now())),
    'pending_requests', (select count(*) from public.subscription_requests where status = 'pending'),
    'new_messages', (select count(*) from public.contact_messages where status = 'new'),
    'generated_papers', (select count(*) from public.generated_papers),
    'storage_bytes', (select coalesce(sum((o.metadata ->> 'size')::bigint), 0) from storage.objects o),
    'database_bytes', pg_database_size(current_database()));
end
$$;

create or replace function public.admin_list_users(p_search text default null, p_limit int default 50, p_offset int default 0)
returns table (
  id uuid, email text, display_name text, created_at timestamptz, last_sign_in_at timestamptz,
  email_confirmed boolean, providers jsonb, roles text[], premium_until timestamptz, papers int
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_staff(array['admin']::public.staff_role[]) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  return query
  select u.id, u.email::text, p.display_name, u.created_at, u.last_sign_in_at,
         u.email_confirmed_at is not null, u.raw_app_meta_data -> 'providers',
         coalesce((select array_agg(r.role::text order by r.role) from public.user_roles r where r.user_id = u.id), '{}'),
         (select max(s.current_period_end) from public.subscriptions s
           where s.user_id = u.id and s.status in ('active', 'trialing')),
         (select count(*)::int from public.generated_papers g where g.user_id = u.id)
  from auth.users u
  left join public.profiles p on p.id = u.id
  where p_search is null or u.email ilike '%' || p_search || '%' or p.display_name ilike '%' || p_search || '%'
  order by u.created_at desc
  limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0);
end
$$;

-- Grants (or extends) premium by hand, e.g. for a school or a payment received elsewhere.
create or replace function public.admin_grant_premium(p_user uuid, p_days int, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_plan  uuid;
  v_start timestamptz;
  v_id    uuid;
begin
  if not public.is_staff(array['admin']::public.staff_role[]) then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if p_days is null or p_days < 1 or p_days > 3660 then
    raise exception 'days must be between 1 and 3660' using errcode = '22023';
  end if;
  select id into v_plan from public.plans where slug = 'premium';
  select max(s.current_period_end) into v_start from public.subscriptions s
   where s.user_id = p_user and s.status in ('active', 'trialing') and s.current_period_end > now();
  v_start := greatest(coalesce(v_start, now()), now());
  insert into public.subscriptions (user_id, plan_id, status, current_period_start, current_period_end, provider, provider_ref)
  values (p_user, v_plan, 'active', v_start, v_start + make_interval(days => p_days), 'manual',
          'admin:' || gen_random_uuid()::text)
  returning id into v_id;
  return v_id;
end
$$;

------------------------------------------------------------------------------------------
-- 5. RPCs: ingestion (content editors; used by the ingestion pipeline)
------------------------------------------------------------------------------------------

-- Loads one exam paper: session, paper, source documents, questions with parts, assets,
-- mark schemes, answers and topics. Re-running replaces the paper's questions unless any of
-- them has been used in a generated paper. Format: docs/question-ingestion.md §9.
create or replace function public.ingest_paper(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_version  uuid := (p ->> 'syllabus_version_id')::uuid;
  v_licence  public.licence_status := coalesce(p #>> '{licence,status}', 'unknown')::public.licence_status;
  v_types    jsonb := (select coalesce(jsonb_object_agg(slug, id), '{}'::jsonb) from public.question_types);
  v_diffs    jsonb := (select coalesce(jsonb_object_agg(slug, id), '{}'::jsonb) from public.difficulty_levels);
  v_now      timestamptz := now();
  v_board    uuid;
  v_session  uuid;
  v_paper    uuid;
  v_docs     jsonb := '{}'::jsonb;
  v_doc      jsonb;
  v_doc_id   uuid;
  v_q        jsonb;
  v_q_id     uuid;
  v_status   public.question_status;
  v_part     jsonb;
  v_part_id  uuid;
  v_parts    jsonb;
  r          jsonb;
  v_count    int := 0;
  v_review   int := 0;
  v_job      uuid;
begin
  if not public.is_staff(array['content_editor']::public.staff_role[]) then
    raise exception 'content editors only' using errcode = '42501';
  end if;
  perform set_config('papawiz.bulk_ingest', 'on', true);

  select s.board_id into v_board
  from public.syllabus_versions v join public.syllabuses s on s.id = v.syllabus_id
  where v.id = v_version;
  if v_board is null then
    raise exception 'unknown syllabus version %', v_version using errcode = 'P0002';
  end if;

  insert into public.exam_sessions (board_id, year, series, month)
  values (v_board, (p #>> '{session,year}')::int, p #>> '{session,series}', nullif(p #>> '{session,month}', '')::int)
  on conflict (board_id, year, series) do update set month = coalesce(excluded.month, public.exam_sessions.month)
  returning id into v_session;

  insert into public.exam_papers
    (syllabus_version_id, session_id, paper_number, variant, component_code, tier, title, duration_minutes, total_marks)
  values
    (v_version, v_session, p #>> '{paper,paper_number}', nullif(p #>> '{paper,variant}', ''),
     p #>> '{paper,component_code}', p #>> '{paper,tier}', p #>> '{paper,title}',
     nullif(p #>> '{paper,duration_minutes}', '')::int, nullif(p #>> '{paper,total_marks}', '')::int)
  on conflict on constraint exam_papers_identity_key do update set
    component_code = excluded.component_code, tier = excluded.tier, title = excluded.title,
    duration_minutes = excluded.duration_minutes, total_marks = excluded.total_marks
  returning id into v_paper;

  for v_doc in select * from jsonb_array_elements(coalesce(p -> 'documents', '[]'::jsonb)) loop
    insert into public.source_documents
      (kind, exam_paper_id, storage_provider, external_file_id, file_name, mime_type, size_bytes, page_count,
       sha256, licence_status, rights_holder, licence_notes, provenance, ingestion_status, uploaded_by)
    values
      ((v_doc ->> 'kind')::public.source_document_kind, v_paper,
       coalesce(v_doc ->> 'storage_provider', 'supabase')::public.storage_provider, v_doc ->> 'external_file_id',
       v_doc ->> 'file_name', coalesce(v_doc ->> 'mime_type', 'application/pdf'),
       (v_doc ->> 'size_bytes')::bigint, (v_doc ->> 'page_count')::int, v_doc ->> 'sha256', v_licence,
       p #>> '{licence,rights_holder}', p #>> '{licence,notes}', coalesce(v_doc -> 'provenance', '{}'::jsonb),
       'processed', auth.uid())
    on conflict (sha256) do update set
      provenance = excluded.provenance, licence_status = excluded.licence_status,
      rights_holder = excluded.rights_holder, licence_notes = excluded.licence_notes,
      page_count = excluded.page_count, ingestion_status = 'processed'
    returning id into v_doc_id;
    v_docs := v_docs || jsonb_build_object(v_doc ->> 'key', v_doc_id);
  end loop;
  if v_docs ->> 'qp' is null then
    raise exception 'a question paper document (key "qp") is required' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.questions q
    where q.exam_paper_id = v_paper
      and (exists (select 1 from public.generated_paper_items i where i.question_id = q.id)
           or exists (select 1 from public.user_question_history h where h.question_id = q.id))
  ) then
    raise exception 'paper % has questions used in generated papers; not re-ingested', v_paper using errcode = 'P0001';
  end if;
  update public.questions set status = 'draft' where exam_paper_id = v_paper and status <> 'draft';
  delete from public.questions where exam_paper_id = v_paper;

  for v_q in select * from jsonb_array_elements(coalesce(p -> 'questions', '[]'::jsonb)) loop
    v_status := coalesce(v_q ->> 'status', 'needs_review')::public.question_status;
    insert into public.questions
      (exam_paper_id, source_document_id, syllabus_version_id, question_number, sort_order, stem,
       primary_type_id, difficulty_level_id, difficulty_score, difficulty_source, page_start, page_end,
       status, licence_status, provenance, content_hash, extraction_confidence, verified_by, verified_at)
    values
      (v_paper, (v_docs ->> coalesce(v_q ->> 'document_key', 'qp'))::uuid, v_version, v_q ->> 'question_number',
       coalesce((v_q ->> 'sort_order')::int, 0), nullif(v_q -> 'stem', 'null'::jsonb),
       (v_types ->> (v_q ->> 'type'))::uuid, (v_diffs ->> (v_q ->> 'difficulty'))::uuid,
       (v_q ->> 'difficulty_score')::numeric,
       case when v_q ? 'difficulty' then 'heuristic'::public.difficulty_source end,
       (v_q ->> 'page_start')::int, (v_q ->> 'page_end')::int, v_status, v_licence,
       coalesce(v_q -> 'provenance', '{}'::jsonb) || jsonb_build_object('origin', 'past_paper'),
       v_q ->> 'content_hash', (v_q ->> 'extraction_confidence')::numeric,
       case when v_status = 'approved' then auth.uid() end,
       case when v_status = 'approved' then v_now end)
    returning id into v_q_id;

    v_parts := '{}'::jsonb;
    for v_part in select * from jsonb_array_elements(coalesce(v_q -> 'parts', '[]'::jsonb)) loop
      insert into public.question_parts
        (question_id, parent_part_id, label, display_label, sort_order, content, marks, type_id,
         difficulty_level_id, page_number, selectable_alone, answer_space)
      values
        (v_q_id, (v_parts ->> (v_part ->> 'parent_key'))::uuid, v_part ->> 'label', v_part ->> 'display_label',
         coalesce((v_part ->> 'sort_order')::int, 0), v_part -> 'content', (v_part ->> 'marks')::int,
         (v_types ->> (v_part ->> 'type'))::uuid, (v_diffs ->> (v_part ->> 'difficulty'))::uuid,
         (v_part ->> 'page_number')::int, coalesce((v_part ->> 'selectable_alone')::boolean, false),
         nullif(v_part -> 'answer_space', 'null'::jsonb))
      returning id into v_part_id;
      v_parts := v_parts || jsonb_build_object(v_part ->> 'key', v_part_id);
    end loop;

    for r in select * from jsonb_array_elements(coalesce(v_q -> 'assets', '[]'::jsonb)) loop
      insert into public.question_assets
        (question_id, part_id, kind, storage_provider, storage_path, mime_type, width, height, alt_text,
         source_document_id, page_number, bbox, sha256, meta)
      values
        (v_q_id, (v_parts ->> (r ->> 'part_key'))::uuid, (r ->> 'kind')::public.asset_kind,
         coalesce(r ->> 'storage_provider', 'supabase')::public.storage_provider, r ->> 'storage_path',
         r ->> 'mime_type', (r ->> 'width')::int, (r ->> 'height')::int, r ->> 'alt_text',
         (v_docs ->> coalesce(r ->> 'document_key', 'qp'))::uuid, (r ->> 'page_number')::int,
         case when jsonb_typeof(r -> 'bbox') = 'array'
              then array(select jsonb_array_elements_text(r -> 'bbox')::numeric) end,
         r ->> 'sha256', coalesce(nullif(r -> 'meta', 'null'::jsonb), '{}'::jsonb));
    end loop;

    for r in select * from jsonb_array_elements(coalesce(v_q -> 'mark_schemes', '[]'::jsonb)) loop
      insert into public.mark_schemes
        (question_id, part_id, source_document_id, page_number, content, marks, mark_points, guidance, status)
      values
        (v_q_id, (v_parts ->> (r ->> 'part_key'))::uuid, (v_docs ->> coalesce(r ->> 'document_key', 'ms'))::uuid,
         (r ->> 'page_number')::int, r -> 'content', (r ->> 'marks')::int,
         coalesce(nullif(r -> 'mark_points', 'null'::jsonb), '[]'::jsonb), r ->> 'guidance',
         coalesce(r ->> 'status', 'needs_review')::public.question_status);
    end loop;

    for r in select * from jsonb_array_elements(coalesce(v_q -> 'answers', '[]'::jsonb)) loop
      insert into public.answers (part_id, answer_type, content, value_text, source)
      values ((v_parts ->> (r ->> 'part_key'))::uuid, (r ->> 'answer_type')::public.answer_type,
              r -> 'content', r ->> 'value_text', 'mark_scheme');
    end loop;

    for r in select * from jsonb_array_elements(coalesce(v_q -> 'topics', '[]'::jsonb)) loop
      insert into public.question_topics (question_id, syllabus_node_id, is_primary, confidence, source)
      values (v_q_id, (r ->> 'node_id')::uuid, coalesce((r ->> 'is_primary')::boolean, false),
              (r ->> 'confidence')::numeric, 'classifier')
      on conflict do nothing;
    end loop;

    if v_status = 'needs_review' then
      insert into public.review_items (entity_type, entity_id, reason, confidence, details)
      values ('question', v_q_id, coalesce(v_q #>> '{review,reason}', 'needs_review'),
              (v_q ->> 'extraction_confidence')::numeric, v_q -> 'review');
      v_review := v_review + 1;
    end if;
    v_count := v_count + 1;
  end loop;

  insert into public.ingestion_jobs (source_document_id, stage, status, attempts, started_at, finished_at)
  values ((v_docs ->> 'qp')::uuid, 'ingest_paper',
          case when v_review > 0 then 'needs_review'::public.job_status else 'succeeded'::public.job_status end,
          1, v_now, clock_timestamp())
  returning id into v_job;
  insert into public.ingestion_events (job_id, level, stage, message, data)
  values (v_job, case when v_review > 0 then 'warn'::public.log_level else 'info'::public.log_level end,
          'ingest_paper', format('%s questions, %s need review', v_count, v_review), p -> 'report');

  return jsonb_build_object('exam_paper_id', v_paper, 'questions', v_count, 'needs_review', v_review,
                            'documents', v_docs, 'job_id', v_job);
end
$$;

-- Replaces the topic tree of a syllabus version (only when no question is tagged yet, unless
-- p_force). p_nodes: [{key, parent_key, level, code, title, sort_order}] parents first.
create or replace function public.ingest_syllabus_tree(p_version uuid, p_nodes jsonb, p_force boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_keys jsonb := '{}'::jsonb;
  v_node jsonb;
  v_id   uuid;
  v_n    int := 0;
begin
  if not public.is_staff(array['content_editor']::public.staff_role[]) then
    raise exception 'content editors only' using errcode = '42501';
  end if;
  perform set_config('papawiz.bulk_ingest', 'on', true);
  if not p_force and exists (
    select 1 from public.question_topics qt join public.syllabus_nodes n on n.id = qt.syllabus_node_id
    where n.syllabus_version_id = p_version) then
    raise exception 'questions are already tagged with this tree; pass p_force to replace it' using errcode = 'P0001';
  end if;
  delete from public.syllabus_nodes where syllabus_version_id = p_version;
  for v_node in select * from jsonb_array_elements(p_nodes) loop
    insert into public.syllabus_nodes (syllabus_version_id, parent_id, level, code, title, sort_order)
    values (p_version, (v_keys ->> (v_node ->> 'parent_key'))::uuid,
            coalesce(v_node ->> 'level', 'topic')::public.syllabus_node_level,
            nullif(v_node ->> 'code', ''), v_node ->> 'title', coalesce((v_node ->> 'sort_order')::int, v_n))
    returning id into v_id;
    v_keys := v_keys || jsonb_build_object(v_node ->> 'key', v_id);
    v_n := v_n + 1;
  end loop;
  return v_keys;
end
$$;

-- Sets classifier topics for many questions at once: [{question_id, topics: [{node_id, is_primary, confidence}]}].
-- Replaces earlier classifier rows; admin-set rows stay.
create or replace function public.ingest_question_topics(p_rows jsonb)
returns int
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r jsonb;
  t jsonb;
  v_n int := 0;
begin
  if not public.is_staff(array['content_editor']::public.staff_role[]) then
    raise exception 'content editors only' using errcode = '42501';
  end if;
  perform set_config('papawiz.bulk_ingest', 'on', true);
  for r in select * from jsonb_array_elements(p_rows) loop
    delete from public.question_topics
     where question_id = (r ->> 'question_id')::uuid and source = 'classifier' and not derived_from_parts;
    for t in select * from jsonb_array_elements(coalesce(r -> 'topics', '[]'::jsonb)) loop
      insert into public.question_topics (question_id, syllabus_node_id, is_primary, confidence, source)
      values ((r ->> 'question_id')::uuid, (t ->> 'node_id')::uuid, coalesce((t ->> 'is_primary')::boolean, false),
              (t ->> 'confidence')::numeric, 'classifier')
      on conflict (question_id, syllabus_node_id) do nothing;
      v_n := v_n + 1;
    end loop;
  end loop;
  return v_n;
end
$$;

------------------------------------------------------------------------------------------
-- Function privileges: signed-in only where the function needs a user
------------------------------------------------------------------------------------------

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.engine_pool(uuid, int[], text[])',
    'public.paper_render_data(uuid)',
    'public.save_paper(uuid, jsonb)',
    'public.record_question_usage(uuid)',
    'public.my_account()',
    'public.request_premium(text, text, text, text, text)',
    'public.cancel_premium_request(uuid)',
    'public.admin_decide_premium_request(uuid, boolean, text)',
    'public.claim_admin(text)',
    'public.admin_overview()',
    'public.admin_list_users(text, int, int)',
    'public.admin_grant_premium(uuid, int, text)',
    'public.ingest_paper(jsonb)',
    'public.ingest_syllabus_tree(uuid, jsonb, boolean)',
    'public.ingest_question_topics(jsonb)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

------------------------------------------------------------------------------------------
-- 6. Storage
------------------------------------------------------------------------------------------

-- question-assets: public files at unguessable paths (qa/<uuid>.pdf); only content editors write.
-- user-assets: private logos / watermark images in <user id>/..., premium branding only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('question-assets', 'question-assets', true, 10485760,
   array['application/pdf', 'image/png', 'image/jpeg', 'image/webp']),
  ('user-assets', 'user-assets', false, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

create policy "question-assets staff read" on storage.objects for select to authenticated
  using (bucket_id = 'question-assets' and public.is_staff());
create policy "question-assets editors insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'question-assets' and public.is_staff(array['content_editor']::public.staff_role[]));
create policy "question-assets editors update" on storage.objects for update to authenticated
  using (bucket_id = 'question-assets' and public.is_staff(array['content_editor']::public.staff_role[]))
  with check (bucket_id = 'question-assets' and public.is_staff(array['content_editor']::public.staff_role[]));
create policy "question-assets editors delete" on storage.objects for delete to authenticated
  using (bucket_id = 'question-assets' and public.is_staff(array['content_editor']::public.staff_role[]));

create policy "user-assets own read" on storage.objects for select to authenticated
  using (bucket_id = 'user-assets' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "user-assets own insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'user-assets' and (storage.foldername(name))[1] = auth.uid()::text
              and public.has_entitlement(auth.uid(), 'branding.logo'));
create policy "user-assets own update" on storage.objects for update to authenticated
  using (bucket_id = 'user-assets' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'user-assets' and (storage.foldername(name))[1] = auth.uid()::text
              and public.has_entitlement(auth.uid(), 'branding.logo'));
create policy "user-assets own delete" on storage.objects for delete to authenticated
  using (bucket_id = 'user-assets' and (storage.foldername(name))[1] = auth.uid()::text);
