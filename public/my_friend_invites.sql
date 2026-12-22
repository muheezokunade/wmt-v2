-- public.my_friend_invites(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221820000_invite_1_friend_invites.sql

CREATE OR REPLACE FUNCTION public.my_friend_invites(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'on', coalesce((select friend_invites from public.space_settings where space_id = p_space), false),
    'code', (select code from public.friend_codes where space_id = p_space and user_id = v_user),
    'reward', private.friend_reward(),
    'friends', coalesce((
      select jsonb_agg(jsonb_build_object(
               'first_name', coalesce(nullif(btrim(p.first_name), ''), 'A friend'),
               'status', i.status, 'joined_at', i.joined_at, 'rewarded_at', i.rewarded_at)
             order by i.joined_at desc)
        from public.friend_invites i join public.profiles p on p.id = i.invitee_id
       where i.space_id = p_space and i.inviter_id = v_user), '[]'::jsonb));
end;
$function$;
