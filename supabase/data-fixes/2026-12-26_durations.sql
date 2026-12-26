-- Time for the 15 papers without one. Each value was also read on the paper's own front page
-- (4BS1, YMA01, YPH11: page 2 or 3, behind an erratum notice). 15 rows the first time, 0 after.
begin;
-- 0417 2024 Oct/Nov paper 1 variant 2: agrees with 2023 May/Jun, 2023 Oct/Nov, 2024 May/Jun (80 marks, 90 min)
update public.exam_papers set duration_minutes = 90 where id = '7d6de774-cdac-42f3-907b-8d2deae99088' and duration_minutes is null;
-- 0417 2025 May/Jun paper 1 variant 2: agrees with same as above
update public.exam_papers set duration_minutes = 90 where id = '98669019-4be3-4363-a122-3f84e55d0dc6' and duration_minutes is null;
-- 0417 2025 Oct/Nov paper 1 variant 2: agrees with same as above
update public.exam_papers set duration_minutes = 90 where id = '5cdc953c-58e2-4a2c-a268-adf588a48a83' and duration_minutes is null;
-- 0450 2024 Oct/Nov paper 1 variant 2: agrees with 2021-2024 May/Jun sessions (80 marks, 90 min)
update public.exam_papers set duration_minutes = 90 where id = 'c8f4230f-e5eb-43d0-9007-ad2f35e7836b' and duration_minutes is null;
-- 0450 2025 May/Jun paper 1 variant 2: agrees with same as above
update public.exam_papers set duration_minutes = 90 where id = '87bae53c-0eda-45eb-9631-5901d4e22b7b' and duration_minutes is null;
-- 0450 2025 Oct/Nov paper 1 variant 2: agrees with same as above
update public.exam_papers set duration_minutes = 90 where id = 'c88ec934-1feb-4643-a462-ae3b8bbdb08d' and duration_minutes is null;
-- 2281 2023 Oct/Nov paper 1 variant 2: agrees with 2023 May/Jun, 2024 May/Jun, 2024 Oct/Nov (30 marks, 45 min)
update public.exam_papers set duration_minutes = 45 where id = 'c07d5bea-3d2f-426d-8c75-dc75a70f41c5' and duration_minutes is null;
-- 4BS1 2025 May/Jun paper 1 variant R: agrees with 2025 May/Jun, 2024 May/Jun, 2024 Oct/Nov (80 marks, 90 min)
update public.exam_papers set duration_minutes = 90 where id = '453a8fed-2705-43b4-99c1-581f2893ebc1' and duration_minutes is null;
-- 5014 2025 Oct/Nov paper 1 variant 2: agrees with 2024 May/Jun, 2024 Oct/Nov, 2025 May/Jun (80 marks, 105 min)
update public.exam_papers set duration_minutes = 105 where id = 'd5be5c2f-9106-4268-b954-a7110fff050e' and duration_minutes is null;
-- 5054 2025 May/Jun paper 3 variant 2: agrees with 2023 May/Jun, 2024 May/Jun, 2024 Oct/Nov (40 marks, 90 min)
update public.exam_papers set duration_minutes = 90 where id = 'd7ae02b1-7aed-4d1c-8a34-a75da341a037' and duration_minutes is null;
-- 8291 2025 Oct/Nov paper 2 variant 2: agrees with 2024 May/Jun, 2024 Oct/Nov, 2025 May/Jun (80 marks, 105 min); 2021 printed 90 min, the older format
update public.exam_papers set duration_minutes = 105 where id = '4b3bfe52-357e-456f-ac04-238e1f61502e' and duration_minutes is null;
-- 9708 2025 Oct/Nov paper 2 variant 2: agrees with 2024 May/Jun, 2024 Oct/Nov, 2025 May/Jun (60 marks, 120 min); 2021-2022 were 40 marks, 90 min
update public.exam_papers set duration_minutes = 120 where id = '256400d8-c407-4811-ba1c-62cda3c667c8' and duration_minutes is null;
-- YMA01 2025 Jan paper WME01: agrees with 2024 May/Jun, 2024 Oct/Nov, 2025 May/Jun (75 marks, 90 min)
update public.exam_papers set duration_minutes = 90 where id = '9c7928e1-d92c-4465-8405-83cc78d21036' and duration_minutes is null;
-- YPH11 2025 May/Jun paper WPH15: agrees with 2024 May/Jun, 2024 Oct/Nov, 2025 Jan (90 marks, 105 min)
update public.exam_papers set duration_minutes = 105 where id = 'a6bfce9b-046c-4a95-8464-38970993712d' and duration_minutes is null;
-- YPH11 2021 May/Jun paper WPH16: agrees with 2021 Jan, 2021 Oct/Nov, 2022 Jan (50 marks, 80 min)
update public.exam_papers set duration_minutes = 80 where id = 'fd644c07-f581-4924-a14f-9328cf162e81' and duration_minutes is null;
commit;
