-- Total marks of 11 papers whose front page the importer could not read (it stored the sum of the questions instead).
-- The new numbers are the boards' official maximum marks, and also what the papers' own front pages say.
update public.exam_papers e set total_marks = v.new from (values
  ('7d6de774-cdac-42f3-907b-8d2deae99088'::uuid, 0, 80),
  ('98669019-4be3-4363-a122-3f84e55d0dc6'::uuid, 0, 80),
  ('5cdc953c-58e2-4a2c-a268-adf588a48a83'::uuid, 0, 80),
  ('c8f4230f-e5eb-43d0-9007-ad2f35e7836b'::uuid, 0, 80),
  ('87bae53c-0eda-45eb-9631-5901d4e22b7b'::uuid, 0, 80),
  ('c88ec934-1feb-4643-a462-ae3b8bbdb08d'::uuid, 0, 80),
  ('c07d5bea-3d2f-426d-8c75-dc75a70f41c5'::uuid, 0, 30),
  ('d5be5c2f-9106-4268-b954-a7110fff050e'::uuid, 66, 80),
  ('d7ae02b1-7aed-4d1c-8a34-a75da341a037'::uuid, 0, 40),
  ('4b3bfe52-357e-456f-ac04-238e1f61502e'::uuid, 9, 80),
  ('256400d8-c407-4811-ba1c-62cda3c667c8'::uuid, 100, 60)
) v(id, old, new) where e.id = v.id and e.total_marks = v.old;
