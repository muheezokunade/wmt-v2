-- ADMIN-WRITES. Who is in a group, and its invites, change only through the app's own functions, which hold the rules
-- (who may do it, a reason, the money, what the owner alone may do) and keep the record. No screen writes them directly.
drop policy if exists memberships_update on public.memberships;
revoke update on public.memberships from anon, authenticated;
revoke update (status) on public.memberships from anon, authenticated;

drop policy if exists invites_insert on public.invites;
drop policy if exists invites_update on public.invites;
revoke insert, update on public.invites from anon, authenticated;
revoke insert (space_id, role, max_uses, expires_at), update (revoked_at) on public.invites from anon, authenticated;
