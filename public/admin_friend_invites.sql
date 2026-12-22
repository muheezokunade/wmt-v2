-- public.admin_friend_invites(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221820000_invite_1_friend_invites.sql

CREATE OR REPLACE FUNCTION public.admin_friend_invites(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.has_role(p_space, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'reward', private.friend_reward(),
    'invites', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', i.id,
               'inviter', coalesce(nullif(btrim(a.first_name), ''), 'Member'),
               'friend', coalesce(nullif(btrim(b.first_name), ''), 'Member'),
               'status', i.status, 'joined_at', i.joined_at, 'rewarded_at', i.rewarded_at, 'refunded_at', i.refunded_at,
               'coins', coalesce((select sum(l.amount) from public.coin_ledger l
                                   where l.space_id = i.space_id and l.user_id = i.inviter_id
                                     and (l.key = 'invite:' || i.invitee_id or l.key like 'invite:' || i.invitee_id || ':c%')), 0))
             order by i.joined_at desc)
        from public.friend_invites i
        join public.profiles a on a.id = i.inviter_id
        join public.profiles b on b.id = i.invitee_id
       where i.space_id = p_space), '[]'::jsonb),
    'registrations', coalesce((
      select jsonb_agg(jsonb_build_object(
               'first_name', r.first_name, 'season', r.season, 'created_at', r.created_at,
               'inviter', coalesce(nullif(btrim(p.first_name), ''), 'Member'))
             order by r.created_at desc)
        from public.website_registrations r
        join public.friend_codes c on c.space_id = r.space_id and c.code = r.friend_code
        join public.profiles p on p.id = c.user_id
       where r.space_id = p_space), '[]'::jsonb));
end;
$function$;
