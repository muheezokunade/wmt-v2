-- One-off (Muheez, 23 Dec): one member is recorded as a sister and is a brother. Corrects that, then makes that member
-- and another in the same family buddies from today. The same steps as Admin's "Change to brother" (set_member_gender)
-- and "Change buddy" (set_buddy_pair), with the owner's decision in the audit log. Names nobody; counts only.
-- It stops, and changes nothing, unless both are active members of one family, neither has a buddy, and the records are
-- as they were when looked up.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_fix uuid;
  v_other uuid;
  v_family uuid;
  v_today date;
  v_pair uuid;
begin
  select user_id into strict v_fix from public.memberships where space_id = v_space and status = 'active' and md5(user_id::text) = '3916832f9ad3d0a1e54b6ec7830e2618' for update;
  select user_id into strict v_other from public.memberships where space_id = v_space and status = 'active' and md5(user_id::text) = '5b02e47eebc6d84b2ca6367f224701d4' for update;
  select a.family_id into strict v_family
    from public.buddy_family_members a
    join public.buddy_family_members b on b.family_id = a.family_id and b.user_id = v_other and b.left_on is null
    join public.buddy_families f on f.id = a.family_id and f.archived_at is null
   where a.space_id = v_space and a.user_id = v_fix and a.left_on is null;
  if (select gender from public.profiles where id = v_other) is distinct from 'brother' then raise exception 'the other record is not as looked up: nothing changed'; end if;
  if (select gender from public.profiles where id = v_fix) is distinct from 'sister' then raise exception 'the record to correct is not as looked up: nothing changed'; end if;
  if exists (select 1 from public.buddy_pairs where space_id = v_space and kind = 'buddy' and ended_on is null
              and (member_a in (v_fix, v_other) or member_b in (v_fix, v_other))) then raise exception 'one already has a buddy: nothing changed'; end if;

  perform set_config('wmt.gender_change', 'on', true);
  update public.profiles set gender = 'brother' where id = v_fix;
  perform set_config('wmt.gender_change', '', true);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, null, 'profile.gender_changed', 'profiles', v_fix, jsonb_build_object('from', 'sister', 'to', 'brother', 'why', 'Owner''s decision, 23 Dec'));

  v_today := private.member_today(least(v_fix, v_other));
  insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
  values (v_space, v_family, least(v_fix, v_other), greatest(v_fix, v_other), 'buddy', v_today) returning id into v_pair;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, null, 'family.set_buddy', 'buddy_families', v_family, jsonb_build_object('pair', v_pair, 'why', 'Owner''s decision, 23 Dec'));

  if (select count(*) from public.profiles where id in (v_fix, v_other) and gender = 'brother') <> 2
     or (select count(*) from public.buddy_pairs where kind = 'buddy' and ended_on is null and (v_fix in (member_a, member_b) or v_other in (member_a, member_b))) <> 1 then
    raise exception 'not as expected: nothing changed';
  end if;
end $$;
select 1 as records_corrected, 1 as pairs_made;
commit;
