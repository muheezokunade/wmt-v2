-- JOIN-DIRECT (Reviewer, #27 22 Dec; Muheez: at launch "people can just sign up directly there and then continue their
-- life"). A signed-in person joins the one group whose season is open, with no invite link: public.join_open_season.
-- It is refused while sign-ups are closed, always joins as a member, and needs the place saved on the Join page (which
-- holds the WhatsApp number families use), for the same email. Every rule join_space has (removed, left, already in,
-- the friend's code, the audit log) now lives in one private function that both use, so the two can't drift apart.
-- A deactivated member (DEACTIVATE, #723) is brought back by an admin, not by joining again; until #723 is in, no
-- membership has that status and nothing changes for anyone.

-- One person into one group, after the caller's own checks. p_refuse: raised instead of joining, unless she is
-- already in (opening the link again stays harmless). Returns 'already', 'joined' or 'rejoined'.
create function private.join_membership(p_space uuid, p_user uuid, p_role public.space_role, p_details jsonb,
                                        p_friend text default null, p_refuse text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_space_status text;
  v_membership_id uuid;
  v_member_status text;
begin
  select status into v_space_status from public.spaces where id = p_space;
  if v_space_status is distinct from 'active' then
    raise exception 'space_closed';
  end if;

  select id, status into v_membership_id, v_member_status
    from public.memberships
   where space_id = p_space and user_id = p_user
     for update;

  if v_member_status = 'active' then
    return 'already';
  end if;
  if v_member_status = 'removed' then
    raise exception 'removed';
  end if;
  if v_member_status = 'deactivated' then
    raise exception 'deactivated';
  end if;
  if p_refuse is not null then
    raise exception '%', p_refuse;
  end if;

  if v_member_status = 'left' then
    update public.memberships set status = 'active', role = p_role where id = v_membership_id;
  else
    insert into public.memberships (space_id, user_id, role)
    values (p_space, p_user, p_role)
    returning id into v_membership_id;
    -- INVITE-1: only a first join records who invited her.
    perform private.record_friend_invite(p_space, p_user, p_friend);
  end if;

  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, p_user, 'membership.join', 'memberships', v_membership_id,
          coalesce(p_details, '{}'::jsonb) || jsonb_build_object('role', p_role, 'rejoined', v_member_status = 'left'));

  return case when v_member_status = 'left' then 'rejoined' else 'joined' end;
end;
$$;
revoke execute on function private.join_membership(uuid, uuid, public.space_role, jsonb, text, text) from public, anon, authenticated;

-- join_space: the same rules as before, now through join_membership.
create or replace function public.join_space(p_code text, p_friend text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

-- JOIN-DIRECT: the signed-in caller joins the group whose season is open (WMT's 2027 at launch), as a member.
create function public.join_open_season(p_season text, p_friend text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_space uuid;
  v_email text;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if exists (select 1 from public.profiles where id = v_user and deletion_requested_at is not null) then
    raise exception 'deletion_requested' using errcode = 'P0001';
  end if;
  -- The same rule as season_open and register_website_season: exactly one active group has the season open.
  select case when count(*) = 1 then min(sp.id::text)::uuid end into v_space
    from public.spaces sp join public.space_settings ss on ss.space_id = sp.id
   where sp.status = 'active' and p_season = any (ss.open_seasons);
  if v_space is null then raise exception 'season_unavailable' using errcode = '22023'; end if;

  -- Her place on the Join page, for the email she signed in with: it holds the WhatsApp number her family uses.
  select lower(btrim(email)) into v_email from auth.users where id = v_user;
  perform private.join_membership(v_space, v_user, 'member',
    jsonb_build_object('via', 'season', 'season', p_season), p_friend,
    case when not exists (select 1 from public.website_registrations r
                           where r.space_id = v_space and r.season = p_season and r.email = v_email) then 'place_needed' end);
  return v_space;
end;
$$;
revoke execute on function public.join_open_season(text, text) from public, anon;
grant execute on function public.join_open_season(text, text) to authenticated;
