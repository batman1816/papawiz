-- Key indexes (docs/database.md §4) and an index for every foreign key.

-- Engine candidate pool
create index questions_pool_idx on public.questions (syllabus_version_id, status, difficulty_level_id)
  where status = 'approved';
-- Topic filter
create index question_topics_node_question_idx on public.question_topics (syllabus_node_id, question_id);
create index question_part_topics_node_part_idx on public.question_part_topics (syllabus_node_id, part_id);
-- Version validity
create index question_syllabus_validity_valid_idx on public.question_syllabus_validity (syllabus_version_id, question_id)
  where status = 'valid';
-- Assembling and type filter
create index question_parts_question_sort_idx on public.question_parts (question_id, sort_order);
create index question_parts_type_idx on public.question_parts (type_id);
-- "All topics under chapter X"
create index syllabus_nodes_path_gist_idx on public.syllabus_nodes using gist (path);
create index syllabus_nodes_version_parent_idx on public.syllabus_nodes (syllabus_version_id, parent_id, sort_order);
-- Year / session filters
create index exam_papers_session_idx on public.exam_papers (session_id);
create index exam_sessions_board_year_idx on public.exam_sessions (board_id, year);
-- Admin and question search
create index questions_search_idx on public.questions using gin (search);
create index questions_search_text_trgm_idx on public.questions using gin (search_text gin_trgm_ops);
-- Duplicate detection
create index questions_content_hash_idx on public.questions (content_hash) where content_hash is not null;
-- Duplicate documents (sha256 is unique already), Drive sync
create index source_documents_external_file_idx on public.source_documents (external_file_id);
-- Paper history
create index generated_papers_user_created_idx on public.generated_papers (user_id, created_at desc);
-- Usage metering
create index ai_generation_requests_user_created_idx on public.ai_generation_requests (user_id, created_at);
-- Review queue
create index review_items_open_idx on public.review_items (status, reason) where status = 'open';
create index review_items_entity_idx on public.review_items (entity_type, entity_id);
-- Entitlement checks
create index entitlement_overrides_user_feature_idx on public.entitlement_overrides (user_id, feature_key, created_at desc);
create index subscriptions_user_status_idx on public.subscriptions (user_id, status);
-- Audit lookups
create index audit_log_table_row_idx on public.audit_log (table_name, row_id);
create index audit_log_created_idx on public.audit_log (created_at);

-- Every foreign key gets an index (Postgres does not create them automatically).
-- For each FK whose columns are not already the leading columns of some index, create one.
do $$
declare
  fk record;
  v_name text;
begin
  for fk in
    select c.conrelid, c.conrelid::regclass as tbl, cl.relname as table_name, c.conkey,
           (select string_agg(format('%I', a.attname), ', ' order by k.ord)
              from unnest(c.conkey) with ordinality k(attnum, ord)
              join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum) as cols,
           (select string_agg(a.attname, '_' order by k.ord)
              from unnest(c.conkey) with ordinality k(attnum, ord)
              join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum) as col_names
    from pg_constraint c
    join pg_class cl on cl.oid = c.conrelid
    join pg_namespace n on n.oid = cl.relnamespace
    where c.contype = 'f' and n.nspname = 'public'
    order by cl.relname, c.conname
  loop
    if not exists (
      select 1 from pg_index i
      where i.indrelid = fk.conrelid
        and (i.indkey::int2[])[0:cardinality(fk.conkey) - 1] @> fk.conkey
        and (i.indkey::int2[])[0:cardinality(fk.conkey) - 1] <@ fk.conkey
    ) then
      v_name := left(fk.table_name || '_' || fk.col_names, 55) || '_fk_idx';
      execute format('create index %I on %s (%s)', v_name, fk.tbl, fk.cols);
    end if;
  end loop;
end $$;
