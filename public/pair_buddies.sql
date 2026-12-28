-- public.pair_buddies(p_space uuid, p_one uuid, p_two uuid, p_was uuid[])
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222920000_solo.sql

CREATE OR REPLACE FUNCTION public.pair_buddies(p_space uuid, p_one uuid, p_two uuid, p_was uuid[] DEFAULT '{}'::uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_a uuid := least(p_one, p_two);
  v_b uuid := greatest(p_one, p_two);
  v_today date := private.member_today(least(p_one, p_two));
  v_id uuid;
begin
  perform private.require_admin(p_space);
  perform pg_advisory_xact_lock(hashtextextended('buddy-pairs:' || p_space, 0));
  if v_a = v_b then raise exception 'same_person'; end if;
  if (select count(*) from public.memberships m where m.space_id = p_space and m.user_id in (v_a, v_b) and m.status = 'active'
        and (private.current_family(m.user_id, p_space) is not null or m.solo_since is not null)) <> 2 then
    raise exception 'not_placed' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.profiles where id in (v_a, v_b) and gender is null) then raise exception 'gender_unknown'; end if;
  if (select count(distinct gender) from public.profiles where id in (v_a, v_b)) <> 1 then raise exception 'mixed_gender_buddies'; end if;
  if exists (select 1 from public.buddy_pairs bp
              where bp.space_id = p_space and bp.kind = 'buddy' and bp.ended_on is null
                and (bp.member_a in (v_a, v_b) or bp.member_b in (v_a, v_b))
                and not (bp.member_a in (v_a, v_b) and bp.member_b in (v_a, v_b))
                and (case when bp.member_a in (v_a, v_b) then bp.member_b else bp.member_a end) <> all (coalesce(p_was, '{}'))) then
    raise exception 'pair_changed' using errcode = 'P0001';
  end if;
  update public.buddy_pairs set ended_on = v_today
   where space_id = p_space and kind = 'buddy' and ended_on is null and (member_a in (v_a, v_b) or member_b in (v_a, v_b));
  insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
  values (p_space, private.shared_place(p_space, v_a, v_b), v_a, v_b, 'buddy', v_today)
  returning id into v_id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'buddy_pair.set', 'buddy_pairs', v_id, jsonb_build_object('member_a', v_a, 'member_b', v_b));
  return v_id;
end;
$function$;
