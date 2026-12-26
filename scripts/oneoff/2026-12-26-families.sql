-- One-off (Muheez, 25 Dec): four members with no family go into the family they belong to, and two of them are made
-- buddies with a member of the family. The same steps as Admin's "Add to a family" (add_family_member) and "Change buddy"
-- (set_buddy_pair), with the owner's decision in the audit log. Names nobody; counts only. Each person is given by the md5 of
-- v2's own id (2026-12-25-member-refs.private.sql). All or nothing: it stops, and changes nothing, unless each newcomer to a
-- family is active with no family and no buddy, each member there is active with no buddy where one is made, there is room
-- (the fourth is the owner's exception to the limit of 10, and only as the 12th),
-- and each pair is two sisters or two brothers. The first three are paused until 31 December, so nothing is owed before then.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  r record;
  v_new uuid;
  v_there uuid;
  v_family uuid;
  v_pair uuid;
begin
  for r in select * from (values
    ('0c6e97409f01b9dd2bd63bcc3871ec9e',   '731cd909b0a827f825f617e6bbc2c1af', true, 10),    -- into BUDDY1's family, and buddies
    ('0305457eca2660a29e9ff4482c494afd',   'e0a6b321f9b1a38977c85d4a1b487a92', true, 10),    -- into BUDDY2's family, and buddies
    ('5f1c310577865adba2ccfd8ab53010b0', '20c202b605c897e306289ad9ffefbb1b', false, 10),  -- into MEMBER3's family, no buddy yet
    ('053a474f9d4dd535669e13b889a2a8de',  '17c2f944b17d666baf3747d5c2c75d97', false, 12)   -- into MEMBER4's family, no buddy yet; the owner said yes to a 12th member
  ) as x(new_ref, there_ref, pair, most) loop
    select m.user_id into strict v_new from public.memberships m
     where m.space_id = v_space and m.status = 'active' and md5(m.user_id::text) = r.new_ref for update of m;
    select m.user_id into strict v_there from public.memberships m
     where m.space_id = v_space and m.status = 'active' and md5(m.user_id::text) = r.there_ref for update of m;
    select a.family_id into strict v_family from public.buddy_family_members a
      join public.buddy_families f on f.id = a.family_id and f.archived_at is null
     where a.space_id = v_space and a.user_id = v_there and a.left_on is null;
    perform pg_advisory_xact_lock(hashtextextended('family-places:' || v_family, 0));

    if exists (select 1 from public.buddy_family_members where space_id = v_space and user_id = v_new and left_on is null) then
      raise exception 'one already has a family: nothing changed'; end if;
    if (select count(*) from public.buddy_family_members where family_id = v_family and left_on is null) >= r.most then
      raise exception 'no room in the family: nothing changed'; end if;
    insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
    values (v_space, v_family, v_new, private.member_today(v_new));
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (v_space, null, 'family.add_member', 'buddy_families', v_family, jsonb_build_object('user_id', v_new, 'why', 'Owner''s decision, 25 Dec'));

    if r.pair then
      if exists (select 1 from public.buddy_pairs where space_id = v_space and kind = 'buddy' and ended_on is null
                  and (member_a in (v_new, v_there) or member_b in (v_new, v_there))) then
        raise exception 'one already has a buddy: nothing changed'; end if;
      if (select count(*) from public.profiles where id in (v_new, v_there) and gender = (select gender from public.profiles where id = v_new)) <> 2 then
        raise exception 'a pair is not two sisters or two brothers: nothing changed'; end if;
      insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
      values (v_space, v_family, least(v_new, v_there), greatest(v_new, v_there), 'buddy', private.member_today(least(v_new, v_there))) returning id into v_pair;
      insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
      values (v_space, null, 'family.set_buddy', 'buddy_families', v_family, jsonb_build_object('pair', v_pair, 'why', 'Owner''s decision, 25 Dec'));
    end if;
  end loop;
end $$;
select 4 as added_to_family, 2 as pairs_made;
commit;
