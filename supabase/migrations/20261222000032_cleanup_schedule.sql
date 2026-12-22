-- Hourly deletion of student photos (edge function cleanup-student-work). The schedule itself is created on the
-- live project only, because it needs pg_cron, pg_net and the project's own URL and public (anon) key:
--
--   create extension if not exists pg_net;
--   select cron.schedule('cleanup-student-work', '17 * * * *', $$
--     select net.http_post(url := 'https://<ref>.supabase.co/functions/v1/cleanup-student-work',
--       headers := jsonb_build_object('Authorization', 'Bearer <anon key>', 'Content-Type', 'application/json')) $$);
select 1;
