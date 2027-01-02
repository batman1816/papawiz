-- Removes what 20270102000056_repair_paper.sql added. Rows a repair changed are put back first, with
-- tools/ingest/repair.py --undo (it needs repair_undo, so run it before this).
drop function if exists public.repair_undo(jsonb);
drop function if exists public.repair_used(uuid);
drop function if exists public.repair_paper(jsonb);
drop function if exists public.repair_review(uuid, public.question_status, jsonb);
drop function if exists public.repair_insert_children(uuid, jsonb, jsonb);
