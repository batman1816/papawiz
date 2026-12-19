-- Exam sessions, exam papers and source documents. docs/database.md §3.2.

create table public.exam_sessions (
  id         uuid primary key default gen_random_uuid(),
  board_id   uuid not null references public.exam_boards (id) on delete restrict,
  year       int not null check (year between 1900 and 2200),
  series     text not null,          -- free text, e.g. 'May/June'
  month      int check (month between 1 and 12),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint exam_sessions_board_year_series_key unique (board_id, year, series)
);

create table public.exam_papers (
  id                  uuid primary key default gen_random_uuid(),
  syllabus_version_id uuid not null references public.syllabus_versions (id) on delete restrict,
  session_id          uuid not null references public.exam_sessions (id) on delete restrict,
  paper_number        text not null,
  variant             text,
  component_code      text,
  tier                text,          -- core/extended, foundation/higher; null when untiered
  title               text,
  duration_minutes    int check (duration_minutes > 0),
  total_marks         int check (total_marks >= 0),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint exam_papers_identity_key unique nulls not distinct
    (syllabus_version_id, session_id, paper_number, variant),
  constraint exam_papers_id_version_key unique (id, syllabus_version_id)  -- target of composite FKs
);

create table public.source_documents (
  id                 uuid primary key default gen_random_uuid(),
  kind               public.source_document_kind not null,
  exam_paper_id      uuid references public.exam_papers (id) on delete set null,  -- null until classified
  storage_provider   public.storage_provider not null default 'gdrive',
  external_file_id   text,           -- Drive file ID
  external_folder_id text,
  file_name          text not null,
  mime_type          text,
  size_bytes         bigint check (size_bytes >= 0),
  page_count         int check (page_count >= 0),
  sha256             text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  licence_status     public.licence_status not null default 'unknown',
  rights_holder      text,
  licence_notes      text,
  provenance         jsonb not null default '{}'::jsonb check (jsonb_typeof(provenance) = 'object'),
  ingestion_status   public.document_ingestion_status not null default 'pending',
  uploaded_by        uuid references auth.users (id) on delete set null,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  -- integrity rule 8: duplicate documents are rejected
  constraint source_documents_sha256_key unique (sha256)
);

alter table public.syllabus_versions
  add constraint syllabus_versions_syllabus_document_id_fkey
  foreign key (syllabus_document_id) references public.source_documents (id) on delete set null;
