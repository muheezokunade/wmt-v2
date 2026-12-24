-- One-off (Muheez, 22 Dec): the member put on hold that day is deactivated, now that Deactivate is live, by the app's own
-- function and in the owner's name. Their pause keeps its own days. Names nobody. It stops, and changes nothing, unless
-- it finds exactly one, with no family, no buddy and the pause still on.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_user uuid;
  v_owner uuid;
begin
  select user_id into strict v_user from public.memberships where space_id = v_space and status = 'active' and md5(user_id::text) = '7b449e6249ecd8dcb5e1f1b6526b233e' for update;
  select user_id into strict v_owner from public.memberships where space_id = v_space and status = 'active' and role = 'owner';
  if not exists (select 1 from public.pauses where space_id = v_space and user_id = v_user and cancelled_at is null and end_day = date '2026-12-31') then raise exception 'not on hold: nothing changed'; end if;
  if exists (select 1 from public.buddy_family_members where space_id = v_space and user_id = v_user and left_on is null)
     or exists (select 1 from public.buddy_pairs where space_id = v_space and ended_on is null and v_user in (member_a, member_b)) then raise exception 'in a family or paired: nothing changed'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.deactivate_member(v_space, v_user, 'Taking a break. Owner''s decision, 22 December.');
  if (select count(*) from public.memberships where space_id = v_space and user_id = v_user and status = 'deactivated') <> 1 then raise exception 'not as expected: nothing changed'; end if;
end $$;
select 1 as members_deactivated;
commit;
