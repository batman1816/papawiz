-- One model per AI task. A task with no model of its own uses the 'generate' model.
alter type public.ai_purpose add value if not exists 'solution';
alter type public.ai_purpose add value if not exists 'grade';

drop function if exists public.ai_active_config();

create or replace function public.ai_active_config(p_purpose text default 'generate')
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v jsonb;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if not (public.is_staff() or public.has_entitlement(auth.uid(), 'ai.generate') or public.has_entitlement(auth.uid(), 'ai.answers')) then
    raise exception 'this is a premium feature' using errcode = '42501';
  end if;

  select jsonb_build_object('provider', c.provider, 'model', c.model) into v
  from public.ai_provider_configs c
  where c.is_active and c.purpose::text = p_purpose
  limit 1;

  if v is null and p_purpose <> 'generate' then
    select jsonb_build_object('provider', c.provider, 'model', c.model) into v
    from public.ai_provider_configs c
    where c.is_active and c.purpose::text = 'generate'
    limit 1;
  end if;
  return v;
end
$function$;

revoke all on function public.ai_active_config(text) from public, anon;
grant execute on function public.ai_active_config(text) to authenticated;
