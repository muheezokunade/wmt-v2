-- One-off (Muheez, 27 Dec): delete the owner's own test account, made on 26 December to try the sign-up. It uses the app's own
-- deletion (private.delete_account). Names nobody; counts only. The account is given by the md5 of v2's own id. All or
-- nothing: it stops, and changes nothing, if money touched it, if files are stored for it, if it's in a family or a pair, if
-- it ever ticked or posted anything, if it belongs to any other group, or if any other member's rows would change.
begin;
set local statement_timeout = '30s';
set local lock_timeout = '4s';
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_user uuid;
  v_before jsonb;
  v_after jsonb;
begin
  select m.user_id into strict v_user from public.memberships m
   where m.space_id = v_space and m.status = 'active' and m.role = 'member' and md5(m.user_id::text) = 'ac6756fdcf66ffcc58f33c51338c63ab' for update;
  if (select created_at from public.memberships where space_id = v_space and user_id = v_user) < timestamptz '2026-12-26 00:00+01' then
    raise exception 'It joined before 26 December: nothing changed'; end if;
  if (select count(*) from public.memberships where user_id = v_user) <> 1 then raise exception 'It is in another group: nothing changed'; end if;
  if exists (select 1 from public.payments where user_id = v_user) or exists (select 1 from public.billing_customers where user_id = v_user) then
    raise exception 'Money touched it: nothing changed'; end if;
  if exists (select 1 from public.files where owner_id = v_user) then raise exception 'Files are stored for it: nothing changed'; end if;
  if exists (select 1 from public.platform_staff where user_id = v_user) then raise exception 'It is staff: nothing changed'; end if;
  if exists (select 1 from public.buddy_family_members where user_id = v_user)
     or exists (select 1 from public.buddy_pairs where v_user in (member_a, member_b)) then raise exception 'It has a family or a buddy: nothing changed'; end if;
  if exists (select 1 from public.task_days where owner_id = v_user) or exists (select 1 from public.community_posts where author_id = v_user)
     or exists (select 1 from public.community_replies where author_id = v_user) or exists (select 1 from public.family_posts where author_id = v_user) then
    raise exception 'It ticked or posted: nothing changed'; end if;
  if exists (select 1 from migration.id_map where new_id = v_user) then raise exception 'It moved from the old app: nothing changed'; end if;

  v_before := jsonb_build_object(
    'members', (select count(*) from public.memberships where user_id <> v_user), 'people', (select count(*) from public.profiles where id <> v_user),
    'ticks', (select count(*) from public.task_days), 'days', (select count(*) from public.day_results where user_id <> v_user),
    'goals', (select count(*) from public.goals where owner_id <> v_user), 'actions', (select count(*) from public.tasks where owner_id <> v_user),
    'pairs', (select count(*) from public.buddy_pairs));

  update public.profiles set deletion_requested_at = now() where id = v_user;
  if private.delete_account(v_user) is not true then raise exception 'Not deleted: nothing changed'; end if;

  if exists (select 1 from auth.users where id = v_user) or exists (select 1 from public.profiles where id = v_user)
     or exists (select 1 from public.memberships where user_id = v_user) or exists (select 1 from public.goals where owner_id = v_user)
     or exists (select 1 from public.tasks where owner_id = v_user) then raise exception 'Something is left: nothing changed'; end if;
  v_after := jsonb_build_object(
    'members', (select count(*) from public.memberships), 'people', (select count(*) from public.profiles),
    'ticks', (select count(*) from public.task_days), 'days', (select count(*) from public.day_results),
    'goals', (select count(*) from public.goals), 'actions', (select count(*) from public.tasks), 'pairs', (select count(*) from public.buddy_pairs));
  if v_after is distinct from v_before then raise exception 'Another member''s rows would change: nothing changed'; end if;
  raise notice 'DONE: 1 test account deleted, nobody else changed';
end;
$$;
select 'active members now' as what, count(*) from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt' where m.status = 'active';
commit;
