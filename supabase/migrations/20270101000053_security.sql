-- NOT APPLIED YET: for the lead to check and run. The site works the same with and without it.
-- Undo: supabase/undo/20270101000053_security.sql. Tests: supabase/tests/21_security.sql.
--
-- Found on 1 January 2027 by attacking the live API as a visitor and as a free student.
--  1. Room. The free database takes nothing more at 500 MB (333 used). One free account could fill the rest in minutes:
--     engine_version and section_label had no length, a paper no highest number of questions, and asking for premium and
--     cancelling it no limit (each round also writes the audit log twice).
--  2. Contact form. A visitor could add 144 MB a day, and 50 messages in 10 minutes shut it for everybody. Signed-in
--     people now have a count of their own.
--  3. Speed. 118 rules asked "is this person staff?" once per ROW. A student reading a big staff table got nothing back,
--     but kept the database busy for 5 to 11 seconds with one small request. Now it is asked once per query. Who may see
--     or change what stays exactly the same.
--  4. Checking a solved paper. One begun check could make the AI read the same photos without end (the owner of the row may
--     empty `reading`), also after its credits were given back. The steps are counted now.

-- ---------------------------------------------------------------- 1. room
-- New against migration 037: a length for engine_version, and 5 MB for all papers of one account together.
create or replace function public.generated_papers_limits()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_size int := octet_length(coalesce(new.request, '{}'::jsonb)::text) + octet_length(coalesce(new.instructions, 'null'::jsonb)::text)
              + octet_length(coalesce(new.shortfall, 'null'::jsonb)::text);
  v_old  int := 0;
begin
  if length(new.title) > 300 or length(coalesce(new.engine_version, '')) > 60
     or length(coalesce(new.request, '{}'::jsonb)::text) > 100000
     or length(coalesce(new.instructions, 'null'::jsonb)::text) > 100000
     or length(coalesce(new.shortfall, 'null'::jsonb)::text) > 100000 then
    raise exception 'that paper is too big' using errcode = '22023';
  end if;
  if tg_op = 'INSERT' and (select count(*) from public.generated_papers g where g.user_id = new.user_id) >= 1000 then
    raise exception 'you have reached the limit of 1000 saved papers' using errcode = '53400';
  end if;
  -- A normal paper is 2 kB, so almost nobody gets this far. Making a paper smaller always works.
  if v_size > 10000 then
    if tg_op = 'UPDATE' then
      v_old := octet_length(coalesce(old.request, '{}'::jsonb)::text) + octet_length(coalesce(old.instructions, 'null'::jsonb)::text)
             + octet_length(coalesce(old.shortfall, 'null'::jsonb)::text);
    end if;
    if v_size > v_old and v_size + (
         select coalesce(sum(pg_column_size(g.request) + coalesce(pg_column_size(g.instructions), 0) + coalesce(pg_column_size(g.shortfall), 0)), 0)
         from public.generated_papers g where g.user_id = new.user_id and g.id <> new.id) > 5000000 then
      raise exception 'your saved papers are full, delete some old ones first' using errcode = '53400';
    end if;
  end if;
  return new;
end
$function$;

-- 500: the longest paper the builder makes has 450 questions (400 marks and up to 50 over, one mark each).
create function public.generated_paper_items_limits()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
begin
  if length(new.section_label) > 200 or cardinality(new.included_part_ids) > 200 then
    raise exception 'that paper is too big' using errcode = '22023';
  end if;
  if tg_op = 'INSERT' or new.paper_id <> old.paper_id then
    if (select count(*) from public.generated_paper_items i where i.paper_id = new.paper_id) >= 500 then
      raise exception 'a paper can have up to 500 questions' using errcode = '53400';
    end if;
    if (select count(*) from public.generated_papers g join public.generated_paper_items i on i.paper_id = g.id
        where g.user_id = (select o.user_id from public.generated_papers o where o.id = new.paper_id)) >= 30000 then
      raise exception 'your saved papers are full, delete some old ones first' using errcode = '53400';
    end if;
  end if;
  return new;
end
$function$;
-- triggers run in the order of their names: this one before generated_paper_items_derive does any work
create trigger check_limits before insert or update on public.generated_paper_items
  for each row execute function public.generated_paper_items_limits();

-- The function from migration 017 with a limit of 5 requests a day.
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
  perform pg_advisory_xact_lock(hashtextextended('premium:' || auth.uid()::text, 0));
  if exists (select 1 from public.subscription_requests where user_id = auth.uid() and status = 'pending') then
    raise exception 'you already have a request waiting for review' using errcode = 'P0001';
  end if;
  if (select count(*) from public.subscription_requests r where r.user_id = auth.uid() and r.created_at > now() - interval '1 day') >= 5 then
    raise exception 'you can send 5 requests a day' using errcode = '53400', hint = 'daily';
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

-- ---------------------------------------------------------------- 2. contact form
-- Visitors: 50 in 10 minutes as before, and 300 a day. Somebody signed in: 10 a day, whatever the visitors do.
create or replace function public.send_contact_message(p_name text, p_email text, p_topic text, p_message text)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid  uuid := auth.uid();
  v_full boolean;
  v_id   uuid;
begin
  -- one after the other, so that many at the same moment can't get past the count
  perform pg_advisory_xact_lock(hashtextextended('contact:' || coalesce(v_uid::text, 'visitor'), 0));
  if v_uid is null then
    select count(*) filter (where m.created_at > now() - interval '10 minutes') >= 50 or count(*) >= 300 into v_full
    from public.contact_messages m where m.user_id is null and m.created_at > now() - interval '1 day';
  else
    select count(*) >= 10 into v_full
    from public.contact_messages m where m.user_id = v_uid and m.created_at > now() - interval '1 day';
  end if;
  if v_full then
    raise exception 'too many messages right now, please try again later' using errcode = 'P0001';
  end if;
  insert into public.contact_messages (user_id, name, email, topic, message)
  values (v_uid, btrim(p_name), lower(btrim(p_email)), coalesce(nullif(p_topic, ''), 'general'), btrim(p_message))
  returning id into v_id;
  return v_id;
end
$$;

-- ---------------------------------------------------------------- 3. ask once per query, not once per row
-- Same rule, written (select is_staff(...)): Postgres works that out once. Only the reading side (using) matters here; what is
-- written is checked row by row anyway. The storage rules stay as they are (migration 045 says why).
-- It needs each table to itself for a moment. If the site is busy it gives up after 4 seconds and changes nothing: run it again.
do $$
declare
  p record;
begin
  perform set_config('search_path', 'public, extensions, pg_temp', true);
  perform set_config('lock_timeout', '4s', true);
  for p in select tablename, policyname, qual from pg_policies
           where schemaname = 'public' and qual ~ 'is_staff\(' and qual !~ 'SELECT is_staff' order by tablename, policyname loop
    execute format('alter policy %I on public.%I using (%s)', p.policyname, p.tablename,
                   regexp_replace(p.qual, '(is_staff\((ARRAY\[[^\]]*\])?\))', '(select \1)', 'g'));
  end loop;
  alter policy entitled_read on public.ai_solutions using ((select public.has_entitlement(auth.uid(), 'ai.answers')));
end $$;

-- ---------------------------------------------------------------- 4. steps of a check
alter table public.ai_generation_requests add column steps int not null default 0 check (steps >= 0);
comment on column public.ai_generation_requests.steps is 'grade only: AI steps this check has taken. Only marking_step() raises it.';

-- The web server calls this before every AI step of a check. A check needs one step per 4 photos and one per 8 questions
-- (PAGES_PER_READ and QUESTIONS_PER_MARK in src/services/ai/marking.ts); it may take twice that, for two open tabs, and 2 more.
-- Starting again after a failure opens a new request, which counts for the day. Returns the steps that are left.
create function public.marking_step(p_submission uuid)
returns int language plpgsql security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_sub   public.marking_submissions;
  v_req   public.ai_generation_requests;
  v_items int;
  v_max   int;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  select * into v_sub from public.marking_submissions m where m.id = p_submission and m.user_id = auth.uid();
  if not found then raise exception 'submission not found' using errcode = 'P0002'; end if;
  select * into v_req from public.ai_generation_requests r
  where r.id = v_sub.request_id and r.user_id = auth.uid() and r.status = 'running' and r.options ->> 'kind' = 'grade' for update;
  if not found then raise exception 'no open AI request for this marking' using errcode = '42501'; end if;

  select count(*) into v_items from (
    select i.id from public.generated_paper_items i where i.paper_id = v_sub.generated_paper_id
    union all
    select q.id from public.questions q where q.exam_paper_id = v_sub.exam_paper_id and q.status = 'approved') x;
  v_max := 2 * (ceil(v_sub.page_count / 4.0) + ceil(v_items / 8.0))::int + 2;
  if v_req.steps >= v_max then
    raise exception 'this check has used all its steps' using errcode = '53400', hint = 'steps';
  end if;
  update public.ai_generation_requests r set steps = r.steps + 1 where r.id = v_req.id;
  return v_max - v_req.steps - 1;
end
$function$;

revoke all on function public.generated_paper_items_limits(), public.marking_step(uuid) from public, anon, authenticated;
grant execute on function public.marking_step(uuid) to authenticated;
