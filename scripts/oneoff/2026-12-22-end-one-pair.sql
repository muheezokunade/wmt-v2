-- One-off (Muheez, 22 Dec): ends one buddy pair, from today, so tonight's lock asks neither for the other's voice note.
-- Names nobody. Counts only. It stops, and changes nothing, unless it finds exactly that one current pair.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_pair public.buddy_pairs;
begin
  select * into strict v_pair from public.buddy_pairs
   where space_id = v_space and kind = 'buddy' and ended_on is null
     and md5(least(member_a, member_b)::text || greatest(member_a, member_b)::text) = '4f76e840fe982d997eb85956f7db9665' for update;
  update public.buddy_pairs set ended_on = private.member_today(v_pair.member_a) where id = v_pair.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, null, 'family.pair_ended', 'buddy_pairs', v_pair.id, jsonb_build_object('why', 'Owner''s decision, 22 Dec'));
  if exists (select 1 from public.buddy_pairs where id = v_pair.id and ended_on is distinct from date '2026-12-22') then
    raise exception 'not ended from today: nothing changed';
  end if;
  raise notice 'ended 1 pair from today';
end $$;
commit;
