-- private.left_group(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222260000_leave_group.sql

CREATE OR REPLACE FUNCTION private.left_group(p_space uuid, p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_family uuid;
  v_tomorrow date := private.member_today(p_user) + 1;
  v_member uuid;
begin
  update public.memberships set status = 'left' where space_id = p_space and user_id = p_user and status = 'active' returning id into v_member;
  if v_member is null then return; end if;
  update public.quran_circle_members set status = 'left', goal_week = null where space_id = p_space and user_id = p_user and status in ('active', 'pending');
  -- As when an admin takes someone out of a family: from tomorrow, theirs.
  update public.buddy_family_members set left_on = v_tomorrow where space_id = p_space and user_id = p_user and left_on is null returning family_id into v_family;
  update public.buddy_pairs set ended_on = v_tomorrow where space_id = p_space and ended_on is null and p_user in (member_a, member_b);
  if v_family is null then return; end if;
  perform private.queue_notification(p_space, f.user_id, 'system',
      left(coalesce(nullif(btrim(p.first_name), ''), 'Someone') || ' has left your family', 80),
      left('They’ve left ' || s.name || '.', 200), '/community', 'left-group:' || v_member || ':' || v_tomorrow)
     from public.buddy_family_members f
     join public.memberships m on m.space_id = f.space_id and m.user_id = f.user_id and m.status = 'active'
     join public.profiles p on p.id = p_user
     join public.spaces s on s.id = p_space
    where f.family_id = v_family and f.left_on is null;
end;
$function$;
