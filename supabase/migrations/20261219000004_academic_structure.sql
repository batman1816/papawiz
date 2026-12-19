-- Academic structure (admin-managed): boards, qualifications, subjects, syllabuses,
-- syllabus versions, the syllabus topic tree and objectives. docs/database.md §3.1.

create table public.exam_boards (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]*$'),
  name         text not null,
  short_name   text,
  country_code char(2) check (country_code ~ '^[A-Z]{2}$'),  -- ISO 3166; null = international
  website_url  text,
  is_active    boolean not null default true,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table public.qualifications (
  id          uuid primary key default gen_random_uuid(),
  board_id    uuid not null references public.exam_boards (id) on delete restrict,
  slug        text not null check (slug ~ '^[a-z0-9][a-z0-9-]*$'),
  name        text not null,
  level_label text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint qualifications_board_slug_key unique (board_id, slug),
  constraint qualifications_id_board_key   unique (id, board_id)   -- target of composite FKs
);

create table public.subjects (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]*$'),
  name       text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.syllabuses (
  id               uuid primary key default gen_random_uuid(),
  board_id         uuid not null references public.exam_boards (id) on delete restrict,
  qualification_id uuid not null,
  subject_id       uuid not null references public.subjects (id) on delete restrict,
  code             text not null,
  title            text not null,
  is_active        boolean not null default true,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- integrity rule 1: the qualification belongs to the same board
  constraint syllabuses_qualification_same_board_fkey
    foreign key (qualification_id, board_id) references public.qualifications (id, board_id)
    on delete restrict,
  constraint syllabuses_board_qualification_code_key unique (board_id, qualification_id, code)
);

create table public.syllabus_versions (
  id                   uuid primary key default gen_random_uuid(),
  syllabus_id          uuid not null references public.syllabuses (id) on delete restrict,
  version_label        text not null,
  first_exam_year      int check (first_exam_year between 1900 and 2200),
  last_exam_year       int check (last_exam_year between 1900 and 2200),
  effective_from       date,
  effective_to         date,
  status               public.syllabus_version_status not null default 'draft',
  syllabus_document_id uuid,  -- FK to source_documents added with that table
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint syllabus_versions_syllabus_label_key unique (syllabus_id, version_label),
  constraint syllabus_versions_exam_years_check check (first_exam_year <= last_exam_year),
  constraint syllabus_versions_effective_check  check (effective_from <= effective_to)
);

create table public.syllabus_nodes (
  id                  uuid primary key default gen_random_uuid(),
  syllabus_version_id uuid not null references public.syllabus_versions (id) on delete cascade,
  parent_id           uuid,
  level               public.syllabus_node_level not null,
  code                text,
  title               text not null,
  sort_order          int not null default 0,
  path                ltree not null,  -- maintained by trigger from parent_id
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint syllabus_nodes_id_version_key unique (id, syllabus_version_id),
  -- integrity rule 2: a node and its parent are in the same syllabus version
  constraint syllabus_nodes_parent_same_version_fkey
    foreign key (parent_id, syllabus_version_id) references public.syllabus_nodes (id, syllabus_version_id)
    on delete cascade,
  constraint syllabus_nodes_not_own_parent check (parent_id <> id),
  constraint syllabus_nodes_version_code_key unique (syllabus_version_id, code)
);

create table public.learning_objectives (
  id               uuid primary key default gen_random_uuid(),
  syllabus_node_id uuid not null references public.syllabus_nodes (id) on delete cascade,
  code             text,
  statement        text not null,
  sort_order       int not null default 0,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table public.assessment_objectives (
  id                  uuid primary key default gen_random_uuid(),
  syllabus_version_id uuid not null references public.syllabus_versions (id) on delete cascade,
  code                text not null,
  description         text not null,
  weighting_percent   numeric(5, 2) check (weighting_percent between 0 and 100),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint assessment_objectives_version_code_key unique (syllabus_version_id, code)
);

create table public.syllabus_node_lineage (
  from_node_id uuid not null references public.syllabus_nodes (id) on delete cascade,
  to_node_id   uuid not null references public.syllabus_nodes (id) on delete cascade,
  relation     public.node_lineage_relation not null,
  created_at   timestamptz not null default now(),
  primary key (from_node_id, to_node_id),
  constraint syllabus_node_lineage_distinct check (from_node_id <> to_node_id)
);
