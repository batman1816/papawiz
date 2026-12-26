-- Takes migration 20261226000052_examiner_notes.sql out again. The site keeps working: the marker then gets no notes.
-- This deletes the notes from examiner reports; tools/ingest/reports.py can make them again. All or nothing.
begin;
drop function public.marking_notes(uuid);
drop table public.examiner_notes;
commit;
