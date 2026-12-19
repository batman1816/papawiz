-- Row Level Security. docs/database.md §7.
-- RLS is enabled on every table in public. Ordinary users never read question content
-- directly: those tables have policies for staff only (signed-in users with a staff role),
-- so anon and ordinary authenticated users get no rows. The service role bypasses RLS.

do $$
declare
  t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' order by tablename loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

------------------------------------------------------------------------------------------
-- Academic structure + lookups: everyone reads active rows; staff read all;
-- content editors (and admins) write.
------------------------------------------------------------------------------------------

create policy public_read_active on public.exam_boards       for select to anon, authenticated using (is_active);
create policy public_read_active on public.qualifications    for select to anon, authenticated using (is_active);
create policy public_read_active on public.subjects          for select to anon, authenticated using (true);
create policy public_read_active on public.syllabuses        for select to anon, authenticated using (is_active);
create policy public_read_active on public.syllabus_versions for select to anon, authenticated using (status <> 'draft');
create policy public_read_active on public.syllabus_nodes    for select to anon, authenticated
  using (exists (select 1 from public.syllabus_versions v where v.id = syllabus_version_id and v.status <> 'draft'));
create policy public_read_active on public.learning_objectives for select to anon, authenticated
  using (exists (select 1 from public.syllabus_nodes n where n.id = syllabus_node_id));
create policy public_read_active on public.assessment_objectives for select to anon, authenticated
  using (exists (select 1 from public.syllabus_versions v where v.id = syllabus_version_id and v.status <> 'draft'));
create policy public_read_active on public.exam_sessions     for select to anon, authenticated using (true);
-- Paper metadata (year, paper number, variant) is needed by the source filters; no content.
create policy public_read_active on public.exam_papers       for select to anon, authenticated
  using (exists (select 1 from public.syllabus_versions v where v.id = syllabus_version_id and v.status <> 'draft'));
create policy public_read_active on public.question_types    for select to anon, authenticated using (is_active);
create policy public_read_active on public.difficulty_levels for select to anon, authenticated using (true);

------------------------------------------------------------------------------------------
-- Staff policies for academic structure, question content, sources and ingestion:
-- every staff role reads; content_editor (and admin) write.
------------------------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array[
    -- academic structure and lookups
    'exam_boards', 'qualifications', 'subjects', 'syllabuses', 'syllabus_versions', 'syllabus_nodes',
    'learning_objectives', 'assessment_objectives', 'syllabus_node_lineage',
    'exam_sessions', 'exam_papers', 'question_types', 'difficulty_levels',
    -- sources and question content (no policies for ordinary users)
    'source_documents', 'questions', 'question_parts', 'question_topics', 'question_part_topics',
    'question_syllabus_validity', 'question_learning_objectives', 'question_assessment_objectives',
    'question_assets', 'mark_schemes', 'answers', 'tags', 'question_tags',
    -- ingestion
    'ingestion_jobs', 'ingestion_events', 'review_items'
  ] loop
    execute format('create policy staff_read on public.%I for select to authenticated using (public.is_staff())', t);
    execute format(
      'create policy editor_insert on public.%I for insert to authenticated '
      'with check (public.is_staff(array[''content_editor'']::public.staff_role[]))', t);
    execute format(
      'create policy editor_update on public.%I for update to authenticated '
      'using (public.is_staff(array[''content_editor'']::public.staff_role[])) '
      'with check (public.is_staff(array[''content_editor'']::public.staff_role[]))', t);
    if t <> 'questions' then
      execute format(
        'create policy editor_delete on public.%I for delete to authenticated '
        'using (public.is_staff(array[''content_editor'']::public.staff_role[]))', t);
    end if;
  end loop;
end $$;

-- Hard delete of questions is admin-only (and the trigger allows never-used drafts only).
create policy admin_delete on public.questions for delete to authenticated
  using (public.is_staff(array['admin']::public.staff_role[]));

-- Reviewers approve/reject questions and mark schemes, decide validity, work the review queue.
do $$
declare
  t text;
begin
  foreach t in array array['questions', 'mark_schemes', 'question_syllabus_validity', 'review_items'] loop
    execute format(
      'create policy reviewer_update on public.%I for update to authenticated '
      'using (public.is_staff(array[''reviewer'']::public.staff_role[])) '
      'with check (public.is_staff(array[''reviewer'']::public.staff_role[]))', t);
  end loop;
end $$;

------------------------------------------------------------------------------------------
-- Admin-only configuration: Drive, AI providers
------------------------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['drive_connections', 'drive_folders', 'drive_watch_channels', 'ai_provider_configs'] loop
    execute format(
      'create policy admin_all on public.%I for all to authenticated '
      'using (public.is_staff(array[''admin'']::public.staff_role[])) '
      'with check (public.is_staff(array[''admin'']::public.staff_role[]))', t);
  end loop;
end $$;

create policy staff_read on public.drive_connections    for select to authenticated using (public.is_staff());
create policy staff_read on public.drive_folders        for select to authenticated using (public.is_staff());
create policy staff_read on public.drive_watch_channels for select to authenticated using (public.is_staff());

------------------------------------------------------------------------------------------
-- Users, roles, plans and entitlements
------------------------------------------------------------------------------------------

create policy own_read   on public.profiles for select to authenticated using (id = auth.uid());
create policy own_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy staff_read on public.profiles for select to authenticated using (public.is_staff());

create policy own_read  on public.user_roles for select to authenticated using (user_id = auth.uid());
create policy admin_all on public.user_roles for all to authenticated
  using (public.is_staff(array['admin']::public.staff_role[]))
  with check (public.is_staff(array['admin']::public.staff_role[]));

-- Plan catalogue (what each plan includes) is readable by signed-in users.
create policy authenticated_read on public.plans         for select to authenticated using (is_active);
create policy authenticated_read on public.plan_features for select to authenticated using (true);

do $$
declare
  t text;
begin
  foreach t in array array['plans', 'plan_features', 'subscriptions', 'entitlement_overrides'] loop
    execute format(
      'create policy admin_all on public.%I for all to authenticated '
      'using (public.is_staff(array[''admin'']::public.staff_role[])) '
      'with check (public.is_staff(array[''admin'']::public.staff_role[]))', t);
  end loop;
end $$;

create policy own_read   on public.subscriptions         for select to authenticated using (user_id = auth.uid());
create policy own_read   on public.entitlement_overrides for select to authenticated using (user_id = auth.uid());
create policy staff_read on public.subscriptions         for select to authenticated using (public.is_staff());
create policy staff_read on public.entitlement_overrides for select to authenticated using (public.is_staff());

------------------------------------------------------------------------------------------
-- Generated papers: own rows only; staff read
------------------------------------------------------------------------------------------

create policy own_all on public.generated_papers for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy own_all on public.generated_paper_items for all to authenticated
  using (exists (select 1 from public.generated_papers g where g.id = paper_id and g.user_id = auth.uid()))
  with check (exists (select 1 from public.generated_papers g where g.id = paper_id and g.user_id = auth.uid()));

create policy own_all on public.user_question_history for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Renders (and their watermark policy) are written by the server only.
create policy own_read on public.paper_renders for select to authenticated
  using (exists (select 1 from public.generated_papers g where g.id = paper_id and g.user_id = auth.uid()));

do $$
declare
  t text;
begin
  foreach t in array array['generated_papers', 'generated_paper_items', 'user_question_history', 'paper_renders'] loop
    execute format('create policy staff_read on public.%I for select to authenticated using (public.is_staff())', t);
  end loop;
end $$;

------------------------------------------------------------------------------------------
-- Templates and user assets
------------------------------------------------------------------------------------------

create policy system_read on public.paper_templates for select to anon, authenticated using (owner_user_id is null);
create policy own_read    on public.paper_templates for select to authenticated using (owner_user_id = auth.uid());
create policy own_insert  on public.paper_templates for insert to authenticated
  with check (owner_user_id = auth.uid() and public.has_entitlement(auth.uid(), 'templates.save'));
create policy own_update  on public.paper_templates for update to authenticated
  using (owner_user_id = auth.uid())
  with check (owner_user_id = auth.uid() and public.has_entitlement(auth.uid(), 'templates.save'));
create policy own_delete  on public.paper_templates for delete to authenticated using (owner_user_id = auth.uid());
create policy staff_all   on public.paper_templates for all to authenticated
  using (public.is_staff(array['content_editor']::public.staff_role[]))
  with check (public.is_staff(array['content_editor']::public.staff_role[]));
create policy staff_read  on public.paper_templates for select to authenticated using (public.is_staff());

create policy own_read   on public.user_assets for select to authenticated using (user_id = auth.uid());
create policy own_insert on public.user_assets for insert to authenticated
  with check (user_id = auth.uid() and public.has_entitlement(auth.uid(), 'templates.save'));
create policy own_update on public.user_assets for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid() and public.has_entitlement(auth.uid(), 'templates.save'));
create policy own_delete on public.user_assets for delete to authenticated using (user_id = auth.uid());
create policy staff_read on public.user_assets for select to authenticated using (public.is_staff());

------------------------------------------------------------------------------------------
-- AI: users read their own; inserts come from the server only (service role)
------------------------------------------------------------------------------------------

create policy own_read   on public.ai_generation_requests for select to authenticated using (user_id = auth.uid());
create policy own_read   on public.ai_generated_questions for select to authenticated using (user_id = auth.uid());
create policy staff_read on public.ai_generation_requests for select to authenticated using (public.is_staff());
create policy staff_read on public.ai_generated_questions for select to authenticated using (public.is_staff());

------------------------------------------------------------------------------------------
-- Audit log: admins read; nobody writes directly (triggers write as definer); append-only
------------------------------------------------------------------------------------------

create policy admin_read on public.audit_log for select to authenticated
  using (public.is_staff(array['admin']::public.staff_role[]));
