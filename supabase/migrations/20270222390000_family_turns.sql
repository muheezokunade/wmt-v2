-- FAMILY-TURNS (launch night, #27, 23 Dec): two admins working on one family at the same moment take turns.
--
-- Adding a member counts who is in the family and then adds them; pairing ends the old pair and then makes the new one.
-- Two admins at once each saw the family as it was before the other: six people added together to a family of 8 made 14
-- (the limit is 10, DEC-25), and one member ended up with two live buddies. reactivate_member already takes a lock on the
-- family's places (166000). The same lock, in the three functions that didn't have it. No rule and no row changes.
--
-- And pairing someone ends the pair they have. If another admin made that pair since this one's page loaded, it ended
-- without either of them knowing. The page now sends the pairs it said would end (p_ends); any other is refused
-- (pair_changed). A page from before this sends nothing and works as it did.
drop function if exists pg_temp.patch(regprocedure, text, text);
create function pg_temp.patch(p_fn regprocedure, p_find text, p_put text) returns void language plpgsql as $$
declare v text := pg_get_functiondef(p_fn);
begin
  if (length(v) - length(replace(v, p_find, ''))) / length(p_find) <> 1 then
    raise exception '% is not as expected: "%" isn''t there exactly once', p_fn, p_find;
  end if;
  execute replace(v, p_find, p_put);
end $$;

-- After the admin check, so nobody else can hold a family up.
select pg_temp.patch('public.add_family_member(uuid, uuid)', 'perform private.require_admin(v_space);',
  $p$perform private.require_admin(v_space);
  perform pg_advisory_xact_lock(hashtextextended('family-places:' || p_family, 0));$p$);
select pg_temp.patch('public.move_family_member(uuid, uuid, text)', 'perform private.require_admin(v_space);',
  $p$perform private.require_admin(v_space);
  perform pg_advisory_xact_lock(hashtextextended('family-places:' || p_to, 0));$p$);
drop function pg_temp.patch(regprocedure, text, text);

drop function public.set_buddy_pair(uuid, uuid, uuid, text);
create function public.set_buddy_pair(p_family uuid, p_one uuid, p_two uuid, p_kind text default 'buddy', p_ends uuid[] default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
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
       where family_id = p_family and kind = 'buddy' and ended_on is null
         and (member_a in (v_a, v_b) or member_b in (v_a, v_b)) and id <> all (p_ends)) then
      raise exception 'pair_changed' using errcode = 'P0001';
    end if;
    update public.buddy_pairs set ended_on = v_today
     where family_id = p_family and kind = 'buddy' and ended_on is null
       and (member_a in (v_a, v_b) or member_b in (v_a, v_b));
  end if;
  insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
  values (v_space, p_family, v_a, v_b, p_kind, v_today)
  returning id into v_id;
  perform private.family_audit(v_space, 'family.set_' || p_kind, p_family, jsonb_build_object('member_a', v_a, 'member_b', v_b));
  return v_id;
end;
$$;
revoke execute on function public.set_buddy_pair(uuid, uuid, uuid, text, uuid[]) from public, anon;
grant execute on function public.set_buddy_pair(uuid, uuid, uuid, text, uuid[]) to authenticated;
