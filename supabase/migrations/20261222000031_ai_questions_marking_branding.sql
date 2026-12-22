-- AI questions in papers, marking of solved papers (photos), branding templates, credits and a daily AI cap.

-- ---------------------------------------------------------------- plan and settings
insert into public.plan_features (plan_id, feature_key)
select id, 'ai.grading' from public.plans where slug = 'premium'
on conflict do nothing;

insert into public.app_settings (key, value, is_public) values ('ai.daily_requests', '45'::jsonb, false)
on conflict (key) do nothing;

-- ---------------------------------------------------------------- credits
-- One place that says what a user has left. today_left is the whole site's allowance (the free key is shared).
create or replace function public.ai_calls_today()
returns int language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select coalesce(sum(case options ->> 'kind' when 'solution' then 1 else 2 end), 0)::int
  from public.ai_generation_requests
  where status <> 'rejected' and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'
$$;

create or replace function public.ai_credits()
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid   uuid := auth.uid();
  v_limit int;
  v_used  int;
  v_cap   int;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  v_limit := public.entitlement_limit(v_uid, 'ai.monthly_credits');
  select coalesce(sum(credits_charged), 0) into v_used from public.ai_generation_requests
  where user_id = v_uid and status <> 'rejected' and created_at >= date_trunc('month', now());
  select (value #>> '{}')::int into v_cap from public.app_settings where key = 'ai.daily_requests';
  return jsonb_build_object('limit', v_limit, 'used', v_used, 'staff', public.is_staff(),
    'left', case when public.is_staff() or v_limit is null then null else greatest(v_limit - v_used, 0) end,
    'today_left', case when v_cap is null then null else greatest(v_cap - public.ai_calls_today(), 0) end);
end
$function$;

create or replace function public.ai_begin_request(p_source uuid, p_kind text, p_options jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid     uuid := auth.uid();
  v_staff   boolean;
  v_feature text;
  v_cost    int;
  v_limit   int;
  v_used    int;
  v_cap     int;
  v_id      uuid;
begin
  if v_uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if p_kind not in ('solution', 'generate', 'grade') then
    raise exception 'unknown request kind' using errcode = '22023';
  end if;
  v_staff := public.is_staff();
  v_feature := case p_kind when 'solution' then 'ai.answers' when 'grade' then 'ai.grading' else 'ai.generate' end;
  if not (v_staff or public.has_entitlement(v_uid, v_feature)) then
    raise exception 'this is a premium feature' using errcode = '42501';
  end if;
  -- 1 per solution, 1 per new question asked for, 3 per marked paper
  v_cost := case p_kind when 'grade' then 3
                        when 'generate' then least(greatest(coalesce((p_options ->> 'count')::int, 1), 1), 3)
                        else 1 end;

  perform pg_advisory_xact_lock(hashtextextended('ai:' || v_uid::text, 0));
  select (value #>> '{}')::int into v_cap from public.app_settings where key = 'ai.daily_requests';
  if v_cap is not null and public.ai_calls_today() >= v_cap then
    raise exception 'the free ai has used up today''s allowance' using errcode = 'AIDAY';
  end if;
  v_limit := public.entitlement_limit(v_uid, 'ai.monthly_credits');
  select coalesce(sum(credits_charged), 0) into v_used
  from public.ai_generation_requests
  where user_id = v_uid and status <> 'rejected' and created_at >= date_trunc('month', now());
  if not v_staff and v_limit is not null and v_used + v_cost > v_limit then
    raise exception 'you have used all your AI credits for this month' using errcode = '53400';
  end if;

  insert into public.ai_generation_requests (user_id, source_question_id, options, status, credits_charged)
  values (v_uid, p_source, coalesce(p_options, '{}'::jsonb) || jsonb_build_object('kind', p_kind), 'running',
          case when v_staff then 0 else v_cost end)
  returning id into v_id;

  return jsonb_build_object('request_id', v_id,
    'credits_left', case when v_staff or v_limit is null then null else greatest(v_limit - v_used - v_cost, 0) end);
end
$function$;

-- ---------------------------------------------------------------- AI questions
-- content          {"v":1,"stem":"text","parts":[{"label":"a","text":"...","marks":2}]}   (parts may be empty)
-- answers          {"v":1,"entries":[{"part":"a"|null,"text":"..."}]}
-- mark_scheme      {"v":1,"entries":[{"part":"a"|null,"text":"...","marks":2}]}
-- worked_solution  same shape as ai_solutions.content
create or replace function public.ai_question_marks(p_content jsonb, p_fallback int)
returns int language plpgsql immutable set search_path to 'public', 'pg_temp'
as $function$
declare v_total int;
begin
  if p_content is null or jsonb_typeof(p_content) <> 'object'
     or jsonb_typeof(p_content -> 'stem') is distinct from 'string'
     or jsonb_typeof(p_content -> 'parts') is distinct from 'array' then
    raise exception 'that question is not in the expected shape' using errcode = '22023';
  end if;
  if length(p_content::text) > 20000 or jsonb_array_length(p_content -> 'parts') > 12
     or length(btrim(p_content ->> 'stem')) = 0 and jsonb_array_length(p_content -> 'parts') = 0 then
    raise exception 'that question is not in the expected shape' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_content -> 'parts') e
             where jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'text') is distinct from 'string'
                or jsonb_typeof(e -> 'marks') is distinct from 'number') then
    raise exception 'that question is not in the expected shape' using errcode = '22023';
  end if;
  if jsonb_array_length(p_content -> 'parts') > 0 then
    select sum((e ->> 'marks')::int) into v_total from jsonb_array_elements(p_content -> 'parts') e;
  else
    v_total := p_fallback;
  end if;
  if v_total is null or v_total not between 1 and 60 then
    raise exception 'marks must be between 1 and 60' using errcode = '22023';
  end if;
  return v_total;
end
$function$;

create or replace function public.ai_save_questions(p_request uuid, p_items jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_req public.ai_generation_requests;
  v_it  jsonb;
  v_id  uuid;
  v_ids jsonb := '[]'::jsonb;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  select * into v_req from public.ai_generation_requests
  where id = p_request and user_id = auth.uid() and status = 'running' and options ->> 'kind' = 'generate';
  if not found then raise exception 'no open AI request' using errcode = '42501'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 3 then
    raise exception 'send 1 to 3 questions' using errcode = '22023';
  end if;
  for v_it in select * from jsonb_array_elements(p_items) loop
    insert into public.ai_generated_questions
      (request_id, user_id, source_question_id, content, total_marks, difficulty_relation, answers, worked_solution,
       mark_scheme, validation_status, validation_report)
    values
      (p_request, auth.uid(), v_req.source_question_id, v_it -> 'content',
       public.ai_question_marks(v_it -> 'content', (v_it ->> 'total_marks')::int),
       coalesce(v_it ->> 'difficulty_relation', 'same')::public.ai_difficulty_relation,
       nullif(v_it -> 'answers', 'null'), nullif(v_it -> 'worked_solution', 'null'), nullif(v_it -> 'mark_scheme', 'null'),
       coalesce(v_it ->> 'validation_status', 'unverifiable')::public.ai_validation_status,
       nullif(v_it -> 'validation_report', 'null'))
    returning id into v_id;
    v_ids := v_ids || to_jsonb(v_id);
  end loop;
  return v_ids;
end
$function$;

-- The owner edits an AI question. A changed question is no longer machine-checked.
create or replace function public.ai_edit_question(p_id uuid, p_content jsonb, p_total_marks int, p_answers jsonb, p_mark_scheme jsonb)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if length(coalesce(p_answers, '{}')::text) > 20000 or length(coalesce(p_mark_scheme, '{}')::text) > 20000 then
    raise exception 'that is too long' using errcode = '22023';
  end if;
  update public.ai_generated_questions set
    content = p_content, total_marks = public.ai_question_marks(p_content, p_total_marks),
    answers = p_answers, mark_scheme = p_mark_scheme, worked_solution = null,
    validation_status = 'unverifiable', validation_report = '{"note":"edited by hand"}'::jsonb, user_status = 'accepted'
  where id = p_id and user_id = auth.uid();
  if not found then raise exception 'question not found' using errcode = 'P0002'; end if;
  -- papers that use it pick up the new marks
  update public.generated_paper_items set marks_override = marks_override where ai_question_id = p_id;
end
$function$;

create or replace function public.ai_delete_question(p_id uuid)
returns void language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if exists (select 1 from public.generated_paper_items i where i.ai_question_id = p_id)
     and exists (select 1 from public.ai_generated_questions a where a.id = p_id and a.user_id = auth.uid()) then
    raise exception 'this question is in one of your papers' using errcode = '23503';
  end if;
  delete from public.ai_generated_questions where id = p_id and user_id = auth.uid();
  if not found then raise exception 'question not found' using errcode = 'P0002'; end if;
end
$function$;

-- ---------------------------------------------------------------- branding templates
-- settings: see src/features/branding/types.ts. One default per person; a paper can pick another.
alter table public.paper_templates add column if not exists is_default boolean not null default false;
create unique index if not exists paper_templates_one_default_idx on public.paper_templates (owner_user_id)
  where is_default and owner_user_id is not null;

create or replace function public.paper_templates_limit()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare v_limit int;
begin
  if new.owner_user_id is null then return new; end if;
  if length(new.settings::text) > 20000 then raise exception 'that template is too big' using errcode = '22023'; end if;
  if tg_op = 'INSERT' then
    v_limit := public.entitlement_limit(new.owner_user_id, 'templates.save');
    -- 0 means no premium: the row policy refuses that with a clearer error
    if v_limit > 0 and (select count(*) from public.paper_templates t where t.owner_user_id = new.owner_user_id) >= v_limit then
      raise exception 'you have reached your saved template limit' using errcode = '53400';
    end if;
  end if;
  return new;
end
$function$;
drop trigger if exists paper_templates_limit on public.paper_templates;
create trigger paper_templates_limit before insert or update on public.paper_templates
  for each row execute function public.paper_templates_limit();

-- The template a paper prints with: the one it picked, else the owner's default. Null for free accounts.
create or replace function public.paper_branding(p_paper uuid)
returns jsonb language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select t.settings
  from public.generated_papers g
  join public.paper_templates t on t.owner_user_id = g.user_id
  where g.id = p_paper and g.user_id = auth.uid()
    and (t.id = g.template_id or t.is_default)
    and (public.has_entitlement(auth.uid(), 'pdf.custom_branding') or public.has_entitlement(auth.uid(), 'pdf.custom_watermark'))
  order by (t.id = g.template_id) desc nulls last
  limit 1
$$;

-- ---------------------------------------------------------------- marking solved papers
create table public.marking_submissions (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  generated_paper_id uuid references public.generated_papers (id) on delete cascade,
  exam_paper_id      uuid references public.exam_papers (id) on delete cascade,
  label              text not null check (length(btrim(label)) between 1 and 120),
  page_count         int not null check (page_count between 1 and 12),
  consent_by         text not null check (consent_by in ('adult_student', 'guardian_or_teacher')),
  consent_at         timestamptz not null default now(),
  status             text not null default 'uploading' check (status in ('uploading', 'marking', 'done', 'failed', 'expired')),
  -- what the AI read, per question, kept only so marking can resume; cleared with the photos
  reading            jsonb,
  result             jsonb,
  awarded            numeric(6, 1),
  total_marks        int,
  error              text check (length(error) <= 500),
  request_id         uuid references public.ai_generation_requests (id) on delete set null,
  photos_deleted_at  timestamptz,
  expires_at         timestamptz not null default now() + interval '7 days',
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint marking_submissions_one_paper check (num_nonnulls(generated_paper_id, exam_paper_id) = 1),
  constraint marking_submissions_result_size check (length(coalesce(result, 'null')::text) < 200000 and length(coalesce(reading, 'null')::text) < 200000)
);
create index marking_submissions_user_idx on public.marking_submissions (user_id, created_at desc);
create index marking_submissions_generated_idx on public.marking_submissions (generated_paper_id);
create index marking_submissions_exam_idx on public.marking_submissions (exam_paper_id);
create index marking_submissions_request_idx on public.marking_submissions (request_id);
create index marking_submissions_expiry_idx on public.marking_submissions (expires_at) where photos_deleted_at is null;

alter table public.marking_submissions enable row level security;
create policy own_read on public.marking_submissions for select to authenticated using (user_id = auth.uid());
create policy own_insert on public.marking_submissions for insert to authenticated
  with check (user_id = auth.uid() and (public.is_staff() or public.has_entitlement(auth.uid(), 'ai.grading'))
              and (generated_paper_id is null or exists (select 1 from public.generated_papers g where g.id = generated_paper_id and g.user_id = auth.uid())));
create policy own_update on public.marking_submissions for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_delete on public.marking_submissions for delete to authenticated using (user_id = auth.uid());

-- The 7-day limit, consent and ownership cannot be changed afterwards, and nobody can flood the storage.
create or replace function public.marking_submissions_guard()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if tg_op = 'INSERT' then
    new.created_at := now(); new.consent_at := now(); new.expires_at := now() + interval '7 days';
    new.photos_deleted_at := null; new.status := 'uploading'; new.result := null; new.reading := null;
    if not public.is_staff() and (select count(*) from public.marking_submissions m
         where m.user_id = new.user_id and m.created_at > now() - interval '1 day') >= 10 then
      raise exception 'you can check 10 papers a day' using errcode = '53400';
    end if;
  else
    new.id := old.id; new.user_id := old.user_id; new.created_at := old.created_at; new.expires_at := old.expires_at;
    new.consent_at := old.consent_at; new.consent_by := old.consent_by; new.page_count := old.page_count;
    new.generated_paper_id := old.generated_paper_id; new.exam_paper_id := old.exam_paper_id;
    new.updated_at := now();
    if new.photos_deleted_at is not null then new.reading := null; end if;
  end if;
  return new;
end
$function$;
create trigger marking_submissions_guard before insert or update on public.marking_submissions
  for each row execute function public.marking_submissions_guard();

-- Photos: private bucket, path = <user id>/<submission id>/<page 1..12>.<ext>
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('student-work', 'student-work', false, 1572864, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;
create policy "student-work own read" on storage.objects for select to authenticated
  using (bucket_id = 'student-work' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "student-work own delete" on storage.objects for delete to authenticated
  using (bucket_id = 'student-work' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "student-work own insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'student-work' and (storage.foldername(name))[1] = auth.uid()::text
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/([1-9]|1[0-2])\.(jpg|png|webp)$'
    and exists (select 1 from public.marking_submissions m
                where m.id::text = (storage.foldername(name))[2] and m.user_id = auth.uid() and m.status = 'uploading'));

-- For the cleanup job (service role only): submissions whose photos must go now.
create or replace function public.student_work_to_delete()
returns table (id uuid, user_id uuid)
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select m.id, m.user_id from public.marking_submissions m
  where m.photos_deleted_at is null
    and (m.expires_at <= now() or m.status = 'done' or (m.status in ('uploading', 'failed') and m.updated_at < now() - interval '1 day'))
  order by m.expires_at limit 200
$$;

-- The questions of a submission's paper with everything needed to mark them.
create or replace function public.marking_source(p_submission uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_sub public.marking_submissions;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if not (public.is_staff() or public.has_entitlement(auth.uid(), 'ai.grading')) then
    raise exception 'this is a premium feature' using errcode = '42501';
  end if;
  select * into v_sub from public.marking_submissions where id = p_submission and user_id = auth.uid();
  if not found then raise exception 'submission not found' using errcode = 'P0002'; end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'key', x.ord::text, 'number', x.number, 'question_id', x.qid, 'marks', x.marks,
      'stem_content', q.stem, 'ai', case when aq.id is not null then jsonb_build_object('content', aq.content, 'mark_scheme', aq.mark_scheme, 'answers', aq.answers) end,
      'mcq_key', (select an.value_text from public.answers an join public.question_parts p on p.id = an.part_id
                  where p.question_id = q.id and an.answer_type::text = 'mcq_key' limit 1),
      'parts', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'label', p.display_label, 'marks', p.marks, 'content', p.content) order by p.sort_order)
                         from public.question_parts p where p.question_id = q.id), '[]'::jsonb),
      'mark_scheme', coalesce((select jsonb_agg(jsonb_build_object('part_id', m.part_id, 'marks', m.marks, 'content', m.content, 'guidance', m.guidance) order by m.page_number nulls last, m.created_at)
                               from public.mark_schemes m where m.question_id = q.id and m.status = 'approved'), '[]'::jsonb))
      order by x.ord)
    from (
      select i.position::int as ord, i.position::text as number, i.question_id as qid, i.ai_question_id as aid, i.marks
      from public.generated_paper_items i where i.paper_id = v_sub.generated_paper_id
      union all
      select row_number() over (order by q2.sort_order)::int, q2.question_number, q2.id, null::uuid, q2.total_marks
      from public.questions q2 where q2.exam_paper_id = v_sub.exam_paper_id and q2.status = 'approved'
    ) x
    left join public.questions q on q.id = x.qid
    left join public.ai_generated_questions aq on aq.id = x.aid and aq.user_id = auth.uid()), '[]'::jsonb);
end
$function$;

-- Past papers of one syllabus that can be marked.
create or replace function public.marking_papers(p_version uuid)
returns table (id uuid, year int, series text, paper_number text, variant text, title text, questions int, marks int)
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select ep.id, s.year, s.series::text, ep.paper_number, ep.variant, ep.title, count(q.id)::int, coalesce(sum(q.total_marks), 0)::int
  from public.exam_papers ep
  join public.exam_sessions s on s.id = ep.session_id
  join public.questions q on q.exam_paper_id = ep.id and q.status = 'approved'
  where ep.syllabus_version_id = p_version and auth.uid() is not null
  group by ep.id, s.year, s.series
  order by s.year desc, s.series, ep.paper_number, ep.variant
$$;

-- ---------------------------------------------------------------- saving and printing papers
create or replace function public.save_paper(p_paper uuid, p jsonb)
returns uuid
language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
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
       duration_minutes, instructions, shortfall, kind, template_id)
    values
      (auth.uid(), left(coalesce(nullif(btrim(p ->> 'title'), ''), 'Untitled paper'), 200),
       (p ->> 'syllabus_version_id')::uuid, coalesce(p -> 'request', '{}'::jsonb),
       (p ->> 'seed')::bigint, p ->> 'engine_version', (p ->> 'target_marks')::int,
       (p ->> 'duration_minutes')::int, nullif(p -> 'instructions', 'null'::jsonb),
       nullif(p -> 'shortfall', 'null'::jsonb),
       coalesce(nullif(p ->> 'kind', ''), 'exam'), nullif(p ->> 'template_id', '')::uuid)
    returning id into v_id;
  else
    update public.generated_papers set
      title = left(coalesce(nullif(btrim(p ->> 'title'), ''), title), 200),
      request = coalesce(p -> 'request', request),
      seed = coalesce((p ->> 'seed')::bigint, seed),
      target_marks = coalesce((p ->> 'target_marks')::int, target_marks),
      duration_minutes = coalesce((p ->> 'duration_minutes')::int, duration_minutes),
      instructions = case when p ? 'instructions' then nullif(p -> 'instructions', 'null'::jsonb) else instructions end,
      shortfall = case when p ? 'shortfall' then nullif(p -> 'shortfall', 'null'::jsonb) else shortfall end,
      kind = coalesce(nullif(p ->> 'kind', ''), kind),
      template_id = case when p ? 'template_id' then nullif(p ->> 'template_id', '')::uuid else template_id end
    where id = v_id and user_id = auth.uid();
    if not found then
      raise exception 'paper not found' using errcode = 'P0002';
    end if;
    delete from public.generated_paper_items where paper_id = v_id;
  end if;

  for v_item in select * from jsonb_array_elements(p -> 'items') loop
    v_pos := v_pos + 1;
    insert into public.generated_paper_items (paper_id, position, question_id, ai_question_id, included_part_ids, locked, marks_override)
    values (v_id, v_pos, nullif(v_item ->> 'question_id', '')::uuid, nullif(v_item ->> 'ai_question_id', '')::uuid,
            case when jsonb_typeof(v_item -> 'part_ids') = 'array'
                 then array(select jsonb_array_elements_text(v_item -> 'part_ids')::uuid) end,
            coalesce((v_item ->> 'locked')::boolean, false),
            nullif(v_item ->> 'marks_override', '')::int);
  end loop;
  return v_id;
end
$function$;


create or replace function public.paper_render_data(p_paper uuid)
returns jsonb
language sql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
  select jsonb_build_object(
    'paper', jsonb_build_object(
      'id', g.id, 'title', g.title, 'status', g.status, 'total_marks', g.total_marks,
      'target_marks', g.target_marks, 'duration_minutes', g.duration_minutes,
      'instructions', g.instructions, 'created_at', g.created_at, 'user_id', g.user_id,
      'request', g.request, 'kind', g.kind, 'template_id', g.template_id),
    'branding', public.paper_branding(g.id),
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
               'position', i.position, 'question_id', i.question_id, 'ai_question_id', i.ai_question_id,
               'ai', case when aq.id is not null then jsonb_build_object(
                 'id', aq.id, 'content', aq.content, 'answers', aq.answers, 'worked_solution', aq.worked_solution,
                 'mark_scheme', aq.mark_scheme, 'validation_status', aq.validation_status,
                 'source_question_id', aq.source_question_id) end, 'part_ids', i.included_part_ids,
               'marks', i.marks, 'natural_marks', i.natural_marks, 'marks_override', i.marks_override,
               'locked', i.locked, 'question_number', q.question_number,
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
               'solution', case when public.has_entitlement(auth.uid(), 'ai.answers') or public.is_staff() then (
                 select s.content from public.ai_solutions s where s.question_id = q.id order by s.created_at desc limit 1) end,
               'answers', coalesce((
                 select jsonb_agg(jsonb_build_object('part_id', an.part_id, 'type', an.answer_type,
                                                     'value', an.value_text))
                 from public.answers an join public.question_parts p on p.id = an.part_id
                 where p.question_id = q.id), '[]'::jsonb))
             order by i.position)
      from public.generated_paper_items i
      left join public.questions q on q.id = i.question_id
      left join public.ai_generated_questions aq on aq.id = i.ai_question_id and aq.user_id = g.user_id
      left join public.exam_papers ep on ep.id = q.exam_paper_id
      left join public.exam_sessions s on s.id = ep.session_id
      left join public.question_types qt on qt.id = q.primary_type_id
      left join public.difficulty_levels d on d.id = q.difficulty_level_id
      where i.paper_id = g.id), '[]'::jsonb))
  from public.generated_papers g
  where g.id = p_paper and g.user_id = auth.uid()
$function$;

-- ---------------------------------------------------------------- who may call what
do $$
declare f text;
begin
  foreach f in array array[
    'ai_credits()', 'ai_save_questions(uuid, jsonb)', 'ai_edit_question(uuid, jsonb, int, jsonb, jsonb)',
    'ai_delete_question(uuid)', 'marking_source(uuid)', 'marking_papers(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  foreach f in array array['ai_calls_today()', 'paper_branding(uuid)', 'student_work_to_delete()',
    'paper_templates_limit()', 'marking_submissions_guard()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
