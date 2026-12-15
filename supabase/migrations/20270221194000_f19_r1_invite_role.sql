-- F19-R1 (F-19 review, #381): an admin could make admins by inviting them. Admins may create invites,
-- the invite carried any role but owner, and join_space granted it as written. That got around A-07,
-- where only the owner changes roles (and becoming an admin ends a member's fee).
-- Now only an owner may create an invite above member, and join_space grants a role above member only
-- when the invite's maker is still an active owner of that Space; otherwise the joiner is a member.

drop policy invites_insert on public.invites;
create policy invites_insert on public.invites for insert to authenticated
  with check (private.has_role(space_id, '{owner,admin}')
              and created_by = (select private.current_user_id())
              and (role = 'member' or private.has_role(space_id, '{owner}')));

create or replace function public.join_space(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_invite public.invites%rowtype;
  v_space_status text;
  v_member_status text;
  v_membership_id uuid;
  v_role public.space_role;
begin
  if v_user is null then
    raise exception 'not_signed_in' using errcode = '42501';
  end if;

  select * into v_invite from public.invites where code = p_code for update;
  if not found or v_invite.revoked_at is not null then
    raise exception 'invite_not_found';
  end if;
  if v_invite.expires_at is not null and v_invite.expires_at <= now() then
    raise exception 'invite_expired';
  end if;

  select status into v_space_status from public.spaces where id = v_invite.space_id;
  if v_space_status is distinct from 'active' then
    raise exception 'space_closed';
  end if;

  select id, status into v_membership_id, v_member_status
    from public.memberships
   where space_id = v_invite.space_id and user_id = v_user
     for update;

  -- Opening the link again is harmless and does not use up the invite.
  if v_member_status = 'active' then
    return v_invite.space_id;
  end if;
  if v_member_status = 'removed' then
    raise exception 'removed';
  end if;
  if v_invite.max_uses is not null and v_invite.use_count >= v_invite.max_uses then
    raise exception 'invite_used_up';
  end if;

  -- F19-R1: a role above member comes only from an invite an owner of this Space made, and who is
  -- still its owner. An admin's invite, or one whose maker was demoted or has gone, joins as a member.
  v_role := case
    when v_invite.role = 'member' then 'member'::public.space_role
    when v_invite.created_by is not null and exists (
      select 1 from public.memberships m
       where m.space_id = v_invite.space_id and m.user_id = v_invite.created_by
         and m.status = 'active' and m.role = 'owner') then v_invite.role
    else 'member'::public.space_role
  end;

  if v_member_status = 'left' then
    update public.memberships
       set status = 'active', role = v_role
     where id = v_membership_id;
  else
    insert into public.memberships (space_id, user_id, role)
    values (v_invite.space_id, v_user, v_role)
    returning id into v_membership_id;
  end if;

  update public.invites set use_count = use_count + 1 where id = v_invite.id;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (
    v_invite.space_id, v_user, 'membership.join', 'memberships', v_membership_id,
    jsonb_build_object('invite_id', v_invite.id, 'role', v_role, 'invite_role', v_invite.role, 'rejoined', v_member_status = 'left')
  );

  return v_invite.space_id;
end;
$$;

revoke execute on function public.join_space(text) from public, anon;
grant execute on function public.join_space(text) to authenticated;
