-- Drive connections, ingestion jobs/log and the review queue. docs/database.md §3.7.

create table public.drive_connections (
  id              uuid primary key default gen_random_uuid(),
  label           text not null,
  auth_type       public.drive_auth_type not null,
  token_secret_id uuid,  -- reference to a Supabase Vault secret; never the token itself
  status          text not null default 'active' check (status in ('active', 'revoked', 'error')),
  created_by      uuid references auth.users (id) on delete set null,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table public.drive_folders (
  id            uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.drive_connections (id) on delete cascade,
  folder_id     text not null,
  purpose       public.drive_folder_purpose not null,
  default_hints jsonb not null default '{}'::jsonb check (jsonb_typeof(default_hints) = 'object'),
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint drive_folders_connection_folder_key unique (connection_id, folder_id)
);

create table public.drive_watch_channels (
  id            uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.drive_connections (id) on delete cascade,
  channel_id    text not null unique,
  resource_id   text,
  expires_at    timestamptz,
  page_token    text,
  status        text not null default 'active' check (status in ('active', 'expired', 'stopped')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create table public.ingestion_jobs (
  id                 uuid primary key default gen_random_uuid(),
  source_document_id uuid not null references public.source_documents (id) on delete cascade,
  stage              text not null,
  status             public.job_status not null default 'queued',
  attempts           int not null default 0 check (attempts >= 0),
  started_at         timestamptz,
  finished_at        timestamptz,
  error              text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint ingestion_jobs_times_check check (started_at <= finished_at)
);

-- The ingestion log.
create table public.ingestion_events (
  id         uuid primary key default gen_random_uuid(),
  job_id     uuid not null references public.ingestion_jobs (id) on delete cascade,
  level      public.log_level not null default 'info',
  stage      text,
  message    text not null,
  data       jsonb,
  created_at timestamptz not null default now()
);

create table public.review_items (
  id          uuid primary key default gen_random_uuid(),
  entity_type text not null,   -- e.g. 'question', 'source_document'
  entity_id   uuid not null,
  reason      text not null,   -- low_confidence_boundary, missing_marks, possible_duplicate, ...
  confidence  numeric(4, 3) check (confidence between 0 and 1),
  details     jsonb,
  status      public.review_status not null default 'open',
  assigned_to uuid references auth.users (id) on delete set null,
  resolved_by uuid references auth.users (id) on delete set null,
  resolved_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint review_items_resolution_check check ((status = 'open') = (resolved_at is null))
);
