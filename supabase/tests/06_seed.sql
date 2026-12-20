-- Seed data sanity: volume, spread, structure and consistency.
begin;
\ir _helpers.sql

do $$
declare
  v int;
begin
  select count(*) into v from public.questions where status = 'approved';
  assert v >= 120, format('expected >= 120 approved questions, got %s', v);

  -- every approved question is licensed, verified, marked as original sample content, has parts and topics
  assert not exists (select 1 from public.questions where status = 'approved' and (licence_status <> 'permitted' or verified_at is null)),
    'approved questions must be permitted and verified';
  assert not exists (select 1 from public.questions where provenance ->> 'source' is distinct from 'original sample written for testing'),
    'every seeded question must carry the original-sample provenance';
  assert not exists (select 1 from public.questions q where not exists (select 1 from public.question_parts p where p.question_id = q.id)),
    'every question needs parts';
  assert not exists (select 1 from public.questions q where not exists (select 1 from public.question_topics t where t.question_id = q.id)),
    'every question needs a topic';
  assert not exists (select 1 from public.questions q
                     where q.total_marks <> (select coalesce(sum(p.marks), 0) from public.question_parts p where p.question_id = q.id)),
    'question totals must equal the sum of part marks';

  -- spread over boards, subjects, difficulties and types
  assert (select count(distinct s.board_id) from public.questions q join public.syllabus_versions v on v.id = q.syllabus_version_id
          join public.syllabuses s on s.id = v.syllabus_id) = 2, 'questions from both boards';
  assert (select count(distinct difficulty_level_id) from public.questions where status = 'approved') = 3, 'all difficulties used';
  assert (select count(distinct primary_type_id) from public.questions where status = 'approved') >= 5, 'at least 5 question types used';
  assert (select min(c) from (select count(*) c from public.questions q join public.difficulty_levels d on d.id = q.difficulty_level_id
                                where q.status = 'approved' group by d.slug) x) >= 25, 'each difficulty has >= 25 questions';

  -- nested parts like 1(b)(i)
  assert exists (select 1 from public.question_parts where depth = 1 and display_label ~ '^\d+\([a-z]\)\([ivx]+\)$'),
    'nested sub-parts exist';
  -- LaTeX in content
  assert exists (select 1 from public.question_parts where content::text like '%"type": "math"%'), 'math inlines exist';
  -- every leaf part has an answer and a mark scheme with matching marks
  assert not exists (select 1 from public.question_parts p join public.questions q on q.id = p.question_id
                     where q.status = 'approved' and p.marks is not null
                       and (not exists (select 1 from public.answers a where a.part_id = p.id)
                            or not exists (select 1 from public.mark_schemes m where m.part_id = p.id and m.marks = p.marks))),
    'leaf parts need answers and mark schemes';

  -- academic structure (the sample boards; real reference boards come from the 018 migration)
  assert (select count(*) from public.exam_boards where name like '%(sample)') = 2, '2 sample boards';
  assert (select count(*) from public.qualifications q join public.exam_boards b on b.id = q.board_id
          where b.name like '%(sample)') = 2, '2 sample qualifications';
  assert (select count(*) from public.syllabuses s join public.exam_boards b on b.id = s.board_id
          where b.name like '%(sample)') = 2, '2 sample syllabuses';
  assert (select bool_and(c = 2) from (select count(*) c from public.syllabus_versions v
          join public.syllabuses s on s.id = v.syllabus_id join public.exam_boards b on b.id = s.board_id
          where b.name like '%(sample)' group by v.syllabus_id) x), '2 versions each';
  assert (select max(nlevel(path)) from public.syllabus_nodes) = 3, 'topic trees are 3 levels deep';
  assert (select array_agg(distinct year order by year) from public.exam_sessions) = array[2022, 2023, 2024, 2025], 'sessions 2022-2025';
  assert (select count(*) from public.exam_papers) >= 30, 'exam papers seeded';
  assert not exists (select 1 from public.exam_papers e
                     where e.total_marks <> (select sum(q.total_marks) from public.questions q where q.exam_paper_id = e.id)),
    'paper totals match their questions';
  assert (select count(*) from public.source_documents where external_file_id like 'fake-drive-%') = (select count(*) from public.source_documents),
    'Drive ids are fake';

  -- plans
  assert (select array_agg(slug order by slug) from public.plans) = array['free', 'premium'], 'plans';
  assert not exists (select 1 from public.plan_features f join public.plans p on p.id = f.plan_id where p.slug = 'free'),
    'free plan has no feature rows';

  -- validity: 2020–2022 questions were also judged valid for 2023–2025
  assert exists (select 1 from public.question_syllabus_validity qsv join public.questions q on q.id = qsv.question_id
                 where qsv.syllabus_version_id <> q.syllabus_version_id and qsv.status = 'valid'),
    'cross-version validity rows exist';
end $$;

rollback;
