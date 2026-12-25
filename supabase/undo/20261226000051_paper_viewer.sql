-- Takes migration 20261226000051_paper_viewer.sql out again. Put the older version of the site back first.
-- This deletes what students saved in the viewer: ticks, bookmarks, mocks, drawings and paper reports, and the times,
-- marks and grade boundaries editors typed in. Nothing else on the site is touched. All or nothing.
begin;
drop function public.paper_view(uuid), public.my_papers(uuid), public.paper_progress_set(text, boolean, boolean),
  public.mock_start(text, int, int), public.mock_finish(uuid, text), public.mock_set_mark(uuid, int),
  public.annotations_save(text, text, int, jsonb, int), public.report_paper(uuid, text, int, text),
  public.paper_reports_resolve(uuid[], text), public.paper_known_facts(text), public.mock_json(public.mock_attempts),
  public.annotation_space_full(), public.paper_key_of(text, int, text, text, text);
drop table public.paper_facts, public.grade_boundaries, public.paper_progress, public.mock_attempts, public.paper_annotations, public.paper_reports;
drop function public.is_paper_key(text), public.is_session_key(text), public.grade_rows_ok(jsonb, int);
commit;
