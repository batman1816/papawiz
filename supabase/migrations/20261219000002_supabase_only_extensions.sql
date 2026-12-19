-- Extensions that exist on Supabase but usually not on a local PostgreSQL install.
-- Each one is attempted in its own sub-transaction; when it is unavailable the migration
-- logs a NOTICE and carries on, so the same migrations run locally and on Supabase.
--   pg_jsonschema : JSON Schema CHECK on question content (added conditionally in a later migration)
--   pgmq          : job queues for ingestion, rendering and AI generation
--   pg_cron       : scheduled jobs (Drive watch-channel renewal, reconciliation)

do $$
begin
  begin
    create extension if not exists pg_jsonschema with schema extensions;
  exception when others then
    raise notice 'pg_jsonschema not available, skipped: %', sqlerrm;
  end;

  begin
    create extension if not exists pgmq;
  exception when others then
    raise notice 'pgmq not available, skipped: %', sqlerrm;
  end;

  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron not available, skipped: %', sqlerrm;
  end;
end $$;

-- Job queues (only when pgmq is installed).
do $$
declare
  q text;
begin
  if exists (select 1 from pg_extension where extname = 'pgmq') then
    foreach q in array array['ingestion', 'render', 'ai_generation'] loop
      begin
        perform pgmq.create(q);
      exception when others then
        raise notice 'pgmq queue % not created: %', q, sqlerrm;
      end;
    end loop;
  else
    raise notice 'pgmq absent: queues ingestion, render, ai_generation not created';
  end if;
end $$;
