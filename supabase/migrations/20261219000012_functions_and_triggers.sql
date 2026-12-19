-- Access helpers (is_staff, has_entitlement, entitlement_limit), integrity triggers,
-- updated_at and audit triggers. docs/database.md §3.4, §6.

------------------------------------------------------------------------------------------
-- Access helpers
------------------------------------------------------------------------------------------

-- True when the current user holds any of the given staff roles (admin always counts).
-- p_roles null = any staff role. SECURITY DEFINER so RLS policies can call it without
-- needing (or recursing into) user_roles policies.
create or replace function public.is_staff(p_roles public.staff_role[] default null)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.user_roles r
    where r.user_id = auth.uid()
      and (p_roles is null or r.role = 'admin' or r.role = any (p_roles))
  )
$$;

-- Plans a user is on right now: every live subscription plus the free plan for everyone.
create or replace function public.user_plan_ids(p_user_id uuid)
returns setof uuid
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select s.plan_id
  from public.subscriptions s
  join public.plans p on p.id = s.plan_id and p.is_active
  where s.user_id = p_user_id
    and s.status in ('trialing', 'active')
    and (s.current_period_start is null or s.current_period_start <= now())
    and (s.current_period_end   is null or s.current_period_end   >  now())
  union
  select p.id from public.plans p where p.slug = 'free' and p.is_active
$$;

-- The newest unexpired override for a user/feature decides; otherwise any current plan
-- that lists the feature grants it. Users may only ask about themselves (staff and the
-- server, where auth.uid() is null, may ask about anyone).
create or replace function public.has_entitlement(p_user_id uuid, p_feature_key text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_granted boolean;
begin
  if p_user_id is null or p_feature_key is null then
    return false;
  end if;
  if auth.uid() is not null and auth.uid() <> p_user_id and not public.is_staff() then
    return false;
  end if;

  select o.granted into v_granted
  from public.entitlement_overrides o
  where o.user_id = p_user_id
    and o.feature_key = p_feature_key
    and (o.expires_at is null or o.expires_at > now())
  order by o.created_at desc, o.id desc
  limit 1;

  if found then
    return v_granted;
  end if;

  return exists (
    select 1
    from public.plan_features pf
    where pf.feature_key = p_feature_key
      and pf.plan_id in (select public.user_plan_ids(p_user_id))
  );
end
$$;

-- Numeric limit for a feature: 0 when not entitled, null when entitled without a numeric
-- limit; otherwise the override's limit if it sets one, else the highest plan limit.
create or replace function public.entitlement_limit(p_user_id uuid, p_feature_key text)
returns int
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_limit int;
  v_found boolean;
begin
  if not public.has_entitlement(p_user_id, p_feature_key) then
    return 0;
  end if;

  select o.limit_value, true into v_limit, v_found
  from public.entitlement_overrides o
  where o.user_id = p_user_id
    and o.feature_key = p_feature_key
    and o.granted
    and (o.expires_at is null or o.expires_at > now())
  order by o.created_at desc, o.id desc
  limit 1;

  if v_found and v_limit is not null then
    return v_limit;
  end if;

  select max(pf.limit_value) into v_limit
  from public.plan_features pf
  where pf.feature_key = p_feature_key
    and pf.plan_id in (select public.user_plan_ids(p_user_id));
  return v_limit;
end
$$;

------------------------------------------------------------------------------------------
-- Profiles: created on sign-up
------------------------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

------------------------------------------------------------------------------------------
-- Syllabus tree: ltree path maintenance
------------------------------------------------------------------------------------------

create or replace function public.syllabus_nodes_set_path()
returns trigger
language plpgsql
set search_path = public, extensions, pg_temp
as $$
declare
  v_parent_path ltree;
  v_label       ltree := text2ltree(replace(new.id::text, '-', '_'));
begin
  if new.parent_id is null then
    new.path := v_label;
  else
    select n.path into v_parent_path from public.syllabus_nodes n where n.id = new.parent_id;
    if v_parent_path is null then
      raise exception 'syllabus node parent % does not exist', new.parent_id
        using errcode = 'foreign_key_violation';
    end if;
    if tg_op = 'UPDATE' and v_parent_path <@ old.path then
      raise exception 'syllabus node % cannot be moved under its own subtree', new.id
        using errcode = 'check_violation';
    end if;
    new.path := v_parent_path || v_label;
  end if;
  return new;
end
$$;

-- When a node's path changes, re-derive its children (which recurse to their children).
create or replace function public.syllabus_nodes_cascade_path()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  update public.syllabus_nodes set parent_id = parent_id where parent_id = new.id;
  return null;
end
$$;

create trigger syllabus_nodes_set_path
  before insert or update of parent_id, id on public.syllabus_nodes
  for each row execute function public.syllabus_nodes_set_path();

create trigger syllabus_nodes_cascade_path
  after update of parent_id on public.syllabus_nodes
  for each row when (old.path is distinct from new.path)
  execute function public.syllabus_nodes_cascade_path();

------------------------------------------------------------------------------------------
-- Exam papers: the session and the syllabus belong to the same board
------------------------------------------------------------------------------------------

create or replace function public.exam_papers_check_board()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_syllabus_board uuid;
  v_session_board  uuid;
begin
  select s.board_id into v_syllabus_board
  from public.syllabus_versions v join public.syllabuses s on s.id = v.syllabus_id
  where v.id = new.syllabus_version_id;
  select es.board_id into v_session_board from public.exam_sessions es where es.id = new.session_id;
  if v_syllabus_board is distinct from v_session_board then
    raise exception 'exam paper session and syllabus belong to different boards'
      using errcode = 'check_violation';
  end if;
  return new;
end
$$;

create trigger exam_papers_check_board
  before insert or update of syllabus_version_id, session_id on public.exam_papers
  for each row execute function public.exam_papers_check_board();

------------------------------------------------------------------------------------------
-- Questions and parts: depth, total marks, search text, ≥ 1 part, validity, delete rule
------------------------------------------------------------------------------------------

create or replace function public.question_parts_set_depth()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.parent_part_id is null then
    new.depth := 0;
  else
    select p.depth + 1 into new.depth from public.question_parts p where p.id = new.parent_part_id;
  end if;
  return new;
end
$$;

create or replace function public.question_parts_cascade_depth()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  update public.question_parts set parent_part_id = parent_part_id where parent_part_id = new.id;
  return null;
end
$$;

create trigger question_parts_set_depth
  before insert or update of parent_part_id on public.question_parts
  for each row execute function public.question_parts_set_depth();

create trigger question_parts_cascade_depth
  after update of parent_part_id on public.question_parts
  for each row when (old.depth is distinct from new.depth)
  execute function public.question_parts_cascade_depth();

-- total_marks = sum of part marks (container parts have null marks); search_text = stem + parts.
create or replace function public.questions_derive()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  select coalesce(sum(p.marks), 0)::int,
         btrim(concat_ws(' ', public.content_plain_text(new.stem),
                              string_agg(public.content_plain_text(p.content), ' ' order by p.display_label)))
    into new.total_marks, new.search_text
  from public.question_parts p
  where p.question_id = new.id;
  return new;
end
$$;

create trigger questions_derive
  before insert or update on public.questions
  for each row execute function public.questions_derive();

-- Any change to parts re-runs questions_derive on the affected question(s).
create or replace function public.question_parts_touch_question()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    update public.questions set total_marks = total_marks where id = old.question_id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') and (tg_op = 'INSERT' or new.question_id <> old.question_id) then
    update public.questions set total_marks = total_marks where id = new.question_id;
  end if;
  return null;
end
$$;

create trigger question_parts_touch_question
  after insert or update or delete on public.question_parts
  for each row execute function public.question_parts_touch_question();

-- Every question has at least one part (checked at commit, so question + parts can be
-- inserted in one transaction in either order).
create or replace function public.questions_check_has_parts()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_question_id uuid;
begin
  if tg_table_name = 'questions' then
    v_question_id := new.id;
  else
    v_question_id := old.question_id;
  end if;
  if exists (select 1 from public.questions q where q.id = v_question_id)
     and not exists (select 1 from public.question_parts p where p.question_id = v_question_id) then
    raise exception 'question % must have at least one part', v_question_id
      using errcode = 'check_violation';
  end if;
  return null;
end
$$;

create constraint trigger questions_have_parts
  after insert on public.questions
  deferrable initially deferred
  for each row execute function public.questions_check_has_parts();

create constraint trigger question_parts_keep_one
  after delete or update of question_id on public.question_parts
  deferrable initially deferred
  for each row execute function public.questions_check_has_parts();

-- A question is valid for the syllabus version it was set under.
create or replace function public.questions_add_own_validity()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.question_syllabus_validity (question_id, syllabus_version_id, status, decided_at)
  values (new.id, new.syllabus_version_id, 'valid', now())
  on conflict (question_id, syllabus_version_id) do nothing;
  return null;
end
$$;

create trigger questions_add_own_validity
  after insert or update of syllabus_version_id on public.questions
  for each row execute function public.questions_add_own_validity();

-- Integrity rule 9: once used in any generated paper a question is retired, never deleted;
-- only never-used drafts can be hard-deleted.
create or replace function public.questions_guard_delete()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if exists (select 1 from public.generated_paper_items i where i.question_id = old.id)
     or exists (select 1 from public.user_question_history h where h.question_id = old.id) then
    raise exception 'question % has been used in generated papers: set status = retired instead', old.id
      using errcode = 'restrict_violation';
  end if;
  if old.status <> 'draft' then
    raise exception 'only draft questions can be deleted (question % is %): set status = retired instead',
      old.id, old.status
      using errcode = 'restrict_violation';
  end if;
  return old;
end
$$;

create trigger questions_guard_delete
  before delete on public.questions
  for each row execute function public.questions_guard_delete();

-- question_topics = union of part topics (derived rows) + manual rows.
create or replace function public.question_part_topics_sync()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_question_id uuid;
begin
  if tg_op = 'INSERT' then
    insert into public.question_topics
      (question_id, syllabus_node_id, is_primary, confidence, source, derived_from_parts)
    select p.question_id, new.syllabus_node_id, new.is_primary, new.confidence, new.source, true
    from public.question_parts p
    where p.id = new.part_id
    on conflict (question_id, syllabus_node_id)
      do update set is_primary = public.question_topics.is_primary or excluded.is_primary;
  else
    select p.question_id into v_question_id from public.question_parts p where p.id = old.part_id;
    if v_question_id is not null then
      delete from public.question_topics qt
      where qt.question_id = v_question_id
        and qt.syllabus_node_id = old.syllabus_node_id
        and qt.derived_from_parts
        and not exists (
          select 1
          from public.question_part_topics pt
          join public.question_parts p on p.id = pt.part_id
          where p.question_id = v_question_id
            and pt.syllabus_node_id = old.syllabus_node_id
        );
    end if;
  end if;
  return null;
end
$$;

create trigger question_part_topics_sync
  after insert or delete on public.question_part_topics
  for each row execute function public.question_part_topics_sync();

------------------------------------------------------------------------------------------
-- Generated papers: item marks and paper total
------------------------------------------------------------------------------------------

-- Item marks are always derived from the source (whole question, or the included parts and
-- their sub-parts); included parts must belong to the question; AI questions must belong to
-- the paper's owner; only approved questions can be added.
create or replace function public.generated_paper_items_derive()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_owner  uuid;
  v_status public.question_status;
  v_total  int;
  v_found  int;
begin
  if new.question_id is not null then
    select q.status, q.total_marks into v_status, v_total from public.questions q where q.id = new.question_id;
    if not found then
      return new;  -- the foreign key reports the error
    end if;
    if v_status <> 'approved'
       and (tg_op = 'INSERT' or new.question_id is distinct from old.question_id) then
      raise exception 'question % is not approved', new.question_id using errcode = 'check_violation';
    end if;

    if new.included_part_ids is null then
      new.marks := v_total;
    else
      select count(*) into v_found
      from public.question_parts p
      where p.question_id = new.question_id and p.id = any (new.included_part_ids);
      if v_found <> (select count(distinct x) from unnest(new.included_part_ids) x) then
        raise exception 'included_part_ids must be parts of question %', new.question_id
          using errcode = 'check_violation';
      end if;
      with recursive sel as (
        select p.id, p.marks from public.question_parts p
        where p.question_id = new.question_id and p.id = any (new.included_part_ids)
        union
        select c.id, c.marks from public.question_parts c join sel on c.parent_part_id = sel.id
      )
      select coalesce(sum(marks), 0) into new.marks from sel;
    end if;
  else
    if new.included_part_ids is not null then
      raise exception 'included_part_ids is only for past-paper questions' using errcode = 'check_violation';
    end if;
    select a.total_marks into v_total from public.ai_generated_questions a where a.id = new.ai_question_id;
    select a.user_id into v_owner from public.ai_generated_questions a where a.id = new.ai_question_id;
    if v_owner is distinct from (select g.user_id from public.generated_papers g where g.id = new.paper_id) then
      raise exception 'AI question % does not belong to the paper owner', new.ai_question_id
        using errcode = 'check_violation';
    end if;
    new.marks := coalesce(v_total, 0);
  end if;
  return new;
end
$$;

create trigger generated_paper_items_derive
  before insert or update on public.generated_paper_items
  for each row execute function public.generated_paper_items_derive();

create or replace function public.generated_papers_derive()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  select coalesce(sum(i.marks), 0)::int into new.total_marks
  from public.generated_paper_items i
  where i.paper_id = new.id;
  return new;
end
$$;

create trigger generated_papers_derive
  before insert or update on public.generated_papers
  for each row execute function public.generated_papers_derive();

create or replace function public.generated_paper_items_touch_paper()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    update public.generated_papers set total_marks = total_marks where id = old.paper_id;
  end if;
  if tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.paper_id <> old.paper_id) then
    update public.generated_papers set total_marks = total_marks where id = new.paper_id;
  end if;
  return null;
end
$$;

create trigger generated_paper_items_touch_paper
  after insert or update or delete on public.generated_paper_items
  for each row execute function public.generated_paper_items_touch_paper();

------------------------------------------------------------------------------------------
-- updated_at on every table that has the column
------------------------------------------------------------------------------------------

do $$
declare
  t text;
begin
  for t in
    select c.table_name
    from information_schema.columns c
    join information_schema.tables tb
      on tb.table_schema = c.table_schema and tb.table_name = c.table_name and tb.table_type = 'BASE TABLE'
    where c.table_schema = 'public' and c.column_name = 'updated_at'
    order by c.table_name
  loop
    execute format(
      'create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()',
      t);
  end loop;
end $$;

------------------------------------------------------------------------------------------
-- Audit triggers on admin-managed tables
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
  if tg_op = 'INSERT' then
    v_after := to_jsonb(new);
    v_action := case when tg_table_name in ('user_roles', 'entitlement_overrides', 'subscriptions')
                     then 'grant' else 'insert' end;
  elsif tg_op = 'UPDATE' then
    v_before := to_jsonb(old);
    v_after := to_jsonb(new);
    if (v_before - 'updated_at') = (v_after - 'updated_at') then
      return null;  -- nothing but updated_at changed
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

do $$
declare
  t text;
begin
  foreach t in array array[
    'exam_boards', 'qualifications', 'subjects', 'syllabuses', 'syllabus_versions', 'syllabus_nodes',
    'learning_objectives', 'assessment_objectives', 'syllabus_node_lineage',
    'exam_sessions', 'exam_papers', 'source_documents',
    'question_types', 'difficulty_levels', 'questions', 'question_parts', 'question_assets',
    'question_syllabus_validity', 'mark_schemes', 'answers', 'tags',
    'user_roles', 'plans', 'plan_features', 'subscriptions', 'entitlement_overrides',
    'ai_provider_configs', 'drive_connections', 'drive_folders', 'review_items'
  ] loop
    execute format(
      'create trigger audit_row_change after insert or update or delete on public.%I '
      'for each row execute function public.audit_row_change()', t);
  end loop;
end $$;
