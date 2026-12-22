-- private.record_friend_invite(p_space uuid, p_invitee uuid, p_code text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221820000_invite_1_friend_invites.sql

CREATE OR REPLACE FUNCTION private.record_friend_invite(p_space uuid, p_invitee uuid, p_code text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_inviter uuid;
  v_id uuid;
begin
  if v_code !~ '^[A-HJ-NP-Z2-9]{8}$' then return false; end if;
  if not coalesce((select friend_invites from public.space_settings where space_id = p_space), false) then return false; end if;
  select user_id into v_inviter from public.friend_codes where space_id = p_space and code = v_code;
  -- An unknown code, a code from another Space, or her own: the join still works; no inviter is recorded.
  if v_inviter is null or v_inviter = p_invitee then return false; end if;
  if not exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = v_inviter and m.status = 'active') then
    return false;
  end if;
  -- A member moved from the old app isn't a new friend.
  if exists (select 1 from migration.id_map i where i.new_id = p_invitee) then return false; end if;
  insert into public.friend_invites (space_id, inviter_id, invitee_id) values (p_space, v_inviter, p_invitee)
  on conflict (space_id, invitee_id) do nothing
  returning id into v_id;
  if v_id is null then return false; end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, p_invitee, 'friend_invite.joined', 'friend_invites', v_id, jsonb_build_object('inviter_id', v_inviter));
  return true;
end;
$function$;
