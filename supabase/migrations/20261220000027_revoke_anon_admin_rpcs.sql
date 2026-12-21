-- The free-premium admin functions (migration 023) check is_staff() inside, but anonymous visitors
-- should not even be able to call them. Signed-in users keep EXECUTE; the checks stay in place.
revoke all on function public.admin_grant_premium(uuid, integer, text, text) from public, anon;
revoke all on function public.admin_invite_premium(text[], integer, text, text) from public, anon;
revoke all on function public.admin_list_grants(text) from public, anon;
revoke all on function public.admin_list_users(text, integer, integer) from public, anon;
revoke all on function public.admin_revoke_invite(uuid) from public, anon;
revoke all on function public.admin_revoke_premium(uuid) from public, anon;
grant execute on function public.admin_grant_premium(uuid, integer, text, text) to authenticated;
grant execute on function public.admin_invite_premium(text[], integer, text, text) to authenticated;
grant execute on function public.admin_list_grants(text) to authenticated;
grant execute on function public.admin_list_users(text, integer, integer) to authenticated;
grant execute on function public.admin_revoke_invite(uuid) to authenticated;
grant execute on function public.admin_revoke_premium(uuid) to authenticated;
