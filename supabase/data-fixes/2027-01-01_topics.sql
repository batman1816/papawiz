-- Primary topic for 16 approved questions that had none (33 had none; the other 17 mix several topics or have
-- no fitting topic, and stay as they are). Picked by looking at each question's picture.
-- source 'admin' (tools/topics/classify.py never replaces or clears admin rows), no confidence.
-- Only adds a row where the question still has no topic at all. Expected: 16 rows the first time, 0 after.
begin;
with pick(question_id, node_code) as (values
  ('a62d6c73-b2ef-4965-9ce5-268799018d65'::uuid,'7'),
  ('251ed3b2-d15c-4b8f-bff0-20f3e98d4f79'::uuid,'2'),
  ('d35905ef-a781-41c6-a749-765e0a335edb'::uuid,'7'),
  ('dd3b8cff-1e43-4e14-8fb9-bf5a565a227b'::uuid,'7'),
  ('b51a2cc6-f715-457f-a189-bc7da998b81c'::uuid,'38'),
  ('ae169005-377b-4670-9509-c1b7a93bc7ea'::uuid,'32'),
  ('618bfc9c-35ac-4a58-8755-f94c36730ec5'::uuid,'4'),
  ('f8c47732-fd14-4e63-ab79-d1bd8e940b56'::uuid,'4'),
  ('5ba7a875-842f-41ba-8d6d-940d4742b99e'::uuid,'5'),
  ('ecce37bc-5b36-460c-a46e-ed0379cc190a'::uuid,'3'),
  ('a4ed5165-ea67-41ee-b35a-adf8169fd641'::uuid,'3'),
  ('90f59626-d285-4da0-8afa-583676a68d08'::uuid,'5'),
  ('9794fab7-1b6a-4ddd-a790-d0b881f6c06d'::uuid,'3'),
  ('c038d0b7-0391-4b9a-b208-2fb693b65c22'::uuid,'16.3'),
  ('f14242cc-c7cc-4b14-94ea-6da6748b1d9b'::uuid,'14'),
  ('e47b798b-5ec5-4437-8603-fc301f0ed4d3'::uuid,'3')
)
insert into public.question_topics (question_id, syllabus_node_id, is_primary, confidence, source, derived_from_parts)
select q.id, n.id, true, null, 'admin', false
  from pick
  join public.questions q on q.id = pick.question_id
  join public.syllabus_nodes n on n.syllabus_version_id = q.syllabus_version_id and n.code = pick.node_code
 where q.status = 'approved'
   and not exists (select 1 from public.question_topics t where t.question_id = q.id);
commit;
