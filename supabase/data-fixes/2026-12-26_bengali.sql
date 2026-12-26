-- 4BN1 (Edexcel Bangla) paper 1, question 6: the paper prints "Total for Question 6 = 26 marks" and
-- offers three tasks (a), (b), (c) of 26 marks, the student does one. The importer added all three (78).
-- questions.total_marks is the sum of the part marks (trigger), so (b) and (c) get no marks of their own.
-- 9 questions, 18 part rows the first time, 0 after. (3204 paper 1 needs no change: 30 and 60 are printed.)
begin;
update public.question_parts p
   set marks = null
  from public.questions q
 where q.id = p.question_id
   and q.id in (
  '0df32c83-b204-49c9-85ed-ecb3cd7f4f58',
  '11678d91-6eb5-4083-9edf-0580e98d2a99',
  'a61598d6-b00a-4d29-a49e-4d10f7b2f0c5',
  'a5e77aed-97f9-4273-a606-02eb03e58b8f',
  '55892e39-f3dd-4295-b741-30c66261e0a5',
  'e1578e4d-5857-4378-b4ca-dd6d80985aee',
  '2e2162c6-7823-4435-936c-2f934278e238',
  'bb17e687-b5a7-44d8-98b3-bd309c6d8132',
  'e23883c5-74a6-4e3c-9dac-c87af1ce386d')
   and q.total_marks = 78
   and p.label in ('b', 'c') and p.marks = 26;
commit;
