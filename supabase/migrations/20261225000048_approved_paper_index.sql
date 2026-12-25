-- The past papers pages count approved questions per paper. This small index answers that without opening the questions.
create index if not exists questions_approved_paper_idx on public.questions (exam_paper_id) include (total_marks) where status = 'approved';
