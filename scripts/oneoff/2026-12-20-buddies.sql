-- One-off, Muheez 20 Dec 16:29: "nafisat + shukuroh females"; "tesliimah + Abdullateef pair them".
-- Matches members by first name within the WMT families; stops if a name matches 0 or several members.
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_naf uuid; v_shu uuid; v_tes uuid; v_abd uuid; v_fam uuid; v_n int;
begin
  select count(*), min(p.id::text)::uuid into v_n, v_naf from public.profiles p join public.buddy_family_members m on m.user_id = p.id and m.space_id = v_space and m.left_on is null where lower(p.first_name) = 'nafisat';
  if v_n <> 1 then raise exception 'nafisat matches % members', v_n; end if;
  select count(*), min(p.id::text)::uuid into v_n, v_shu from public.profiles p join public.buddy_family_members m on m.user_id = p.id and m.space_id = v_space and m.left_on is null where lower(p.first_name) = 'shukuroh';
  if v_n <> 1 then raise exception 'shukuroh matches % members', v_n; end if;
  select count(*), min(p.id::text)::uuid into v_n, v_tes from public.profiles p join public.buddy_family_members m on m.user_id = p.id and m.space_id = v_space and m.left_on is null where lower(p.first_name) = 'tesliimah';
  if v_n <> 1 then raise exception 'tesliimah matches % members', v_n; end if;
  select count(*), min(p.id::text)::uuid into v_n, v_abd from public.profiles p join public.buddy_family_members m on m.user_id = p.id and m.space_id = v_space and m.left_on is null where lower(p.first_name) = 'abdullateef';
  if v_n <> 1 then raise exception 'abdullateef matches % members', v_n; end if;

  update public.profiles set gender = 'sister' where id in (v_naf, v_shu);
  raise notice 'nafisat and shukuroh set as sisters';

  if exists (select 1 from public.buddy_pairs where space_id = v_space and kind = 'buddy' and ended_on is null
              and (v_tes in (member_a, member_b) or v_abd in (member_a, member_b))) then
    raise notice 'tesliimah or Abdullateef already has a buddy: not paired';
  else
    select family_id into v_fam from public.buddy_family_members where space_id = v_space and user_id = v_tes and left_on is null;
    insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
    values (v_space, v_fam, least(v_tes, v_abd), greatest(v_tes, v_abd), 'buddy', private.member_today(v_tes));
    raise notice 'tesliimah + Abdullateef paired (genders recorded: %, %)',
      (select gender from public.profiles where id = v_tes), (select gender from public.profiles where id = v_abd);
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, null, 'oneoff.buddies_20dec', 'buddy_pairs', null, '{"by":"Muheez via Reviewer"}');
end $$;
