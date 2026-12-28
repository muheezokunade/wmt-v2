-- public.set_buddy_pair(p_family uuid, p_one uuid, p_two uuid, p_kind text, p_ends uuid[])
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261205090000_buddy_families.sql
--   20270222390000_family_turns.sql
--   20270222920000_solo.sql

CREATE OR REPLACE FUNCTION public.set_buddy_pair(p_family uuid, p_one uuid, p_two uuid, p_kind text DEFAULT 'buddy'::text, p_ends uuid[] DEFAULT NULL::uuid[])
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_space uuid;
  v_a uuid := least(p_one, p_two);
  v_b uuid := greatest(p_one, p_two);
  v_today date;
  v_gender_a text;
  v_gender_b text;
  v_id uuid;
begin
  select space_id into v_space from public.buddy_families where id = p_family and archived_at is null;
  if v_space is null then raise exception 'family_not_found'; end if;
  perform private.require_admin(v_space);
  perform pg_advisory_xact_lock(hashtextextended('family-places:' || p_family, 0));   -- FAMILY-TURNS
  perform pg_advisory_xact_lock(hashtextextended('buddy-pairs:' || v_space, 0));   -- SOLO: one buddy each, across the group
  if p_kind not in ('buddy', 'support') then raise exception 'bad_kind'; end if;
  if v_a = v_b then raise exception 'same_person'; end if;
  if (select count(*) from public.buddy_family_members
       where family_id = p_family and user_id in (v_a, v_b) and left_on is null) <> 2 then
    raise exception 'not_in_family';
  end if;
  select gender into v_gender_a from public.profiles where id = v_a;
  select gender into v_gender_b from public.profiles where id = v_b;
  if p_kind = 'buddy' and (v_gender_a is null or v_gender_b is null) then raise exception 'gender_unknown'; end if;
  if p_kind = 'buddy' and v_gender_a <> v_gender_b then raise exception 'mixed_gender_buddies'; end if;

  v_today := private.member_today(v_a);
  if p_kind = 'buddy' then
    -- FAMILY-TURNS: never end a pair the admin wasn't shown.
    if p_ends is not null and exists (
      select 1 from public.buddy_pairs
       where space_id = v_space and kind = 'buddy' and ended_on is null
         and (member_a in (v_a, v_b) or member_b in (v_a, v_b)) and id <> all (p_ends)) then
      raise exception 'pair_changed' using errcode = 'P0001';
    end if;
    update public.buddy_pairs set ended_on = v_today
     where space_id = v_space and kind = 'buddy' and ended_on is null
       and (member_a in (v_a, v_b) or member_b in (v_a, v_b));
  end if;
  insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
  values (v_space, p_family, v_a, v_b, p_kind, v_today)
  returning id into v_id;
  perform private.family_audit(v_space, 'family.set_' || p_kind, p_family, jsonb_build_object('member_a', v_a, 'member_b', v_b));
  return v_id;
end;
$function$;
