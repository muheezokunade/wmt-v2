-- A-07 (#336), roles: only the Space's owner changes a member's role, through an audited function.
--
-- Before: the memberships_update policy and the column grant on memberships.role let any admin update
-- roles directly through the API. An admin could promote a friend to admin (which also ends their
-- fee, through memberships_fee_exempt) or demote another admin, with only the generic row audit.
--
-- After: the API role has no update right on memberships.role. public.set_member_role changes it,
-- only for the Space's owner (owner counts only with the second factor, since F-10), never to or from
-- owner, only for an active member of that Space, with an audit line naming who, from and to.
-- Admins keep their right to update a membership's status. Scripts that run as postgres are unaffected.

revoke update (role) on public.memberships from authenticated;

create function public.set_member_role(p_space uuid, p_user uuid, p_role public.space_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.space_role;
begin
  if not private.has_role(p_space, '{owner}') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select role into v_old from public.memberships
   where space_id = p_space and user_id = p_user and status = 'active'
   for update;
  if not found then raise exception 'not_a_member' using errcode = 'P0001'; end if;
  -- Ownership is never handed over or taken away here.
  if p_role = 'owner' or v_old = 'owner' then raise exception 'owner_not_here' using errcode = 'P0001'; end if;
  if v_old = p_role then return; end if;

  update public.memberships set role = p_role where space_id = p_space and user_id = p_user;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'membership.role_changed', 'memberships', p_user,
          jsonb_build_object('from', v_old, 'to', p_role));
end;
$$;

revoke all on function public.set_member_role(uuid, uuid, public.space_role) from public, anon;
grant execute on function public.set_member_role(uuid, uuid, public.space_role) to authenticated;
