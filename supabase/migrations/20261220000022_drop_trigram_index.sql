-- Free-tier budget (decision D-110): the trigram index on questions.search_text was the largest
-- object in the database (~35% of question-bank size) and nothing uses it. Question search uses
-- the full-text index questions_search_idx. Re-create it on a paid plan if fuzzy search is needed.
drop index if exists public.questions_search_text_trgm_idx;
