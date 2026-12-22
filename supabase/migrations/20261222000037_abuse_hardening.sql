-- Abuse hardening, found by trying to attack the live design as a hostile free / premium / staff user
-- (tests: supabase/tests/12_abuse.sql). Function signatures and return shapes are unchanged.
--
--  1. Credits: ai_finish_request(ok=false) no longer refunds a request whose output was already kept
--     (saved solution, saved questions, stored marking result). Saved questions cannot exceed the count that was paid for.
--  2. Daily allowance: every non-admin account has its own daily share (setting ai.user_daily_requests, default 20,
--     in the same units as the site allowance: 1 per solution, 2 per other call), so a loop of begin + finish(false)
--     cannot use up the whole site allowance. Error 53400 with hint 'daily'.
--  3. Shared solution cache: ai_save_solution only accepts text signed by the web server (HMAC-SHA256 over the
--     question, prompt version, request and text, key stored in app_settings 'ai.signing_secret'). See the notes at the
--     end of this file for the exact recipe and the roll-out order. Until that setting exists the old behaviour stays.
--  4. Student photos: the user can no longer set photos_deleted_at, reopen an expired row or upload after the 7 days;
--     a page number above page_count is refused; at most 120 photos per account at any time; photos whose submission
--     row was deleted are found and removed by the cleanup job (student_work_to_delete lists them).
--     A marking result is only stored against an open 'grade' request of the same account, once per request.
--  5. Leaks: ai_source_question hands out the mark scheme only to people entitled to answers or mark schemes (or staff);
--     marking_source ignores questions that are no longer approved.
--  6. Size limits: papers (1000 per account, 100 kB of JSON), profile text, logo files (30 per account), AI request
--     options, saved AI question parts.

insert into public.app_settings (key, value, is_public) values ('ai.user_daily_requests', '20'::jsonb, false)
on conflict (key) do nothing;

-- ---------------------------------------------------------------- helpers (not callable through the API)
-- How many questions a 'generate' request paid for: the count option, 1 to 3, 1 when missing or not a number.
create or replace function public.ai_request_count(p_options jsonb)
returns int language sql immutable set search_path to 'public', 'pg_temp'
as $$
  select least(greatest(case when (p_options ->> 'count') ~ '^-?[0-9]{1,6}$' then (p_options ->> 'count')::int else 1 end, 1), 3)
$$;

-- What one account has used of the free AI today (UTC day = 6am Bangladesh), same units as ai_calls_today().
create or replace function public.ai_calls_today_user(p_user uuid)
returns int language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select coalesce(sum(case options ->> 'kind' when 'solution' then 1 else 2 end), 0)::int
  from public.ai_generation_requests
  where user_id = p_user and status <> 'rejected'
    and created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'
$$;

-- The signature the web server puts in content.sig. Recipe (UTF-8, every part joined as written):
--   message = "v1\n" + question_id + "\n" + prompt_version + "\n" + request_id + "\n" + body
--   body    = for each steps[] entry: "S\x1f" + (part or "") + "\x1f" + text + "\x1e"
--           + for each final[] entry: "F\x1f" + (part or "") + "\x1f" + text + "\x1e"
--           + "N\x1f" + (notes or "")
--   sig     = hex( HMAC-SHA256(secret, message) )
create or replace function public.ai_solution_signature(p_secret text, p_question uuid, p_prompt_version text, p_request uuid, p_content jsonb)
returns text language sql immutable set search_path to 'public', 'extensions', 'pg_temp'
as $$
  select encode(extensions.hmac(convert_to(
    'v1' || chr(10) || p_question::text || chr(10) || p_prompt_version || chr(10) || p_request::text || chr(10) ||
    coalesce((select string_agg('S' || chr(31) || coalesce(e ->> 'part', '') || chr(31) || (e ->> 'text') || chr(30), '' order by o)
              from jsonb_array_elements(p_content -> 'steps') with ordinality t (e, o)), '') ||
    coalesce((select string_agg('F' || chr(31) || coalesce(e ->> 'part', '') || chr(31) || (e ->> 'text') || chr(30), '' order by o)
              from jsonb_array_elements(p_content -> 'final') with ordinality t (e, o)), '') ||
    'N' || chr(31) || coalesce(p_content ->> 'notes', ''), 'UTF8'), convert_to(p_secret, 'UTF8'), 'sha256'), 'hex')
$$;

-- ---------------------------------------------------------------- start / finish
create or replace function public.ai_begin_request(p_source uuid, p_kind text, p_options jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid     uuid := auth.uid();
  v_staff   boolean;
  v_feature text;
  v_cost    int;
  v_units   int;
  v_limit   int;
  v_used    int;
  v_cap     int;
  v_ucap    int;
  v_opts    jsonb;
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
  -- the options are kept on the request row: small, and nobody can plant the server's own bookkeeping key
  v_opts := coalesce(p_options, '{}'::jsonb);
  if jsonb_typeof(v_opts) is distinct from 'object' or length(v_opts::text) > 4000 then
    raise exception 'those options are not allowed' using errcode = '22023';
  end if;
  v_opts := (v_opts - 'saved_n') || jsonb_build_object('kind', p_kind);
  -- 1 per solution, 1 per new question asked for, 3 per marked paper
  v_cost := case p_kind when 'grade' then 3 when 'generate' then public.ai_request_count(v_opts) else 1 end;
  v_units := case p_kind when 'solution' then 1 else 2 end;

  perform pg_advisory_xact_lock(hashtextextended('ai:' || v_uid::text, 0));

  -- each person's own daily share of the free AI (admins excepted)
  if not public.is_staff(array['admin']::public.staff_role[]) then
    select (value #>> '{}')::int into v_ucap from public.app_settings where key = 'ai.user_daily_requests';
    v_ucap := coalesce(v_ucap, 20);
    if public.ai_calls_today_user(v_uid) + v_units > v_ucap then
      raise exception '%', format('you have used your %s ai calls for today. they come back at 6am bangladesh time.', v_ucap)
        using errcode = '53400', hint = 'daily';
    end if;
  end if;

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
  values (v_uid, p_source, v_opts, 'running', case when v_staff then 0 else v_cost end)
  returning id into v_id;

  return jsonb_build_object('request_id', v_id,
    'credits_left', case when v_staff or v_limit is null then null else greatest(v_limit - v_used - v_cost, 0) end);
end
$function$;

-- Close a request. A failed request gives its credit back, unless its output was already kept
-- (ai_save_solution / ai_save_questions / a stored marking result mark the request with saved_n).
create or replace function public.ai_finish_request(
  p_request uuid, p_ok boolean, p_provider text, p_model text,
  p_input int, p_output int, p_latency int, p_error text default null)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_kept boolean;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select coalesce((r.options ->> 'saved_n') ~ '^[1-9]', false) into v_kept
  from public.ai_generation_requests r
  where r.id = p_request and r.user_id = auth.uid() and r.status = 'running'
  for update;
  if not found then
    return;
  end if;
  v_kept := coalesce(v_kept, false) or p_ok;
  update public.ai_generation_requests set
    status = (case when v_kept then 'succeeded' else 'failed' end)::public.ai_request_status,
    provider = left(p_provider, 80), model = left(p_model, 120),
    input_tokens = greatest(p_input, 0), output_tokens = greatest(p_output, 0), latency_ms = greatest(p_latency, 0),
    error = case when v_kept then null else left(p_error, 500) end,
    credits_charged = case when v_kept then credits_charged else 0 end,
    updated_at = now()
  where id = p_request and user_id = auth.uid() and status = 'running';
end
$function$;

-- ---------------------------------------------------------------- shared solution cache
create or replace function public.ai_save_solution(p_question uuid, p_prompt_version text, p_content jsonb, p_request uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_req     public.ai_generation_requests;
  v_secret  text;
  v_content jsonb;
  v_rows    int;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select * into v_req from public.ai_generation_requests
  where id = p_request and user_id = auth.uid() and status = 'running'
    and options ->> 'kind' = 'solution' and source_question_id = p_question;
  if not found then
    raise exception 'no open AI request for this question' using errcode = '42501';
  end if;
  if not exists (select 1 from public.questions q where q.id = p_question and q.status = 'approved') then
    raise exception 'question not found' using errcode = 'P0002';
  end if;

  -- checked one step at a time: SQL does not promise to stop an OR chain at the first true
  if p_content is null or jsonb_typeof(p_content) <> 'object'
     or jsonb_typeof(p_content -> 'steps') is distinct from 'array'
     or jsonb_typeof(p_content -> 'final') is distinct from 'array' then
    raise exception 'that solution is not in the expected shape' using errcode = '22023';
  end if;
  if jsonb_array_length(p_content -> 'steps') not between 1 and 80
     or jsonb_array_length(p_content -> 'final') > 40
     or length(p_content::text) > 40000 then
    raise exception 'that solution is not in the expected shape' using errcode = '22023';
  end if;
  if exists (
       select 1 from jsonb_array_elements((p_content -> 'steps') || (p_content -> 'final')) e
       where jsonb_typeof(e) <> 'object'
          or jsonb_typeof(e -> 'text') is distinct from 'string'
          or length(e ->> 'text') not between 1 and 4000
          or jsonb_typeof(coalesce(e -> 'part', 'null'::jsonb)) not in ('string', 'null')) then
    raise exception 'that solution is not in the expected shape' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_content -> 'notes', 'null'::jsonb)) not in ('string', 'null') then
    raise exception 'that solution is not in the expected shape' using errcode = '22023';
  end if;

  -- Only text the web server wrote goes into the cache every premium account reads. The server signs it with a secret
  -- that is in its environment and in app_settings (admin-only); nobody calling the API directly can make a valid one.
  v_content := p_content - 'sig';
  select value #>> '{}' into v_secret from public.app_settings where key = 'ai.signing_secret';
  if v_secret is not null then
    if length(v_secret) < 16 then
      raise exception 'the signing secret is too short' using errcode = '55000';
    end if;
    if p_content ->> 'sig' is distinct from public.ai_solution_signature(v_secret, p_question, p_prompt_version, p_request, v_content) then
      raise exception 'that solution was not signed by the server' using errcode = '28000';
    end if;
  end if;

  insert into public.ai_solutions (question_id, prompt_version, content, request_id, created_by)
  values (p_question, left(p_prompt_version, 40), v_content, p_request, auth.uid())
  on conflict (question_id, prompt_version) do update
    set content = excluded.content, request_id = excluded.request_id, created_by = excluded.created_by, created_at = now()
    where public.is_staff();
  get diagnostics v_rows = row_count;
  if v_rows > 0 then
    update public.ai_generation_requests set options = options || '{"saved_n":1}'::jsonb where id = p_request;
  end if;
end
$function$;

-- ---------------------------------------------------------------- the user's own AI questions
create or replace function public.ai_save_questions(p_request uuid, p_items jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_req     public.ai_generation_requests;
  v_it      jsonb;
  v_id      uuid;
  v_ids     jsonb := '[]'::jsonb;
  v_allowed int;
  v_have    int;
  k         text;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  select * into v_req from public.ai_generation_requests
  where id = p_request and user_id = auth.uid() and status = 'running' and options ->> 'kind' = 'generate'
  for update;
  if not found then raise exception 'no open AI request' using errcode = '42501'; end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 3 then
    raise exception 'send 1 to 3 questions' using errcode = '22023';
  end if;
  -- no more questions than were asked for (and paid for), over all the saves of this request
  v_allowed := public.ai_request_count(v_req.options);
  v_have := coalesce(case when (v_req.options ->> 'saved_n') ~ '^[0-9]{1,3}$' then (v_req.options ->> 'saved_n')::int end, 0);
  if v_have + jsonb_array_length(p_items) > v_allowed then
    raise exception '%', format('this request is for %s question(s)', v_allowed) using errcode = '22023';
  end if;
  for v_it in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_it) is distinct from 'object' then
      raise exception 'that question is not in the expected shape' using errcode = '22023';
    end if;
    foreach k in array array['answers', 'worked_solution', 'mark_scheme', 'validation_report'] loop
      if length(coalesce(v_it -> k, 'null'::jsonb)::text) > 20000 then
        raise exception 'that question is too long' using errcode = '22023';
      end if;
    end loop;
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
  update public.ai_generation_requests
    set options = options || jsonb_build_object('saved_n', v_have + jsonb_array_length(p_items))
  where id = p_request;
  return v_ids;
end
$function$;

-- ---------------------------------------------------------------- marking: photos and results
-- One grade request backs one marked paper.
create unique index if not exists marking_submissions_request_uidx on public.marking_submissions (request_id) where request_id is not null;

create or replace function public.marking_submissions_guard()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_user boolean := auth.uid() is not null;  -- a signed-in person; the cleanup job (service role) and the owner have none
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
    if v_user then
      -- only the cleanup job records that photos are gone or that a row expired, and a row cannot be reopened
      new.photos_deleted_at := old.photos_deleted_at;
      if new.status = 'expired' then new.status := old.status; end if;
      if new.status = 'uploading' and old.status <> 'uploading'
         and (old.photos_deleted_at is not null or old.expires_at <= now()) then
        new.status := old.status;
      end if;
      -- the AI's marking is only kept against an open grade request of this account (it then cannot be refunded)
      if new.result is not null and new.result is distinct from old.result then
        if new.request_id is null or not exists (
             select 1 from public.ai_generation_requests r
             where r.id = new.request_id and r.user_id = new.user_id and r.options ->> 'kind' = 'grade'
               and r.status in ('running', 'succeeded')) then
          raise exception 'no open AI request for this marking' using errcode = '42501';
        end if;
        update public.ai_generation_requests set options = options || '{"saved_n":1}'::jsonb where id = new.request_id;
      end if;
    end if;
    -- what the AI read is only for resuming: gone with the photos, and when marking is finished
    if new.photos_deleted_at is not null or new.status in ('done', 'expired') then new.reading := null; end if;
  end if;
  return new;
end
$function$;

-- For the cleanup job (service role only): photos that must go now. That is every submission past its week, marked,
-- or abandoned for a day, plus photos nothing points at any more (the row was deleted) and photos left on a row
-- that was already cleaned.
create or replace function public.student_work_to_delete()
returns table (id uuid, user_id uuid)
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  (select m.id, m.user_id from public.marking_submissions m
   where (m.photos_deleted_at is null
          and (m.expires_at <= now() or m.status = 'done' or (m.status in ('uploading', 'failed') and m.updated_at < now() - interval '1 day')))
      or (m.photos_deleted_at is not null and exists (
            select 1 from storage.objects o
            where o.bucket_id = 'student-work' and o.name like m.user_id::text || '/' || m.id::text || '/%'))
   order by m.expires_at limit 200)
  union
  (with o as materialized (
     select distinct split_part(name, '/', 1) as u, split_part(name, '/', 2) as s
     from storage.objects
     where bucket_id = 'student-work'
       and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/')
   select o.s::uuid, o.u::uuid from o
   where not exists (select 1 from public.marking_submissions m where m.id::text = o.s)
   limit 200)
$$;

-- Photos can only be added to an open submission of this account, within its week, one file per page of the
-- submission, and an account never holds more than 120 photos.
drop policy if exists "student-work own insert" on storage.objects;
create policy "student-work own insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'student-work' and (storage.foldername(name))[1] = auth.uid()::text
    and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/([1-9]|1[0-2])\.(jpg|png|webp)$'
    and exists (select 1 from public.marking_submissions m
                where m.id::text = (storage.foldername(name))[2] and m.user_id = auth.uid() and m.status = 'uploading'
                  and m.photos_deleted_at is null and m.expires_at > now()
                  and ((regexp_match(name, '/([0-9]+)\.[a-z]+$'))[1])::int <= m.page_count)
    and (select count(*) from storage.objects o
         where o.bucket_id = 'student-work' and (storage.foldername(o.name))[1] = auth.uid()::text) < 120);

-- Logos and watermarks: at most 30 files per account.
drop policy if exists "user-assets own insert" on storage.objects;
create policy "user-assets own insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'user-assets' and (storage.foldername(name))[1] = auth.uid()::text
              and public.has_entitlement(auth.uid(), 'pdf.custom_branding')
              and (select count(*) from storage.objects o
                   where o.bucket_id = 'user-assets' and (storage.foldername(o.name))[1] = auth.uid()::text) < 30);

-- ---------------------------------------------------------------- mark scheme leaks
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
    left join public.questions q on q.id = x.qid and q.status = 'approved'
    left join public.ai_generated_questions aq on aq.id = x.aid and aq.user_id = auth.uid()), '[]'::jsonb);
end
$function$;

create or replace function public.ai_source_question(p_question uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v        jsonb;
  v_text   text;
  v_image  boolean;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if not (public.is_staff() or public.has_entitlement(auth.uid(), 'ai.generate') or public.has_entitlement(auth.uid(), 'ai.answers')) then
    raise exception 'this is a premium feature' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'question_id', q.id, 'total_marks', q.total_marks, 'number', q.question_number,
    'subject', su.name, 'syllabus_code', sy.code, 'qualification', qu.name, 'board', eb.short_name,
    'stem', public.content_text(q.stem),
    'stem_content', q.stem,
    'parts', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'label', p.display_label, 'depth', p.depth,
                                          'marks', p.marks, 'text', public.content_text(p.content),
                                          'content', p.content)
                       order by p.sort_order)
      from public.question_parts p where p.question_id = q.id), '[]'::jsonb),
    -- the board's mark scheme goes to people entitled to answers or mark schemes (and staff), not to every AI feature
    'mark_scheme', case when public.is_staff() or public.has_entitlement(auth.uid(), 'ai.answers')
                             or public.has_entitlement(auth.uid(), 'ai.mark_schemes') then coalesce((
      select jsonb_agg(jsonb_build_object('part_id', m.part_id, 'marks', m.marks, 'text', public.content_text(m.content),
                                          'content', m.content, 'guidance', m.guidance)
                       order by m.page_number nulls last, m.created_at)
      from public.mark_schemes m where m.question_id = q.id and m.status = 'approved'), '[]'::jsonb) else '[]'::jsonb end)
  into v
  from public.questions q
  join public.syllabus_versions sv on sv.id = q.syllabus_version_id
  join public.syllabuses sy on sy.id = sv.syllabus_id
  join public.subjects su on su.id = sy.subject_id
  join public.qualifications qu on qu.id = sy.qualification_id
  join public.exam_boards eb on eb.id = sy.board_id
  where q.id = p_question and q.status = 'approved';

  if v is null then
    raise exception 'question not found' using errcode = 'P0002';
  end if;

  -- Extracted text has no pictures. Anything that points at a figure cannot be solved or remade from text alone.
  v_text := lower(coalesce(v ->> 'stem', '') || ' ' ||
                  (select coalesce(string_agg(x ->> 'text', ' '), '') from jsonb_array_elements(v -> 'parts') x));
  v_image := exists (select 1 from public.question_assets a where a.question_id = p_question and a.kind <> 'page_crop')
          or jsonb_path_exists(v -> 'stem_content', '$.blocks[*] ? (@.type == "image")')
          or exists (select 1 from jsonb_array_elements(v -> 'parts') x
                     where jsonb_path_exists(x -> 'content', '$.blocks[*] ? (@.type == "image")'));
  return v || jsonb_build_object('has_figure',
    v_image or v_text ~ 'diagram|fig\.|figure|graph|shown|sketch|photograph|not to scale|axes|grid|circuit|table|chart|shaded|curve|histogram|map');
end
$function$;

-- ---------------------------------------------------------------- size limits in ordinary tables
create or replace function public.generated_papers_limits()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if length(new.title) > 300 or length(coalesce(new.request, '{}'::jsonb)::text) > 100000
     or length(coalesce(new.instructions, 'null'::jsonb)::text) > 100000
     or length(coalesce(new.shortfall, 'null'::jsonb)::text) > 100000 then
    raise exception 'that paper is too big' using errcode = '22023';
  end if;
  if tg_op = 'INSERT' and (select count(*) from public.generated_papers g where g.user_id = new.user_id) >= 1000 then
    raise exception 'you have reached the limit of 1000 saved papers' using errcode = '53400';
  end if;
  return new;
end
$function$;
drop trigger if exists generated_papers_limits on public.generated_papers;
create trigger generated_papers_limits before insert or update on public.generated_papers
  for each row execute function public.generated_papers_limits();

-- checked for new and changed rows only (older rows are left alone)
alter table public.profiles drop constraint if exists profiles_text_size;
alter table public.profiles add constraint profiles_text_size
  check (char_length(display_name) <= 200 and char_length(institution) <= 300) not valid;

-- ---------------------------------------------------------------- who may call what
do $$
declare f text;
begin
  foreach f in array array['ai_request_count(jsonb)', 'ai_calls_today_user(uuid)',
    'ai_solution_signature(text, uuid, text, uuid, jsonb)', 'generated_papers_limits()', 'marking_submissions_guard()'] loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  revoke all on function public.student_work_to_delete() from public, anon, authenticated;
  grant execute on function public.student_work_to_delete() to service_role;
  foreach f in array array['ai_begin_request(uuid, text, jsonb)', 'ai_finish_request(uuid, boolean, text, text, int, int, int, text)',
    'ai_save_solution(uuid, text, jsonb, uuid)', 'ai_save_questions(uuid, jsonb)', 'ai_source_question(uuid)', 'marking_source(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- ================================================================= NOTES FOR THE LEAD (not executed)
-- Roll-out of the solution signature (nothing breaks while any step is missing; protection starts at step 3):
--   1. Deploy the web app change that signs solutions (it only signs when AI_SIGNING_SECRET is set).
--   2. Apply this migration.
--   3. Pick a random secret of 32+ characters, set it in Vercel as AI_SIGNING_SECRET (server only, never NEXT_PUBLIC)
--      and in the database, as admin in the SQL editor:
--        insert into public.app_settings (key, value, is_public)
--        values ('ai.signing_secret', to_jsonb('<the same secret>'::text), false)
--        on conflict (key) do update set value = excluded.value;
--      then redeploy. From then on ai_save_solution refuses unsigned or wrongly signed text (error 28000).
--   4. Solutions cached before step 3 cannot be told apart from invented ones. To start from a clean cache:
--        delete from public.ai_solutions where created_by is distinct from <the admin's user id>;
--      (they are rebuilt on demand, one AI call each).
-- Cleanup job: student_work_to_delete() now also lists photo folders whose submission row was deleted; the edge function
-- needs no change (it lists the folder, removes the files, and its update of the missing row simply matches nothing).
