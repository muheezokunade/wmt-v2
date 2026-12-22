-- public.set_member_role(p_space uuid, p_user uuid, p_role space_role)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221126000_a07_member_roles.sql

CREATE OR REPLACE FUNCTION public.set_member_role(p_space uuid, p_user uuid, p_role space_role)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
