-- public.join_space(p_code text, p_friend text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261201150000_join_space.sql
--   20270221194000_f19_r1_invite_role.sql
--   20270221820000_invite_1_friend_invites.sql
--   20270222160000_join_direct.sql

CREATE OR REPLACE FUNCTION public.join_space(p_code text, p_friend text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_invite public.invites%rowtype;
  v_role public.space_role;
  v_done text;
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

  v_done := private.join_membership(v_invite.space_id, v_user, v_role,
    jsonb_build_object('invite_id', v_invite.id, 'invite_role', v_invite.role), p_friend,
    case when v_invite.max_uses is not null and v_invite.use_count >= v_invite.max_uses then 'invite_used_up' end);
  if v_done <> 'already' then
    update public.invites set use_count = use_count + 1 where id = v_invite.id;
  end if;

  return v_invite.space_id;
end;
$function$;
