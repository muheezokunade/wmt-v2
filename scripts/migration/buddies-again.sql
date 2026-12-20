-- BUDDIES-AGAIN (Reviewer, 20 Dec): bring moved members' old-app buddies across after the move.
-- The move (20 Dec, 00:00) skipped buddy pairs that broke v2's rules at that moment: 9 because a member had no
-- gender on record, 1 across genders. This recreates every old active buddy pair (Muheez: "just pair people using
-- this relationship"); a member with no gender takes their buddy's. A one-off for production; safe to run again.
--
-- A pair is made when, for an active old-app buddy relationship:
--   * both members have moved (migration.id_map 'users') and the pair isn't already made ('pairs'),
--   * both are in the same v2 family today and not of different recorded genders (DEC-16, DEC-25),
--   * neither already has a current buddy in v2 (an admin may have paired them by hand since).
-- Everything else is listed so an admin can act: different genders, different families, already paired.
-- First names only; no emails or ids.
--
-- How to run (production's SQL Editor):
--   1. Run the whole file as it is. The dry run changes nothing and ends with an error starting "DRY RUN" that
--      lists what it would make and what still needs an admin.
--   2. Change 'no' to 'yes' on the next line and run it again.
select set_config('buddies_again.apply', coalesce(nullif(current_setting('buddies_again.apply', true), ''), 'no'), false) as apply;

do $$
declare
  v_apply boolean := current_setting('buddies_again.apply') = 'yes';
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  r record;
  ua uuid; ub uuid; fa uuid; fb uuid; ga text; gb text; na text; nb text;
  v_new uuid;
  v_made int := 0;
  v_lines text[] := '{}';
begin
  for r in
    select b.id::text as old_id, b.user_one_id as a, b.user_two_id as b,
           (b.started_at at time zone 'Africa/Lagos')::date as started_on
      from migration.old_buddy_relationships b
     where b.status = 'active'
       and migration.new_id('pairs', b.id::text) is null
  loop
    ua := migration.new_id('users', r.a::text);
    ub := migration.new_id('users', r.b::text);
    continue when ua is null or ub is null;   -- one of them hasn't moved yet

    select family_id into fa from public.buddy_family_members where space_id = v_space and user_id = ua and left_on is null;
    select family_id into fb from public.buddy_family_members where space_id = v_space and user_id = ub and left_on is null;
    select gender, coalesce(first_name, 'someone') into ga, na from public.profiles where id = ua;
    select gender, coalesce(first_name, 'someone') into gb, nb from public.profiles where id = ub;

    -- Muheez, 20 Dec: "Just pair people using this relationship." Old-app buddies are same-gender pairs, so a
    -- member with no gender on record takes their buddy's. Both unknown: paired anyway, genders left for an admin.
    if (ga is null) <> (gb is null) then
      if v_apply then
        update public.profiles set gender = coalesce(ga, gb) where id = case when ga is null then ua else ub end and gender is null;
      end if;
      v_lines := v_lines || format('gender set from their buddy: %s is a %s', case when ga is null then na else nb end, coalesce(ga, gb));
      ga := coalesce(ga, gb); gb := ga;
    elsif ga is null and gb is null then
      v_lines := v_lines || format('paired, but neither has a gender yet (set it in Admin > Members): %s + %s', na, nb);
    end if;
    if ga is distinct from gb then
      v_lines := v_lines || format('different genders, pair by hand: %s + %s', na, nb);
      continue;
    end if;
    if fa is null or fa is distinct from fb then
      v_lines := v_lines || format('different families, pair by hand: %s + %s', na, nb);
      continue;
    end if;
    if exists (select 1 from public.buddy_pairs p
                where p.space_id = v_space and p.kind = 'buddy' and p.ended_on is null
                  and (ua in (p.member_a, p.member_b) or ub in (p.member_a, p.member_b))) then
      v_lines := v_lines || format('already has a buddy in v2, left as is: %s + %s', na, nb);
      continue;
    end if;

    if v_apply then
      insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
      values (v_space, fa, least(ua, ub), greatest(ua, ub), 'buddy', coalesce(r.started_on, private.member_today(ua)))
      returning id into v_new;
      perform migration.remember('pairs', r.old_id, v_new);
      delete from migration.issues where kind = 'pair_breaks_rules' and old_table = 'buddy_relationships' and old_id = r.old_id;
    end if;
    v_made := v_made + 1;
    v_lines := v_lines || format('%s: %s + %s', case when v_apply then 'made' else 'would make' end, na, nb);
  end loop;

  if v_apply then
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (v_space, null, 'migration.buddies_again', 'buddy_pairs', null, jsonb_build_object('made', v_made));
    raise notice E'Buddy pairs made: %\n%', v_made, array_to_string(v_lines, E'\n');
  else
    raise exception E'DRY RUN (nothing changed). Would make % buddy pairs.\n%', v_made,
      coalesce(nullif(array_to_string(v_lines, E'\n'), ''), 'Nothing to do: every old active buddy pair is already in v2.');
  end if;
end $$;
