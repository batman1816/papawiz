-- Takes migration 20270101000053_security.sql out again. The site keeps working. Nothing people saved is deleted; only the count of
-- AI steps per check goes. All or nothing.
begin;
drop function public.marking_step(uuid);
alter table public.ai_generation_requests drop column steps;
drop trigger check_limits on public.generated_paper_items;
drop function public.generated_paper_items_limits();

-- from migration 037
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

-- from migration 017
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

-- from migration 017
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

-- the rules that asked once per row before (the other tables were made with the question asked once)
do $$
declare
  p record;
begin
  perform set_config('search_path', 'public, extensions, pg_temp', true);
  for p in select tablename, policyname, qual from pg_policies
           where schemaname = 'public' and qual ~ 'SELECT is_staff'
             and tablename not in ('library_folders', 'library_files', 'paper_facts', 'grade_boundaries', 'paper_reports', 'examiner_notes',
                                   'packs', 'packed_pictures') loop
    execute format('alter policy %I on public.%I using (%s)', p.policyname, p.tablename,
                   regexp_replace(p.qual, '\( SELECT (is_staff\((ARRAY\[[^\]]*\])?\)) AS is_staff\)', '\1', 'g'));
  end loop;
  alter policy entitled_read on public.ai_solutions using (public.has_entitlement(auth.uid(), 'ai.answers'));
end $$;
commit;
