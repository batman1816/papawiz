-- Question bank. docs/database.md §3.3. Content columns use the JSON format of §5.

create table public.question_types (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9_]+$'),
  name        text not null,
  description text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.difficulty_levels (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique check (slug ~ '^[a-z0-9_]+$'),
  name       text not null,
  rank       int not null unique check (rank > 0),  -- 1 = easiest
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- One top-level numbered question: the unit the exam engine selects.
create table public.questions (
  id                    uuid primary key default gen_random_uuid(),
  exam_paper_id         uuid,
  -- integrity rule 7: every bank question comes from a source document; AI output has its own table
  source_document_id    uuid not null references public.source_documents (id) on delete restrict,
  syllabus_version_id   uuid not null references public.syllabus_versions (id) on delete restrict,
  question_number       text not null,
  sort_order            int not null default 0,
  stem                  jsonb check (stem is null or public.is_valid_content(stem)),
  total_marks           int not null default 0 check (total_marks >= 0),  -- = sum of part marks (trigger)
  primary_type_id       uuid references public.question_types (id) on delete restrict,
  difficulty_level_id   uuid references public.difficulty_levels (id) on delete restrict,
  difficulty_score      numeric(4, 3) check (difficulty_score between 0 and 1),
  difficulty_source     public.difficulty_source,
  page_start            int check (page_start > 0),
  page_end              int check (page_end > 0),
  status                public.question_status not null default 'draft',
  licence_status        public.licence_status not null default 'unknown',
  provenance            jsonb not null default '{}'::jsonb,
  content_hash          text,
  duplicate_of_id       uuid references public.questions (id) on delete set null,
  extraction_confidence numeric(4, 3) check (extraction_confidence between 0 and 1),
  verified_by           uuid references auth.users (id) on delete set null,
  verified_at           timestamptz,
  search_text           text not null default '',  -- stem + parts plain text (trigger)
  search                tsvector generated always as (to_tsvector('english'::regconfig, search_text)) stored,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  -- the paper (if any) must be from the syllabus version the question was set under
  constraint questions_paper_same_version_fkey
    foreign key (exam_paper_id, syllabus_version_id) references public.exam_papers (id, syllabus_version_id)
    on delete restrict,
  constraint questions_paper_number_key unique (exam_paper_id, question_number),
  constraint questions_pages_check check (page_start <= page_end),
  constraint questions_not_own_duplicate check (duplicate_of_id <> id),
  constraint questions_provenance_object check (jsonb_typeof(provenance) = 'object'),
  constraint questions_not_ai_origin check (provenance ->> 'origin' is distinct from 'ai'),
  -- integrity rule 5: nothing unverified or unlicensed can be approved
  constraint questions_approved_requires_verified_licence check (
    status <> 'approved'
    or (verified_at is not null and licence_status in ('permitted', 'licensed'))
  )
);

create table public.question_parts (
  id                  uuid primary key default gen_random_uuid(),
  question_id         uuid not null references public.questions (id) on delete cascade,
  parent_part_id      uuid,
  label               text not null,          -- 'c', 'ii'
  display_label       text not null,          -- '1(c)(ii)'
  depth               smallint not null default 0 check (depth between 0 and 5),  -- set by trigger
  sort_order          int not null default 0,
  content             jsonb not null check (public.is_valid_content(content)),
  marks               int check (marks >= 0),  -- null for pure container parts
  type_id             uuid references public.question_types (id) on delete restrict,
  difficulty_level_id uuid references public.difficulty_levels (id) on delete restrict,
  answer_space        jsonb,
  page_number         int check (page_number > 0),
  selectable_alone    boolean not null default false,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint question_parts_id_question_key unique (id, question_id),
  -- integrity rule 3: a part and its parent part are in the same question
  constraint question_parts_parent_same_question_fkey
    foreign key (parent_part_id, question_id) references public.question_parts (id, question_id)
    on delete cascade,
  constraint question_parts_not_own_parent check (parent_part_id <> id),
  constraint question_parts_label_key unique nulls not distinct (question_id, parent_part_id, label),
  constraint question_parts_display_label_key unique (question_id, display_label)
);

create table public.question_topics (
  question_id        uuid not null references public.questions (id) on delete cascade,
  syllabus_node_id   uuid not null references public.syllabus_nodes (id) on delete cascade,
  is_primary         boolean not null default false,
  confidence         numeric(4, 3) check (confidence between 0 and 1),
  source             public.topic_source not null default 'admin',
  derived_from_parts boolean not null default false,  -- true = copied from question_part_topics by trigger
  created_at         timestamptz not null default now(),
  primary key (question_id, syllabus_node_id)
);

create table public.question_part_topics (
  part_id          uuid not null references public.question_parts (id) on delete cascade,
  syllabus_node_id uuid not null references public.syllabus_nodes (id) on delete cascade,
  is_primary       boolean not null default false,
  confidence       numeric(4, 3) check (confidence between 0 and 1),
  source           public.topic_source not null default 'admin',
  created_at       timestamptz not null default now(),
  primary key (part_id, syllabus_node_id)
);

create table public.question_syllabus_validity (
  question_id         uuid not null references public.questions (id) on delete cascade,
  syllabus_version_id uuid not null references public.syllabus_versions (id) on delete cascade,
  status              public.validity_status not null default 'unverified',
  decided_by          uuid references auth.users (id) on delete set null,
  decided_at          timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  primary key (question_id, syllabus_version_id)
);

create table public.question_learning_objectives (
  question_id           uuid not null references public.questions (id) on delete cascade,
  learning_objective_id uuid not null references public.learning_objectives (id) on delete cascade,
  primary key (question_id, learning_objective_id)
);

create table public.question_assessment_objectives (
  question_id             uuid not null references public.questions (id) on delete cascade,
  assessment_objective_id uuid not null references public.assessment_objectives (id) on delete cascade,
  primary key (question_id, assessment_objective_id)
);

create table public.question_assets (
  id                 uuid primary key default gen_random_uuid(),
  question_id        uuid not null references public.questions (id) on delete cascade,
  part_id            uuid,
  kind               public.asset_kind not null,
  storage_provider   public.storage_provider not null default 'supabase',
  storage_path       text not null,
  mime_type          text,
  width              int check (width > 0),
  height             int check (height > 0),
  alt_text           text,
  source_document_id uuid references public.source_documents (id) on delete set null,
  page_number        int check (page_number > 0),
  bbox               numeric[] check (bbox is null or (array_ndims(bbox) = 1 and cardinality(bbox) = 4)),
  sha256             text check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint question_assets_part_same_question_fkey
    foreign key (part_id, question_id) references public.question_parts (id, question_id) on delete cascade
);

create table public.mark_schemes (
  id                 uuid primary key default gen_random_uuid(),
  question_id        uuid not null references public.questions (id) on delete cascade,
  part_id            uuid,
  source_document_id uuid references public.source_documents (id) on delete set null,
  page_number        int check (page_number > 0),
  content            jsonb not null check (public.is_valid_content(content)),
  marks              int check (marks >= 0),
  mark_points        jsonb not null default '[]'::jsonb check (jsonb_typeof(mark_points) = 'array'),
  guidance           text,
  status             public.question_status not null default 'draft',
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  constraint mark_schemes_part_same_question_fkey
    foreign key (part_id, question_id) references public.question_parts (id, question_id) on delete cascade
);

create table public.answers (
  id          uuid primary key default gen_random_uuid(),
  part_id     uuid not null references public.question_parts (id) on delete cascade,
  answer_type public.answer_type not null,
  content     jsonb not null check (public.is_valid_content(content)),
  value_text  text,               -- normalised, e.g. 'x = 3'
  source      public.answer_source not null default 'mark_scheme',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.tags (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]*$'),
  name       text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.question_tags (
  question_id uuid not null references public.questions (id) on delete cascade,
  tag_id      uuid not null references public.tags (id) on delete cascade,
  primary key (question_id, tag_id)
);
