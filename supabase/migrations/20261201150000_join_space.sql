-- F-06: join a Space by invite link (01 Engineering Design 5.6).
--
-- The only way a member adds themselves to a Space. Runs as the table owner so it can
-- write memberships, which members cannot insert directly (F-05 policies). The error
-- messages are stable words the app maps to wording (src/lib/spaces.ts).

create function public.join_space(p_code text)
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

  if v_member_status = 'left' then
    update public.memberships
       set status = 'active', role = v_invite.role
     where id = v_membership_id;
  else
    insert into public.memberships (space_id, user_id, role)
    values (v_invite.space_id, v_user, v_invite.role)
    returning id into v_membership_id;
  end if;

  update public.invites set use_count = use_count + 1 where id = v_invite.id;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (
    v_invite.space_id, v_user, 'membership.join', 'memberships', v_membership_id,
    jsonb_build_object('invite_id', v_invite.id, 'role', v_invite.role, 'rejoined', v_member_status = 'left')
  );

  return v_invite.space_id;
end;
$$;

revoke execute on function public.join_space(text) from public, anon;
grant execute on function public.join_space(text) to authenticated;
