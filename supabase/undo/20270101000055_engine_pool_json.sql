-- Takes migration 20270101000055_engine_pool_json.sql out again. Put a version of the site from before it back first.
drop function public.engine_pool_json(uuid);
