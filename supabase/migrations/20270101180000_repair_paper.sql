-- Repair of badly cut papers (tools/ingest/repair.py): ingest_paper() replaces a whole paper with new ids, which would
-- throw away checks, topics and mark scheme pictures. repair_paper() touches only the questions it is given:
--   add     a missing question (payload as ingest_paper takes it, with an id chosen by the caller)
--   replace the content of a wrong question; the id, its topics and reports stay
--   marks   correct the marks of the parts, nothing else (also allowed for questions in students' papers)
--   text    correct unreadable search text and part text, nothing else
--   retire  something that is no question (a table read as questions): status retired, nothing deleted
-- Every change names the updated_at it was planned against. repair_undo() puts back what repair.py saved before.

-- The parts, pictures, mark schemes and answers of one question, inserted as ingest_paper does it.
create or replace function public.repair_insert_children(p_question uuid, v_q jsonb, v_docs jsonb)
returns void
language plpgsql
set search_path = public, extensions, pg_temp
as $$
declare
  v_types jsonb := (select coalesce(jsonb_object_agg(slug, id), '{}'::jsonb) from public.question_types);
  v_diffs jsonb := (select coalesce(jsonb_object_agg(slug, id), '{}'::jsonb) from public.difficulty_levels);
  v_parts jsonb := '{}'::jsonb;
  v_part jsonb;
  v_part_id uuid;
  r jsonb;
begin
  for v_part in select * from jsonb_array_elements(coalesce(v_q -> 'parts', '[]'::jsonb)) loop
    insert into public.question_parts
      (question_id, parent_part_id, label, display_label, sort_order, content, marks, type_id,
       difficulty_level_id, page_number, selectable_alone, answer_space)
    values
      (p_question, (v_parts ->> (v_part ->> 'parent_key'))::uuid, v_part ->> 'label', v_part ->> 'display_label',
       coalesce((v_part ->> 'sort_order')::int, 0), v_part -> 'content', (v_part ->> 'marks')::int,
       (v_types ->> (v_part ->> 'type'))::uuid, (v_diffs ->> (v_part ->> 'difficulty'))::uuid,
       (v_part ->> 'page_number')::int, coalesce((v_part ->> 'selectable_alone')::boolean, false),
       nullif(v_part -> 'answer_space', 'null'::jsonb))
    returning id into v_part_id;
    v_parts := v_parts || jsonb_build_object(v_part ->> 'key', v_part_id);
  end loop;
  for r in select * from jsonb_array_elements(coalesce(v_q -> 'assets', '[]'::jsonb)) loop
    insert into public.question_assets
      (question_id, part_id, kind, storage_provider, storage_path, mime_type, width, height, alt_text,
       source_document_id, page_number, bbox, sha256, meta)
    values
      (p_question, (v_parts ->> (r ->> 'part_key'))::uuid, (r ->> 'kind')::public.asset_kind,
       coalesce(r ->> 'storage_provider', 'supabase')::public.storage_provider, r ->> 'storage_path',
       r ->> 'mime_type', (r ->> 'width')::int, (r ->> 'height')::int, r ->> 'alt_text',
       (v_docs ->> coalesce(r ->> 'document_key', 'qp'))::uuid, (r ->> 'page_number')::int,
       case when jsonb_typeof(r -> 'bbox') = 'array'
            then array(select jsonb_array_elements_text(r -> 'bbox')::numeric) end,
       r ->> 'sha256', coalesce(nullif(r -> 'meta', 'null'::jsonb), '{}'::jsonb));
  end loop;
  for r in select * from jsonb_array_elements(coalesce(v_q -> 'mark_schemes', '[]'::jsonb)) loop
    insert into public.mark_schemes
      (question_id, part_id, source_document_id, page_number, content, marks, mark_points, guidance, status)
    values
      (p_question, (v_parts ->> (r ->> 'part_key'))::uuid, (v_docs ->> coalesce(r ->> 'document_key', 'ms'))::uuid,
       (r ->> 'page_number')::int, r -> 'content', (r ->> 'marks')::int,
       coalesce(nullif(r -> 'mark_points', 'null'::jsonb), '[]'::jsonb), r ->> 'guidance',
       coalesce(r ->> 'status', 'needs_review')::public.question_status);
  end loop;
  for r in select * from jsonb_array_elements(coalesce(v_q -> 'answers', '[]'::jsonb)) loop
    insert into public.answers (part_id, answer_type, content, value_text, source)
    values ((v_parts ->> (r ->> 'part_key'))::uuid, (r ->> 'answer_type')::public.answer_type,
            r -> 'content', r ->> 'value_text', 'mark_scheme');
  end loop;
end
$$;

-- Open review items of a question: closed when it is approved now, else they say what is wrong now.
create or replace function public.repair_review(p_question uuid, p_status public.question_status, p_q jsonb)
returns void
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if p_status = 'approved' then
    update public.review_items set status = 'resolved', resolved_by = auth.uid(), resolved_at = now()
     where entity_type = 'question' and entity_id = p_question and status = 'open';
  elsif p_status = 'needs_review' and p_q ? 'review' then
    update public.review_items set reason = p_q #>> '{review,reason}', details = p_q -> 'review'
     where entity_type = 'question' and entity_id = p_question and status = 'open';
    if not found then
      insert into public.review_items (entity_type, entity_id, reason, confidence, details)
      values ('question', p_question, coalesce(p_q #>> '{review,reason}', 'needs_review'),
              (p_q ->> 'extraction_confidence')::numeric, p_q -> 'review');
    end if;
  end if;
end
$$;

create or replace function public.repair_paper(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  v_paper public.exam_papers%rowtype;
  v_types jsonb := (select coalesce(jsonb_object_agg(slug, id), '{}'::jsonb) from public.question_types);
  v_diffs jsonb := (select coalesce(jsonb_object_agg(slug, id), '{}'::jsonb) from public.difficulty_levels);
  v_licence public.licence_status;
  v_docs jsonb := '{}'::jsonb;
  c jsonb;
  v_q jsonb;
  v_old public.questions%rowtype;
  v_status public.question_status;
  v_part jsonb;
  v_used boolean;
  v_n int;
  n_add int := 0; n_replace int := 0; n_marks int := 0; n_text int := 0; n_retire int := 0;
begin
  if not public.is_staff(array['content_editor']::public.staff_role[]) then
    raise exception 'content editors only' using errcode = '42501';
  end if;
  select * into v_paper from public.exam_papers where id = (p ->> 'exam_paper_id')::uuid for update;
  if v_paper.id is null then
    raise exception 'unknown exam paper' using errcode = 'P0002';
  end if;
  -- the documents of this paper, by the keys the importer uses
  select coalesce(jsonb_object_agg(case kind when 'question_paper' then 'qp' when 'mark_scheme' then 'ms' else 'in' end, id), '{}'::jsonb)
    into v_docs from public.source_documents where exam_paper_id = v_paper.id;
  select licence_status into v_licence from public.questions where exam_paper_id = v_paper.id limit 1;
  if v_docs ->> 'qp' is null or v_licence is null then
    raise exception 'paper % has no question paper document or no questions', v_paper.id using errcode = 'P0002';
  end if;

  for c in select * from jsonb_array_elements(coalesce(p -> 'changes', '[]'::jsonb)) loop
    if c ->> 'action' = 'add' then
      v_q := c -> 'question';
      v_status := coalesce(v_q ->> 'status', 'needs_review')::public.question_status;
      insert into public.questions
        (id, exam_paper_id, source_document_id, syllabus_version_id, question_number, sort_order, stem,
         primary_type_id, difficulty_level_id, difficulty_score, difficulty_source, page_start, page_end,
         status, licence_status, provenance, content_hash, extraction_confidence, verified_by, verified_at)
      values
        ((c ->> 'id')::uuid, v_paper.id, (v_docs ->> 'qp')::uuid, v_paper.syllabus_version_id, v_q ->> 'question_number',
         coalesce((v_q ->> 'sort_order')::int, 0), nullif(v_q -> 'stem', 'null'::jsonb),
         (v_types ->> (v_q ->> 'type'))::uuid, (v_diffs ->> (v_q ->> 'difficulty'))::uuid,
         (v_q ->> 'difficulty_score')::numeric,
         case when v_q ? 'difficulty' then 'heuristic'::public.difficulty_source end,
         (v_q ->> 'page_start')::int, (v_q ->> 'page_end')::int, v_status, v_licence,
         coalesce(v_q -> 'provenance', '{}'::jsonb) || jsonb_build_object('origin', 'past_paper', 'repaired', true),
         v_q ->> 'content_hash', (v_q ->> 'extraction_confidence')::numeric,
         case when v_status = 'approved' then auth.uid() end,
         case when v_status = 'approved' then now() end);
      perform public.repair_insert_children((c ->> 'id')::uuid, v_q, v_docs);
      perform public.repair_review((c ->> 'id')::uuid, v_status, v_q);
      n_add := n_add + 1;
      continue;
    end if;

    select * into v_old from public.questions
     where id = (c ->> 'id')::uuid and exam_paper_id = v_paper.id for update;
    if v_old.id is null then
      raise exception 'question % is not in this paper', c ->> 'id' using errcode = 'P0002';
    end if;
    if v_old.updated_at <> (c ->> 'updated_at')::timestamptz then
      raise exception 'question % changed since the plan was made', v_old.id using errcode = '40001';
    end if;
    v_used := exists (select 1 from public.generated_paper_items i where i.question_id = v_old.id)
           or exists (select 1 from public.user_question_history h where h.question_id = v_old.id);

    if c ->> 'action' = 'marks' then
      for v_part in select * from jsonb_array_elements(c -> 'parts') loop
        update public.question_parts set marks = (v_part ->> 'marks')::int
         where question_id = v_old.id and display_label = v_part ->> 'display_label';
        get diagnostics v_n = row_count;
        if v_n <> 1 then
          raise exception 'question % has no part %', v_old.id, v_part ->> 'display_label' using errcode = 'P0002';
        end if;
      end loop;
      if c ->> 'status' = 'approved' and v_old.status = 'needs_review' then
        update public.questions set status = 'approved', verified_by = auth.uid(), verified_at = now() where id = v_old.id;
        perform public.repair_review(v_old.id, 'approved', '{}'::jsonb);
      end if;
      n_marks := n_marks + 1;

    elsif v_used then
      raise exception 'question % is used in a saved paper: only its marks may be corrected', v_old.id using errcode = 'P0001';

    elsif c ->> 'action' = 'retire' then
      update public.questions set status = 'retired' where id = v_old.id;
      update public.review_items set status = 'resolved', resolved_by = auth.uid(), resolved_at = now()
       where entity_type = 'question' and entity_id = v_old.id and status = 'open';
      n_retire := n_retire + 1;

    elsif c ->> 'action' = 'text' then
      for v_part in select * from jsonb_array_elements(c -> 'parts') loop
        update public.question_parts set content = v_part -> 'content'
         where question_id = v_old.id and display_label = v_part ->> 'display_label';
        get diagnostics v_n = row_count;
        if v_n <> 1 then
          raise exception 'question % has no part %', v_old.id, v_part ->> 'display_label' using errcode = 'P0002';
        end if;
      end loop;
      update public.questions set content_hash = c ->> 'content_hash' where id = v_old.id;
      n_text := n_text + 1;

    elsif c ->> 'action' = 'replace' then
      v_q := c -> 'question';
      v_status := coalesce(v_q ->> 'status', 'needs_review')::public.question_status;
      delete from public.question_parts where question_id = v_old.id;       -- answers go with their parts
      delete from public.question_assets
       where question_id = v_old.id and (kind = 'page_crop' or (kind = 'mark_scheme_crop' and not coalesce((c ->> 'keep_ms_crop')::boolean, false)));
      if jsonb_array_length(coalesce(v_q -> 'mark_schemes', '[]'::jsonb)) > 0 then
        delete from public.mark_schemes where question_id = v_old.id;
      end if;
      perform public.repair_insert_children(v_old.id, v_q, v_docs);
      update public.questions set
        primary_type_id = (v_types ->> (v_q ->> 'type'))::uuid,
        page_start = (v_q ->> 'page_start')::int, page_end = (v_q ->> 'page_end')::int,
        status = v_status, content_hash = v_q ->> 'content_hash',
        extraction_confidence = (v_q ->> 'extraction_confidence')::numeric,
        provenance = coalesce(v_q -> 'provenance', '{}'::jsonb) || jsonb_build_object('origin', 'past_paper', 'repaired', true),
        verified_by = case when v_status = 'approved' then auth.uid() end,
        verified_at = case when v_status = 'approved' then now() end
       where id = v_old.id;
      perform public.repair_review(v_old.id, v_status, v_q);
      n_replace := n_replace + 1;
    else
      raise exception 'unknown action %', c ->> 'action' using errcode = '22023';
    end if;
  end loop;

  return jsonb_build_object('added', n_add, 'replaced', n_replace, 'marks', n_marks, 'text', n_text, 'retired', n_retire);
end
$$;

-- Which questions of a paper are in a student's saved paper (so a plan can say it before the repair refuses).
create or replace function public.repair_used(p_paper uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.is_staff(array['content_editor']::public.staff_role[]) then
    raise exception 'content editors only' using errcode = '42501';
  end if;
  return (select coalesce(jsonb_agg(q.id), '[]'::jsonb) from public.questions q
          where q.exam_paper_id = p_paper
            and (exists (select 1 from public.generated_paper_items i where i.question_id = q.id)
                 or exists (select 1 from public.user_question_history h where h.question_id = q.id)));
end
$$;

-- p: {added: [question ids], questions: [{question: row, parts: [], assets: [], mark_schemes: [], answers: [], review_items: []}]}
-- (rows exactly as they were read before the repair).
create or replace function public.repair_undo(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, pg_temp
as $$
declare
  s jsonb;
  q public.questions%rowtype;
  r jsonb;
  v_id uuid;
  n_removed int := 0; n_restored int := 0;
begin
  if not public.is_staff(array['content_editor']::public.staff_role[]) then
    raise exception 'content editors only' using errcode = '42501';
  end if;

  for v_id in select value::uuid from jsonb_array_elements_text(coalesce(p -> 'added', '[]'::jsonb)) loop
    -- the delete guard refuses questions that a student has used meanwhile
    update public.questions set status = 'draft' where id = v_id;
    delete from public.review_items where entity_type = 'question' and entity_id = v_id;
    delete from public.questions where id = v_id;
    if found then n_removed := n_removed + 1; end if;
  end loop;

  for s in select * from jsonb_array_elements(coalesce(p -> 'questions', '[]'::jsonb)) loop
    q := jsonb_populate_record(null::public.questions, s -> 'question');
    delete from public.question_parts where question_id = q.id;
    delete from public.question_assets where question_id = q.id;
    delete from public.mark_schemes where question_id = q.id;
    for r in select value from jsonb_array_elements(s -> 'parts') order by (value ->> 'depth')::int loop
      insert into public.question_parts select * from jsonb_populate_record(null::public.question_parts, r);
    end loop;
    insert into public.question_assets select * from jsonb_populate_recordset(null::public.question_assets, s -> 'assets');
    insert into public.mark_schemes select * from jsonb_populate_recordset(null::public.mark_schemes, s -> 'mark_schemes');
    insert into public.answers select * from jsonb_populate_recordset(null::public.answers, s -> 'answers');
    delete from public.review_items where entity_type = 'question' and entity_id = q.id;
    insert into public.review_items select * from jsonb_populate_recordset(null::public.review_items, s -> 'review_items');
    update public.questions set
      primary_type_id = q.primary_type_id, page_start = q.page_start, page_end = q.page_end, status = q.status,
      content_hash = q.content_hash, extraction_confidence = q.extraction_confidence, provenance = q.provenance,
      verified_by = q.verified_by, verified_at = q.verified_at
     where id = q.id;
    n_restored := n_restored + 1;
  end loop;

  return jsonb_build_object('removed', n_removed, 'restored', n_restored);
end
$$;

revoke execute on function public.repair_insert_children(uuid, jsonb, jsonb) from public, anon, authenticated;
revoke execute on function public.repair_review(uuid, public.question_status, jsonb) from public, anon, authenticated;
revoke execute on function public.repair_paper(jsonb) from public, anon;
revoke execute on function public.repair_undo(jsonb) from public, anon;
revoke execute on function public.repair_used(uuid) from public, anon;
grant execute on function public.repair_used(uuid) to authenticated;
grant execute on function public.repair_paper(jsonb) to authenticated;
grant execute on function public.repair_undo(jsonb) to authenticated;
