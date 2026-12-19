-- Generated papers, templates and user assets. docs/database.md §3.5.

create table public.paper_templates (
  id             uuid primary key default gen_random_uuid(),
  owner_user_id  uuid references auth.users (id) on delete cascade,  -- null = system template
  name           text not null,
  settings       jsonb not null default '{}'::jsonb check (jsonb_typeof(settings) = 'object'),
  schema_version int not null default 1 check (schema_version > 0),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create table public.generated_papers (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references auth.users (id) on delete cascade,
  title               text not null,
  syllabus_version_id uuid not null references public.syllabus_versions (id) on delete restrict,
  request             jsonb not null default '{}'::jsonb check (jsonb_typeof(request) = 'object'),
  seed                bigint,
  engine_version      text,
  target_marks        int check (target_marks > 0),
  total_marks         int not null default 0 check (total_marks >= 0),  -- = sum of item marks (trigger)
  duration_minutes    int check (duration_minutes > 0),
  instructions        jsonb,
  template_id         uuid references public.paper_templates (id) on delete set null,
  status              public.generated_paper_status not null default 'draft',
  shortfall           jsonb,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create table public.generated_paper_items (
  id                uuid primary key default gen_random_uuid(),
  paper_id          uuid not null references public.generated_papers (id) on delete cascade,
  position          int not null check (position > 0),
  section_label     text,
  question_id       uuid references public.questions (id) on delete restrict,
  ai_question_id    uuid references public.ai_generated_questions (id) on delete restrict,
  included_part_ids uuid[] check (included_part_ids is null or cardinality(included_part_ids) > 0),  -- null = whole question
  marks             int not null default 0 check (marks >= 0),  -- defaulted by trigger
  locked            boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  -- integrity rule 6: exactly one source, no duplicates within a paper
  constraint generated_paper_items_one_source check (num_nonnulls(question_id, ai_question_id) = 1),
  constraint generated_paper_items_paper_question_key unique (paper_id, question_id),
  constraint generated_paper_items_paper_ai_question_key unique (paper_id, ai_question_id),
  constraint generated_paper_items_paper_position_key unique (paper_id, position)
    deferrable initially deferred  -- lets a reorder swap positions inside one transaction
);

create table public.user_question_history (
  user_id       uuid not null references auth.users (id) on delete cascade,
  question_id   uuid not null references public.questions (id) on delete cascade,
  first_used_at timestamptz not null default now(),
  last_used_at  timestamptz not null default now(),
  times_used    int not null default 1 check (times_used >= 1),
  primary key (user_id, question_id),
  constraint user_question_history_dates_check check (first_used_at <= last_used_at)
);

create table public.paper_renders (
  id                uuid primary key default gen_random_uuid(),
  paper_id          uuid not null references public.generated_papers (id) on delete cascade,
  status            public.render_status not null default 'queued',
  watermark_policy  jsonb not null default '{}'::jsonb,  -- decided by the server
  template_snapshot jsonb,
  storage_path      text,
  page_count        int check (page_count >= 0),
  error             text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create table public.user_assets (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  kind         public.user_asset_kind not null,
  storage_path text not null,
  mime_type    text,
  width        int check (width > 0),
  height       int check (height > 0),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
