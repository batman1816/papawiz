-- NOT APPLIED YET: the owner has to say yes first. The site works the same without it.
-- Undo: supabase/undo/20261226000052_examiner_notes.sql
--
-- What the examiner report says about a question ("many candidates forgot the unit"), one short text per question.
--  * Filled by tools/ingest/reports.py upload, with the importer's own account (content_editor). Staff can read it, students can't.
--  * marking_notes() hands the notes of one check to the marker, next to marking_source() and with the same rules. They help with
--    the words of the feedback; the mark scheme alone decides the marks.
--  * Kept by paper key and question number (paper_key_of, migration 051), so the notes can be there before the paper is in the
--    bank and survive a paper being imported again.
--  * Room: about 0.8 kB a question, so 20 MB if all 25,000 questions had one.

create table public.examiner_notes (
  id         uuid primary key default gen_random_uuid(),
  paper_key  text not null check (public.is_paper_key(paper_key)),
  question   text not null check (question ~ '^[1-9][0-9]?$'),
  note       text not null check (length(note) between 1 and 1200),
  source     text not null check (length(source) between 1 and 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint examiner_notes_one_each unique (paper_key, question)
);
comment on table public.examiner_notes is 'Per question: what the examiner report says students did wrong. For the marking AI, never shown to students as it is.';
comment on column public.examiner_notes.source is 'File name of the report the note comes from.';

create trigger set_updated_at before update on public.examiner_notes for each row execute function public.set_updated_at();
-- not on insert: thousands come in at once and the log would hold a second copy of all of them
create trigger audit_row_change after update or delete on public.examiner_notes for each row execute function public.audit_row_change();

alter table public.examiner_notes enable row level security;
revoke all on public.examiner_notes from public, anon, authenticated;
grant select, insert, update, delete on public.examiner_notes to authenticated;
create policy staff_read on public.examiner_notes for select to authenticated using ((select public.is_staff()));
create policy editor_insert on public.examiner_notes for insert to authenticated with check ((select public.is_staff(array['content_editor']::public.staff_role[])));
create policy editor_update on public.examiner_notes for update to authenticated using ((select public.is_staff(array['content_editor']::public.staff_role[]))) with check ((select public.is_staff(array['content_editor']::public.staff_role[])));
create policy editor_delete on public.examiner_notes for delete to authenticated using ((select public.is_staff(array['content_editor']::public.staff_role[])));

-- {"3": "(a) Many candidates ..."}: the notes of a check, by the same keys as marking_source. {} when there are none.
create function public.marking_notes(p_submission uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp'
as $function$
declare
  v_sub public.marking_submissions;
begin
  if auth.uid() is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if not (public.is_staff() or public.has_entitlement(auth.uid(), 'ai.grading')) then
    raise exception 'this is a premium feature' using errcode = '42501';
  end if;
  select * into v_sub from public.marking_submissions where id = p_submission and user_id = auth.uid();
  if not found then raise exception 'submission not found' using errcode = 'P0002'; end if;

  return coalesce((
    select jsonb_object_agg(x.ord::text, n.note)
    from (  -- the same questions with the same numbers as in marking_source
      select i.position::int as ord, i.question_id as qid
      from public.generated_paper_items i where i.paper_id = v_sub.generated_paper_id
      union all
      select row_number() over (order by q2.sort_order)::int, q2.id
      from public.questions q2 where q2.exam_paper_id = v_sub.exam_paper_id and q2.status = 'approved'
    ) x
    join public.questions q on q.id = x.qid and q.status = 'approved'
    join public.exam_papers ep on ep.id = q.exam_paper_id
    join public.exam_sessions es on es.id = ep.session_id
    join public.syllabus_versions sv on sv.id = ep.syllabus_version_id
    join public.syllabuses sy on sy.id = sv.syllabus_id
    join public.examiner_notes n on n.question = q.question_number
      and n.paper_key = public.paper_key_of(sy.code, es.year,
            -- exam_sessions.series is free text: older rows can have the long name
            case es.series when 'January' then 'Jan' when 'February/March' then 'Feb/Mar' when 'May/June' then 'May/Jun'
                           when 'October/November' then 'Oct/Nov' else es.series end,
            ep.paper_number, ep.variant)), '{}'::jsonb);
end
$function$;
revoke all on function public.marking_notes(uuid) from public, anon, authenticated;
grant execute on function public.marking_notes(uuid) to authenticated;
