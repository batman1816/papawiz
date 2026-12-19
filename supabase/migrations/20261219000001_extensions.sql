-- PapaWiz Phase 1 — extensions available on Supabase and on plain PostgreSQL 16.
-- Supabase keeps extensions in the "extensions" schema, which is on the search_path.

create schema if not exists extensions;

create extension if not exists pgcrypto with schema extensions;  -- digest(), gen_random_bytes()
create extension if not exists ltree    with schema extensions;  -- syllabus_nodes.path
create extension if not exists pg_trgm  with schema extensions;  -- fuzzy question search
