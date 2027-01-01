-- Removes exactly the rows added by 2027-01-01_topics.sql.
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
delete from public.question_topics t
 using pick, public.questions q, public.syllabus_nodes n
 where t.question_id = pick.question_id and q.id = pick.question_id
   and n.syllabus_version_id = q.syllabus_version_id and n.code = pick.node_code
   and t.syllabus_node_id = n.id
   and t.source = 'admin' and t.confidence is null and t.is_primary;
commit;
