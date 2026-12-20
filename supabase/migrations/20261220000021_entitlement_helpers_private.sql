-- Entitlement helpers answer "does user X have feature Y". Signed-out visitors have no reason to
-- ask that about anyone, and nobody needs to call user_plan_ids or entitlement_limit through the
-- API: RLS policies (all "to authenticated") call has_entitlement, and the SECURITY DEFINER RPCs
-- (my_account, paper_render_data ...) call the rest as their owner.
revoke execute on function public.user_plan_ids(uuid) from public, anon, authenticated;
revoke execute on function public.entitlement_limit(uuid, text) from public, anon, authenticated;
revoke execute on function public.has_entitlement(uuid, text) from public, anon;
grant execute on function public.has_entitlement(uuid, text) to authenticated, service_role;
grant execute on function public.user_plan_ids(uuid) to service_role;
grant execute on function public.entitlement_limit(uuid, text) to service_role;
