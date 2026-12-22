-- Question reports ("report a problem") and a review queue that works with thousands of waiting questions.
--  1. question_reports: people report a past-paper or their own AI-made question. RLS: you insert and see only your own,
--     staff read and update (status columns only). Staff screens use reports_queue(), which never returns who reported.
--  2. report_question(): the insert function with the limits (one open report per person per question, 40 a day).
--     The same limits sit in a BEFORE INSERT trigger, so a direct table insert cannot get around them.
--  3. Automatic rule: a past-paper question with open reports from 2 different people goes approved -> needs_review.
--     It never deletes anything and never touches AI-made questions. Approving or rejecting it closes its reports.
--  4. Staff actions: reports_resolve (send to review / dismiss / resolved), question_fix_marks (part marks, audited by the
--     existing audit triggers on question_parts and questions).
--  5. Review queue at scale: review_facets / review_list (filters by board, subject, paper, reason; counts; paging),
--     review_apply (bulk approve / reject exactly the filtered set, the caller must say how many) and review_batches +
--     review_undo (restore point for the last 10 bulk actions).

-- ---------------------------------------------------------------- reports
create table public.question_reports (
  id             uuid primary key default gen_random_uuid(),
  reporter_id    uuid not null references auth.users (id) on delete cascade,
  kind           text not null check (kind in ('past', 'ai')),
  question_id    uuid references public.questions (id) on delete cascade,
  -- an AI question belongs to one person; if they delete it the report stays (its shared copy, if any, is all that is left)
  ai_question_id uuid references public.ai_generated_questions (id) on delete set null,
  reasons        text[] not null,
  note           text check (note is null or length(note) <= 500),
  -- a copy of an AI question's text, only when the reporter ticked "share this question with the team"
  shared_text    text check (shared_text is null or length(shared_text) <= 6000),
  status         text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  resolution     text check (resolution in ('sent_to_review', 'marks_fixed', 'fixed', 'dismissed', 'reviewed')),
  resolved_by    uuid references auth.users (id) on delete set null,
  resolved_at    timestamptz,
  created_at     timestamptz not null default now(),
  constraint question_reports_target check (
    (kind = 'past' and question_id is not null and ai_question_id is null) or (kind = 'ai' and question_id is null)),
  constraint question_reports_reasons check (
    cardinality(reasons) between 1 and 7
    and reasons <@ array['wrong_marks', 'picture_cut_off', 'wrong_mark_scheme', 'wrong_topic', 'text_unreadable', 'ai_answer_wrong', 'other']::text[]),
  constraint question_reports_shared_ai_only check (shared_text is null or kind = 'ai'),
  constraint question_reports_resolved check ((status = 'open') = (resolved_at is null))
);
create unique index question_reports_one_open_past on public.question_reports (reporter_id, question_id)
  where status = 'open' and question_id is not null;
create unique index question_reports_one_open_ai on public.question_reports (reporter_id, ai_question_id)
  where status = 'open' and ai_question_id is not null;
create index question_reports_question_idx on public.question_reports (question_id, status);
create index question_reports_open_idx on public.question_reports (created_at desc) where status = 'open';
create index question_reports_reporter_idx on public.question_reports (reporter_id, created_at desc);
create index question_reports_ai_idx on public.question_reports (ai_question_id) where ai_question_id is not null;
create index question_reports_resolved_by_idx on public.question_reports (resolved_by) where resolved_by is not null;

alter table public.question_reports enable row level security;
create policy own_read on public.question_reports for select to authenticated using (reporter_id = auth.uid());
create policy staff_read on public.question_reports for select to authenticated using (public.is_staff());
create policy own_insert on public.question_reports for insert to authenticated
  with check (reporter_id = auth.uid() and status = 'open' and resolution is null and shared_text is null);
create policy staff_update on public.question_reports for update to authenticated
  using (public.is_staff(array['reviewer', 'content_editor']::public.staff_role[]))
  with check (public.is_staff(array['reviewer', 'content_editor']::public.staff_role[]));

-- Limits and clean values on insert; only the status columns can change afterwards.
create or replace function public.question_reports_guard()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if tg_op = 'INSERT' then
    new.status := 'open'; new.resolution := null; new.resolved_by := null; new.resolved_at := null; new.created_at := now();
    new.note := nullif(btrim(coalesce(new.note, '')), '');
    perform pg_advisory_xact_lock(hashtextextended('report:' || new.reporter_id::text, 0));
    if (select count(*) from public.question_reports r
        where r.reporter_id = new.reporter_id and r.created_at > now() - interval '1 day') >= 40 then
      raise exception 'you can send 40 reports a day' using errcode = '53400';
    end if;
    if new.kind = 'past' then
      if not exists (select 1 from public.questions q where q.id = new.question_id and q.status in ('approved', 'needs_review')) then
        raise exception 'question not found' using errcode = 'P0002';
      end if;
    else
      if new.ai_question_id is null or not exists (
           select 1 from public.ai_generated_questions a where a.id = new.ai_question_id and a.user_id = new.reporter_id) then
        raise exception 'question not found' using errcode = 'P0002';
      end if;
    end if;
  else
    new.id := old.id; new.reporter_id := old.reporter_id; new.kind := old.kind; new.question_id := old.question_id;
    new.ai_question_id := old.ai_question_id; new.reasons := old.reasons; new.note := old.note;
    new.shared_text := old.shared_text; new.created_at := old.created_at;
    if new.status = 'open' then
      new.resolution := null; new.resolved_by := null; new.resolved_at := null;
    else
      new.resolved_by := coalesce(auth.uid(), old.resolved_by);
      new.resolved_at := coalesce(old.resolved_at, now());
      if new.resolution is null then
        new.resolution := case new.status when 'dismissed' then 'dismissed' else 'fixed' end;
      end if;
    end if;
  end if;
  return new;
end
$function$;
create trigger question_reports_guard before insert or update on public.question_reports
  for each row execute function public.question_reports_guard();

-- The automatic rule: two different people with open reports on an approved past-paper question.
create or replace function public.question_reports_auto_review()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_people  int;
  v_reasons text;
begin
  if new.kind <> 'past' or new.question_id is null then return null; end if;
  select count(distinct r.reporter_id) into v_people
  from public.question_reports r where r.question_id = new.question_id and r.status = 'open';
  if v_people < 2 then return null; end if;
  update public.questions set status = 'needs_review' where id = new.question_id and status = 'approved';
  if found and not exists (select 1 from public.review_items i
                           where i.entity_type = 'question' and i.entity_id = new.question_id
                             and i.reason = 'user_reports' and i.status = 'open') then
    select string_agg(distinct replace(x, '_', ' '), ', ') into v_reasons
    from public.question_reports r, unnest(r.reasons) x where r.question_id = new.question_id and r.status = 'open';
    insert into public.review_items (entity_type, entity_id, reason, details)
    values ('question', new.question_id, 'user_reports', jsonb_build_object('people', v_people, 'reported', v_reasons));
  end if;
  return null;
end
$function$;
create trigger question_reports_auto_review after insert on public.question_reports
  for each row execute function public.question_reports_auto_review();

-- A reviewer deciding on a flagged question (approve again, or reject) means somebody looked at it: close its open reports.
create or replace function public.questions_close_reports()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  update public.question_reports set status = 'resolved', resolution = 'reviewed'
  where question_id = new.id and status = 'open';
  return null;
end
$function$;
create trigger questions_close_reports after update of status on public.questions
  for each row when (old.status = 'needs_review' and new.status in ('approved', 'rejected'))
  execute function public.questions_close_reports();

-- ---------------------------------------------------------------- sending a report
create or replace function public.report_question(
  p_question uuid, p_ai_question uuid, p_reasons text[], p_note text default null, p_share boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid  uuid := auth.uid();
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_text text;
  v_ai   public.ai_generated_questions;
  v_id   uuid;
begin
  if v_uid is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if num_nonnulls(p_question, p_ai_question) <> 1 then raise exception 'say which question' using errcode = '22023'; end if;
  if p_reasons is null or cardinality(p_reasons) not between 1 and 7
     or not (p_reasons <@ array['wrong_marks', 'picture_cut_off', 'wrong_mark_scheme', 'wrong_topic', 'text_unreadable', 'ai_answer_wrong', 'other']::text[]) then
    raise exception 'pick what is wrong' using errcode = '22023';
  end if;
  if length(coalesce(v_note, '')) > 500 then raise exception 'the note is too long' using errcode = '22023'; end if;

  if p_question is not null then
    if exists (select 1 from public.question_reports r where r.reporter_id = v_uid and r.question_id = p_question and r.status = 'open') then
      raise exception 'you already reported this question' using errcode = '23505';
    end if;
    insert into public.question_reports (reporter_id, kind, question_id, reasons, note)
    values (v_uid, 'past', p_question, p_reasons, v_note) returning id into v_id;
  else
    select * into v_ai from public.ai_generated_questions where id = p_ai_question and user_id = v_uid;
    if not found then raise exception 'question not found' using errcode = 'P0002'; end if;
    if exists (select 1 from public.question_reports r where r.reporter_id = v_uid and r.ai_question_id = p_ai_question and r.status = 'open') then
      raise exception 'you already reported this question' using errcode = '23505';
    end if;
    if coalesce(p_share, false) then
      -- built here from the saved question, never taken from the browser
      v_text := left(concat_ws(E'\n',
        v_ai.content ->> 'stem',
        (select string_agg(concat('(', coalesce(e ->> 'label', '?'), ') ', coalesce(e ->> 'text', ''), ' [', coalesce(e ->> 'marks', '?'), ']'), E'\n' order by ord)
           from jsonb_array_elements(case when jsonb_typeof(v_ai.content -> 'parts') = 'array' then v_ai.content -> 'parts' else '[]'::jsonb end) with ordinality t(e, ord)),
        case when jsonb_typeof(v_ai.answers -> 'entries') = 'array' then
          (select 'answer: ' || string_agg(concat(coalesce('(' || (e ->> 'part') || ') ', ''), coalesce(e ->> 'text', '')), E'\n' order by ord)
             from jsonb_array_elements(v_ai.answers -> 'entries') with ordinality t(e, ord)) end,
        case when jsonb_typeof(v_ai.mark_scheme -> 'entries') = 'array' then
          (select 'mark scheme: ' || string_agg(concat(coalesce('(' || (e ->> 'part') || ') ', ''), coalesce(e ->> 'text', ''), ' [', coalesce(e ->> 'marks', '?'), ']'), E'\n' order by ord)
             from jsonb_array_elements(v_ai.mark_scheme -> 'entries') with ordinality t(e, ord)) end), 6000);
    end if;
    insert into public.question_reports (reporter_id, kind, ai_question_id, reasons, note, shared_text)
    values (v_uid, 'ai', p_ai_question, p_reasons, v_note, v_text) returning id into v_id;
  end if;
  return jsonb_build_object('id', v_id);
end
$function$;

-- ---------------------------------------------------------------- staff: the reports queue
-- Open reports grouped by past-paper question, plus AI-question reports one by one. Nobody's id or name comes out:
-- only how many different people reported. An AI question's text is there only when its owner chose to share it.
create or replace function public.reports_queue(p_limit int default 20, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_limit int := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_off   int := greatest(coalesce(p_offset, 0), 0);
  v_q     jsonb;
  v_ai    jsonb;
begin
  if not public.is_staff() then raise exception 'staff only' using errcode = '42501'; end if;

  select coalesce(jsonb_agg(s.x order by s.ord), '[]'::jsonb) into v_q from (
    select g.ord, jsonb_build_object(
      'question_id', q.id, 'number', q.question_number, 'marks', q.total_marks, 'status', q.status,
      'people', g.people, 'reports', g.n, 'last_at', g.last_at,
      'reasons', (select coalesce(jsonb_object_agg(z.r, z.c), '{}'::jsonb)
                  from (select u as r, count(*) c from public.question_reports rr, unnest(rr.reasons) u
                        where rr.question_id = q.id and rr.status = 'open' group by u) z),
      'notes', (select coalesce(jsonb_agg(n.note), '[]'::jsonb)
                from (select rr.note from public.question_reports rr
                      where rr.question_id = q.id and rr.status = 'open' and rr.note is not null
                      order by rr.created_at desc limit 5) n),
      'paper', concat_ws(' ', sy.code, es.series, es.year::text, 'paper', ep.paper_number || coalesce('/' || ep.variant, '')),
      'subject', su.name, 'board', coalesce(eb.short_name, eb.name),
      'assets', (select coalesce(jsonb_agg(jsonb_build_object('kind', a.kind::text, 'path', a.storage_path, 'mime', a.mime_type) order by a.created_at), '[]'::jsonb)
                 from public.question_assets a where a.question_id = q.id),
      'parts', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'label', p.display_label, 'marks', p.marks) order by p.sort_order), '[]'::jsonb)
                from public.question_parts p where p.question_id = q.id and p.marks is not null)) as x
    from (select r.question_id, count(*) n, count(distinct r.reporter_id) people, max(r.created_at) last_at,
                 row_number() over (order by count(distinct r.reporter_id) desc, max(r.created_at) desc) ord
          from public.question_reports r where r.status = 'open' and r.kind = 'past' group by r.question_id) g
    join public.questions q on q.id = g.question_id
    join public.syllabus_versions sv on sv.id = q.syllabus_version_id
    join public.syllabuses sy on sy.id = sv.syllabus_id
    join public.subjects su on su.id = sy.subject_id
    join public.exam_boards eb on eb.id = sy.board_id
    left join public.exam_papers ep on ep.id = q.exam_paper_id
    left join public.exam_sessions es on es.id = ep.session_id
    where g.ord > v_off and g.ord <= v_off + v_limit
  ) s;

  select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'reasons', r.reasons, 'note', r.note,
                                               'shared_text', r.shared_text, 'at', r.created_at) order by r.created_at desc), '[]'::jsonb)
  into v_ai from (select * from public.question_reports where status = 'open' and kind = 'ai' order by created_at desc limit 50) r;

  return jsonb_build_object(
    'questions', v_q, 'ai', v_ai,
    'total_questions', (select count(distinct question_id) from public.question_reports where status = 'open' and kind = 'past'),
    'total_ai', (select count(*) from public.question_reports where status = 'open' and kind = 'ai'));
end
$function$;

-- One click on a group: send the question to review, dismiss the reports, or mark them resolved.
create or replace function public.reports_resolve(p_question uuid, p_report uuid, p_action text)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_n int;
begin
  if not public.is_staff(array['reviewer', 'content_editor']::public.staff_role[]) then
    raise exception 'staff only' using errcode = '42501';
  end if;
  if num_nonnulls(p_question, p_report) <> 1 then raise exception 'say which reports' using errcode = '22023'; end if;
  if p_action not in ('send_to_review', 'dismiss', 'resolved') then raise exception 'unknown action' using errcode = '22023'; end if;
  if p_action = 'send_to_review' and p_question is null then
    raise exception 'only past-paper questions can be sent to review' using errcode = '22023';
  end if;

  if p_action = 'send_to_review' then
    update public.questions set status = 'needs_review' where id = p_question and status = 'approved';
    if exists (select 1 from public.questions where id = p_question and status = 'needs_review')
       and not exists (select 1 from public.review_items i where i.entity_type = 'question' and i.entity_id = p_question
                       and i.reason = 'user_reports' and i.status = 'open') then
      insert into public.review_items (entity_type, entity_id, reason, details)
      select 'question', p_question, 'user_reports',
             jsonb_build_object('people', count(distinct r.reporter_id), 'reported', 'sent by staff')
      from public.question_reports r where r.question_id = p_question and r.status = 'open';
    end if;
  end if;

  update public.question_reports r set
    status = case p_action when 'dismiss' then 'dismissed' else 'resolved' end,
    resolution = case p_action when 'send_to_review' then 'sent_to_review' when 'dismiss' then 'dismissed' else 'fixed' end
  where r.status = 'open' and (r.question_id = p_question or r.id = p_report);
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'no open reports there' using errcode = 'P0002'; end if;
  return jsonb_build_object('closed', v_n);
end
$function$;

-- Fix the marks of a question: sets the marks of its parts (the audit triggers on question_parts and questions record
-- who changed what, before and after). The question's total follows by itself. p_resolve also closes its open reports.
create or replace function public.question_fix_marks(p_question uuid, p_parts jsonb, p_resolve boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_it    jsonb;
  v_total int;
begin
  if not public.is_staff(array['reviewer', 'content_editor']::public.staff_role[]) then
    raise exception 'staff only' using errcode = '42501';
  end if;
  if jsonb_typeof(p_parts) is distinct from 'array' or jsonb_array_length(p_parts) not between 1 and 60 then
    raise exception 'send the marks of 1 to 60 parts' using errcode = '22023';
  end if;
  if not exists (select 1 from public.questions q where q.id = p_question) then
    raise exception 'question not found' using errcode = 'P0002';
  end if;
  for v_it in select * from jsonb_array_elements(p_parts) loop
    if jsonb_typeof(v_it -> 'marks') is distinct from 'number' or (v_it ->> 'marks')::numeric <> trunc((v_it ->> 'marks')::numeric)
       or (v_it ->> 'marks')::numeric not between 0 and 100 then
      raise exception 'marks must be whole numbers from 0 to 100' using errcode = '22023';
    end if;
    update public.question_parts set marks = (v_it ->> 'marks')::int
    where id = (v_it ->> 'id')::uuid and question_id = p_question and marks is not null;
    if not found then raise exception 'that part is not markable' using errcode = 'P0002'; end if;
  end loop;
  select coalesce(sum(marks), 0)::int into v_total from public.question_parts where question_id = p_question;
  if v_total not between 1 and 100 then
    raise exception 'the question must be worth 1 to 100 marks' using errcode = '22023';
  end if;
  if p_resolve then
    update public.question_reports set status = 'resolved', resolution = 'marks_fixed'
    where question_id = p_question and status = 'open';
  end if;
  return jsonb_build_object('total', (select total_marks from public.questions where id = p_question));
end
$function$;

-- ---------------------------------------------------------------- review queue at scale
create index if not exists questions_review_idx on public.questions (exam_paper_id, sort_order) where status = 'needs_review';
create index if not exists question_assets_question_idx on public.question_assets (question_id);

-- The waiting questions that match the filter. p_reason: null = any, 'none' = no open flag, else that flag's name.
create or replace function public.review_base(p_board uuid, p_subject uuid, p_paper uuid, p_reason text)
returns table (id uuid, board_id uuid, subject_id uuid, paper_id uuid)
language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select q.id, sy.board_id, sy.subject_id, q.exam_paper_id
  from public.questions q
  join public.syllabus_versions sv on sv.id = q.syllabus_version_id
  join public.syllabuses sy on sy.id = sv.syllabus_id
  where q.status = 'needs_review' and public.is_staff()
    and (p_board is null or sy.board_id = p_board)
    and (p_subject is null or sy.subject_id = p_subject)
    and (p_paper is null or q.exam_paper_id = p_paper)
    and (p_reason is null or p_reason = ''
         or case when p_reason = 'none'
              then not exists (select 1 from public.review_items i where i.entity_type = 'question' and i.entity_id = q.id and i.status = 'open')
              else exists (select 1 from public.review_items i where i.entity_type = 'question' and i.entity_id = q.id and i.status = 'open' and i.reason = p_reason)
            end)
$$;

-- Can this question be approved right now? licence cleared and a picture to print.
create or replace function public.review_approvable(p_question uuid)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp'
as $$
  select exists (select 1 from public.questions q where q.id = p_question
                   and q.licence_status::text in ('permitted', 'licensed', 'owner_authorised'))
     and exists (select 1 from public.question_assets a where a.question_id = p_question and a.kind::text = 'page_crop')
$$;

-- Counts for the filter chips. Each list counts under the other three filters, so a number is what you get on picking it.
create or replace function public.review_facets(p_board uuid default null, p_subject uuid default null, p_paper uuid default null, p_reason text default null)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if not public.is_staff() then raise exception 'staff only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'total', (select count(*) from public.review_base(p_board, p_subject, p_paper, p_reason)),
    'approvable', (select count(*) from public.review_base(p_board, p_subject, p_paper, p_reason) b where public.review_approvable(b.id)),
    'boards', (select coalesce(jsonb_agg(jsonb_build_object('id', eb.id, 'name', coalesce(eb.short_name, eb.name), 'n', x.n) order by x.n desc, eb.name), '[]'::jsonb)
               from (select b.board_id, count(*) n from public.review_base(null, p_subject, p_paper, p_reason) b group by 1) x
               join public.exam_boards eb on eb.id = x.board_id),
    'subjects', (select coalesce(jsonb_agg(jsonb_build_object('id', su.id, 'name', su.name, 'n', x.n) order by x.n desc, su.name), '[]'::jsonb)
                 from (select b.subject_id, count(*) n from public.review_base(p_board, null, p_paper, p_reason) b group by 1) x
                 join public.subjects su on su.id = x.subject_id),
    'papers', (select coalesce(jsonb_agg(jsonb_build_object('id', y.id, 'label', y.label, 'n', y.n) order by y.year desc, y.label), '[]'::jsonb)
               from (select ep.id, es.year, x.n,
                            concat_ws(' ', sy.code, es.series, es.year::text, 'paper', ep.paper_number || coalesce('/' || ep.variant, '')) label
                     from (select b.paper_id, count(*) n from public.review_base(p_board, p_subject, null, p_reason) b
                           where b.paper_id is not null group by 1 order by 2 desc limit 400) x
                     join public.exam_papers ep on ep.id = x.paper_id
                     join public.exam_sessions es on es.id = ep.session_id
                     join public.syllabus_versions sv on sv.id = ep.syllabus_version_id
                     join public.syllabuses sy on sy.id = sv.syllabus_id) y),
    'reasons', (select coalesce(jsonb_agg(jsonb_build_object('reason', z.reason, 'n', z.n) order by z.n desc, z.reason), '[]'::jsonb)
                from (select i.reason, count(distinct i.entity_id) n
                      from public.review_items i
                      where i.entity_type = 'question' and i.status = 'open'
                        and i.entity_id in (select b.id from public.review_base(p_board, p_subject, p_paper, null) b)
                      group by i.reason
                      union all
                      select 'none', count(*) from public.review_base(p_board, p_subject, p_paper, 'none')
                      having count(*) > 0) z));
end
$function$;

-- One page of waiting questions in reading order (newest paper first, then question order), with what a reviewer needs.
create or replace function public.review_list(
  p_board uuid default null, p_subject uuid default null, p_paper uuid default null, p_reason text default null,
  p_limit int default 20, p_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_limit int := least(greatest(coalesce(p_limit, 20), 1), 50);
  v_off   int := greatest(coalesce(p_offset, 0), 0);
begin
  if not public.is_staff() then raise exception 'staff only' using errcode = '42501'; end if;
  return jsonb_build_object(
    'total', (select count(*) from public.review_base(p_board, p_subject, p_paper, p_reason)),
    'items', (select coalesce(jsonb_agg(s.item order by s.ord), '[]'::jsonb) from (
      select t.ord, jsonb_build_object(
        'id', q.id, 'number', q.question_number, 'marks', q.total_marks, 'licence', q.licence_status::text,
        'confidence', q.extraction_confidence, 'paper_id', q.exam_paper_id,
        'paper', concat_ws(' ', sy.code, es.series, es.year::text, 'paper', ep.paper_number || coalesce('/' || ep.variant, '')),
        'syllabus', concat_ws(' · ', sy.code, sy.title), 'subject', su.name, 'board', coalesce(eb.short_name, eb.name),
        'file', d.file_name,
        'approvable', public.review_approvable(q.id),
        'reasons', (select coalesce(jsonb_agg(jsonb_build_object('reason', i.reason, 'confidence', i.confidence, 'details', i.details) order by i.created_at), '[]'::jsonb)
                    from public.review_items i where i.entity_type = 'question' and i.entity_id = q.id and i.status = 'open'),
        'assets', (select coalesce(jsonb_agg(jsonb_build_object('kind', a.kind::text, 'path', a.storage_path, 'mime', a.mime_type) order by a.created_at), '[]'::jsonb)
                   from public.question_assets a where a.question_id = q.id),
        'parts', (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'label', p.display_label, 'marks', p.marks) order by p.sort_order), '[]'::jsonb)
                  from public.question_parts p where p.question_id = q.id and p.marks is not null),
        'reporters', (select count(distinct r.reporter_id) from public.question_reports r where r.question_id = q.id and r.status = 'open')) item
      from (select b.id, row_number() over (order by es2.year desc nulls last, ep2.paper_number nulls last, ep2.variant nulls first,
                                              q2.sort_order, q2.question_number, q2.id) ord
            from public.review_base(p_board, p_subject, p_paper, p_reason) b
            join public.questions q2 on q2.id = b.id
            left join public.exam_papers ep2 on ep2.id = q2.exam_paper_id
            left join public.exam_sessions es2 on es2.id = ep2.session_id) t
      join public.questions q on q.id = t.id
      join public.syllabus_versions sv on sv.id = q.syllabus_version_id
      join public.syllabuses sy on sy.id = sv.syllabus_id
      join public.subjects su on su.id = sy.subject_id
      join public.exam_boards eb on eb.id = sy.board_id
      left join public.exam_papers ep on ep.id = q.exam_paper_id
      left join public.exam_sessions es on es.id = ep.session_id
      left join public.source_documents d on d.id = q.source_document_id
      where t.ord > v_off and t.ord <= v_off + v_limit) s));
end
$function$;

-- Restore points: every bulk approve / reject writes the question ids it changed.
create table public.review_batches (
  id           uuid primary key default gen_random_uuid(),
  actor_id     uuid references auth.users (id) on delete set null,
  action       text not null check (action in ('approve', 'reject')),
  label        text not null default '' check (length(label) <= 300),
  question_ids uuid[] not null,
  question_count int generated always as (cardinality(question_ids)) stored,
  item_ids     uuid[] not null default '{}',
  undone_at    timestamptz,
  undone_by    uuid references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);
create index review_batches_created_idx on public.review_batches (created_at desc);
create index review_batches_actor_idx on public.review_batches (actor_id);
create index review_batches_undone_by_idx on public.review_batches (undone_by) where undone_by is not null;
alter table public.review_batches enable row level security;
create policy staff_read on public.review_batches for select to authenticated using (public.is_staff());
-- no insert / update / delete policy: only review_apply and review_undo write here

-- Bulk approve or reject exactly the questions that match the filter. p_expected is the number the person saw (and, past
-- 100, typed): if the list moved in the meantime nothing changes. Approve skips what cannot be approved (licence, no picture).
create or replace function public.review_apply(
  p_action text, p_board uuid, p_subject uuid, p_paper uuid, p_reason text, p_expected int, p_label text default '')
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_ids     uuid[];
  v_changed uuid[];
  v_items   uuid[];
  v_batch   uuid;
  v_now     timestamptz := now();
begin
  if auth.uid() is null or not public.is_staff(array['reviewer', 'content_editor']::public.staff_role[]) then
    raise exception 'staff only' using errcode = '42501';
  end if;
  if p_action not in ('approve', 'reject') then raise exception 'unknown action' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('review_apply', 0));

  select coalesce(array_agg(b.id), '{}') into v_ids
  from public.review_base(p_board, p_subject, p_paper, p_reason) b
  where p_action = 'reject' or public.review_approvable(b.id);
  if p_expected is null or cardinality(v_ids) <> p_expected then
    raise exception 'the list changed: it now has % questions', cardinality(v_ids) using errcode = 'RVCNT';
  end if;
  if cardinality(v_ids) = 0 then raise exception 'nothing to change' using errcode = '22023'; end if;
  if cardinality(v_ids) > 5000 then raise exception 'too many at once: narrow the filter' using errcode = '22023'; end if;

  with u as (
    update public.questions q set
      status = case p_action when 'approve' then 'approved'::public.question_status else 'rejected'::public.question_status end,
      verified_at = case p_action when 'approve' then v_now end,
      verified_by = case p_action when 'approve' then auth.uid() end
    where q.id = any (v_ids) and q.status = 'needs_review'
    returning q.id)
  select coalesce(array_agg(id), '{}') into v_changed from u;

  with r as (
    update public.review_items i set status = 'resolved', resolved_by = auth.uid(), resolved_at = v_now
    where i.entity_type = 'question' and i.entity_id = any (v_changed) and i.status = 'open'
    returning i.id)
  select coalesce(array_agg(id), '{}') into v_items from r;

  insert into public.review_batches (actor_id, action, label, question_ids, item_ids)
  values (auth.uid(), p_action, left(coalesce(p_label, ''), 300), v_changed, v_items) returning id into v_batch;
  return jsonb_build_object('batch_id', v_batch, 'changed', cardinality(v_changed));
end
$function$;

-- Undo one of the last 10 batches: what it changed (and is still in the state it left it) goes back to the queue, with
-- its flags reopened.
create or replace function public.review_undo(p_batch uuid)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_b        public.review_batches;
  v_restored uuid[];
begin
  if auth.uid() is null or not public.is_staff(array['reviewer', 'content_editor']::public.staff_role[]) then
    raise exception 'staff only' using errcode = '42501';
  end if;
  select * into v_b from public.review_batches where id = p_batch for update;
  if not found or p_batch not in (select id from public.review_batches order by created_at desc limit 10) then
    raise exception 'that batch is too old or gone' using errcode = 'P0002';
  end if;
  if v_b.undone_at is not null then raise exception 'that batch was already undone' using errcode = '22023'; end if;

  with u as (
    update public.questions q set status = 'needs_review', verified_at = null, verified_by = null
    where q.id = any (v_b.question_ids)
      and q.status = case v_b.action when 'approve' then 'approved'::public.question_status else 'rejected'::public.question_status end
    returning q.id)
  select coalesce(array_agg(id), '{}') into v_restored from u;

  update public.review_items i set status = 'open', resolved_by = null, resolved_at = null
  where i.id = any (v_b.item_ids) and i.entity_id = any (v_restored) and i.status = 'resolved';

  update public.review_batches set undone_at = now(), undone_by = auth.uid() where id = p_batch;
  return jsonb_build_object('restored', cardinality(v_restored), 'skipped', cardinality(v_b.question_ids) - cardinality(v_restored));
end
$function$;

-- ---------------------------------------------------------------- who may call what
do $$
declare f text;
begin
  foreach f in array array[
    'report_question(uuid, uuid, text[], text, boolean)', 'reports_queue(int, int)', 'reports_resolve(uuid, uuid, text)',
    'question_fix_marks(uuid, jsonb, boolean)', 'review_base(uuid, uuid, uuid, text)', 'review_approvable(uuid)',
    'review_facets(uuid, uuid, uuid, text)', 'review_list(uuid, uuid, uuid, text, int, int)',
    'review_apply(text, uuid, uuid, uuid, text, int, text)', 'review_undo(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
  -- trigger functions are not callable from the API
  revoke all on function public.question_reports_guard() from public, anon, authenticated;
  revoke all on function public.question_reports_auto_review() from public, anon, authenticated;
  revoke all on function public.questions_close_reports() from public, anon, authenticated;
end $$;
