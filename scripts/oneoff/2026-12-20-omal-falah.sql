-- One-off, Muheez 20 Dec 22:54: "Omal is in Falah family ... add him to the family" (confirmed).
-- Adds omal to Family Falah from today, and pairs him with his old-app buddy Zaharaddeen (also in Falah) if
-- neither has a buddy and their genders match. Stops if a name matches 0 or several members.
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_fam uuid; v_omal uuid; v_zah uuid; v_n int; v_today date;
begin
  select count(*), min(id::text)::uuid into v_n, v_fam from public.buddy_families where space_id = v_space and name ilike '%falah%';
  if v_n <> 1 then raise exception 'Falah matches % families', v_n; end if;
  select count(*), min(id::text)::uuid into v_n, v_omal from public.profiles where lower(first_name) = 'omal';
  if v_n <> 1 then raise exception 'omal matches % members', v_n; end if;
  v_today := private.member_today(v_omal);

  if exists (select 1 from public.buddy_family_members where space_id = v_space and user_id = v_omal and left_on is null) then
    raise notice 'omal is already in a family: left as is';
  else
    insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values (v_space, v_fam, v_omal, v_today);
    raise notice 'omal added to Family Falah from %', v_today;
  end if;

  select count(*), min(p.id::text)::uuid into v_n, v_zah from public.profiles p
    join public.buddy_family_members m on m.user_id = p.id and m.space_id = v_space and m.left_on is null and m.family_id = v_fam
   where lower(p.first_name) = 'zaharaddeen';
  if v_n <> 1 then raise notice 'Zaharaddeen not found once in Falah (%): no pair', v_n; return; end if;
  if (select gender from public.profiles where id = v_omal) is distinct from (select gender from public.profiles where id = v_zah) then
    raise notice 'omal and Zaharaddeen have different genders on record: no pair'; return;
  end if;
  if exists (select 1 from public.buddy_pairs where space_id = v_space and kind = 'buddy' and ended_on is null
              and (v_omal in (member_a, member_b) or v_zah in (member_a, member_b))) then
    raise notice 'omal or Zaharaddeen already has a buddy: no pair'; return;
  end if;
  insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
  values (v_space, v_fam, least(v_omal, v_zah), greatest(v_omal, v_zah), 'buddy', v_today);
  raise notice 'omal + Zaharaddeen paired';
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, null, 'oneoff.omal_falah', 'buddy_family_members', v_omal, '{"by":"Muheez via Reviewer"}');
end $$;
