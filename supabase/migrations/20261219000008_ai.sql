-- Premium AI generation. docs/database.md §3.6.
-- AI output lives only here (integrity rule 7), never in public.questions.

create table public.ai_generation_requests (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  source_question_id uuid references public.questions (id) on delete set null,
  source_part_ids    uuid[],
  options            jsonb not null default '{}'::jsonb check (jsonb_typeof(options) = 'object'),
  status             public.ai_request_status not null default 'queued',
  provider           text,
  model              text,
  prompt_version     text,
  input_tokens       int check (input_tokens >= 0),
  output_tokens      int check (output_tokens >= 0),
  cost_usd           numeric(10, 5) check (cost_usd >= 0),
  credits_charged    int not null default 0 check (credits_charged >= 0),
  latency_ms         int check (latency_ms >= 0),
  error              text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint ai_generation_requests_id_user_key unique (id, user_id)
);

create table public.ai_generated_questions (
  id                  uuid primary key default gen_random_uuid(),
  request_id          uuid not null,
  user_id             uuid not null references auth.users (id) on delete cascade,
  source_question_id  uuid references public.questions (id) on delete set null,
  content             jsonb not null check (jsonb_typeof(content) = 'object'),  -- stem + parts
  total_marks         int not null default 0 check (total_marks >= 0),
  difficulty_relation public.ai_difficulty_relation not null default 'same',
  answers             jsonb,
  worked_solution     jsonb,
  mark_scheme         jsonb,
  validation_status   public.ai_validation_status not null default 'unverifiable',
  validation_report   jsonb,
  user_status         public.ai_user_status not null default 'draft',
  origin              text not null default 'ai' check (origin = 'ai'),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  -- the generated question belongs to the user who made the request
  constraint ai_generated_questions_request_same_user_fkey
    foreign key (request_id, user_id) references public.ai_generation_requests (id, user_id) on delete cascade,
  constraint ai_generated_questions_id_user_key unique (id, user_id)
);

-- API keys are NOT stored here (server env / Supabase Vault).
create table public.ai_provider_configs (
  id                    uuid primary key default gen_random_uuid(),
  name                  text not null unique,
  provider              text not null,
  model                 text not null,
  purpose               public.ai_purpose not null,
  is_active             boolean not null default false,
  input_price_per_mtok  numeric(10, 4) check (input_price_per_mtok >= 0),
  output_price_per_mtok numeric(10, 4) check (output_price_per_mtok >= 0),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

-- Credits and cost per user per month. security_invoker: callers see only rows RLS lets them see.
create view public.ai_usage_monthly
with (security_invoker = true)
as
select
  user_id,
  date_trunc('month', created_at)::date as month,
  count(*)                              as requests,
  coalesce(sum(credits_charged), 0)     as credits_used,
  coalesce(sum(cost_usd), 0)            as cost_usd,
  coalesce(sum(input_tokens), 0)        as input_tokens,
  coalesce(sum(output_tokens), 0)       as output_tokens
from public.ai_generation_requests
where status <> 'rejected'
group by user_id, date_trunc('month', created_at);
