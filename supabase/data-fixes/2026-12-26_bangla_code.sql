-- Pearson's code for International GCSE Bangla is 4BA0 (4BN1 is Bangladesh Studies, another subject). Only the code was wrong.
update public.syllabuses set code = '4BA0' where id = '953d6aae-dd9b-4c93-927b-af454ce25fbf' and code = '4BN1';
select public.refresh_read_cache(true);
