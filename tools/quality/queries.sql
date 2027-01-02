-- The only reads the sorting needs. SELECTs only. Save each reply to its own file and give the files to
-- crop_text.py and sort_unchecked.py. Run query 1 in id ranges (about a quarter of the ids at a time:
-- change the two bounds), each reply is a few MB.

-- 1. unchecked questions
with b as (
  select q.* from public.questions q
  where q.status = 'needs_review'
    and q.id >= '00000000-0000-0000-0000-000000000000' and q.id <= '3fffffff-ffff-ffff-ffff-ffffffffffff'
), p as (
  select exam_paper_id pid, sum(total_marks) psum, count(*) pn, array_agg(sort_order order by sort_order) nums
  from public.questions where status <> 'rejected' and exam_paper_id in (select exam_paper_id from b) group by 1
)
select jsonb_agg(jsonb_build_object(
  'id', b.id, 'n', b.question_number, 'so', b.sort_order, 'm', b.total_marks, 'board', eb.name, 'code', sy.code,
  'subj', su.name, 'lvl', qu.name, 'yr', es.year, 'ser', es.series, 'pn', ep.paper_number, 'var', ep.variant,
  'ptot', ep.total_marks, 'psum', p.psum, 'nq', p.pn, 'nums', p.nums, 'src', b.source_document_id, 'pid', b.exam_paper_id,
  'type', (select slug from public.question_types t where t.id = b.primary_type_id),
  'duph', (select count(*) from public.questions o where o.id <> b.id and o.status = 'approved' and o.content_hash = b.content_hash),
  'parts', (select jsonb_agg(jsonb_build_array(x.display_label, x.marks, left(public.content_text(x.content), 600)) order by x.sort_order)
            from public.question_parts x where x.question_id = b.id),
  'ms', (select jsonb_agg(jsonb_build_array(m.marks, m.status, left(public.content_text(m.content), 1500), length(public.content_text(m.content)),
           (select jsonb_agg(distinct r[1]) from regexp_matches(public.content_text(m.content), '(?:^|\n)\s*(\d{1,2}(?:\([a-z]{1,4}\))+)', 'g') r)))
         from public.mark_schemes m where m.question_id = b.id),
  'ans', (select jsonb_agg(value_text) from public.answers a join public.question_parts x on x.id = a.part_id where x.question_id = b.id),
  'rv', (select jsonb_agg(jsonb_build_array(status, reason)) from public.review_items i where i.entity_type = 'question' and i.entity_id = b.id),
  'crop', (select jsonb_build_array(a.storage_path,
             (select jsonb_agg(jsonb_build_array(s -> 'page', s -> 'bbox', s ->> 'doc')) from jsonb_array_elements(a.meta -> 'segments') s))
           from public.question_assets a where a.question_id = b.id and a.kind = 'page_crop' limit 1),
  'msc', (select a.storage_path from public.question_assets a where a.question_id = b.id and a.kind = 'mark_scheme_crop' limit 1),
  'rep', (select count(*) from public.question_reports r where r.question_id = b.id and r.status = 'open')
)) as questions
from b
join public.syllabus_versions sv on sv.id = b.syllabus_version_id
join public.syllabuses sy on sy.id = sv.syllabus_id
join public.subjects su on su.id = sy.subject_id
join public.exam_boards eb on eb.id = sy.board_id
join public.qualifications qu on qu.id = sy.qualification_id
left join public.exam_papers ep on ep.id = b.exam_paper_id
left join public.exam_sessions es on es.id = ep.session_id
left join p on p.pid = b.exam_paper_id;

-- 2. the source papers to read the picture text from
select jsonb_agg(jsonb_build_array(d.id, d.provenance ->> 'source_url', d.sha256)) as documents
from public.source_documents d
where exists (select 1 from public.questions q where q.source_document_id = d.id and q.status = 'needs_review');
