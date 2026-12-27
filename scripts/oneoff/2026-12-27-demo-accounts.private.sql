-- One-off (Muheez, 27 Dec): delete the owner's own two demo accounts, made this morning to show the sign-up: one finished
-- it, the other was a mistyped address that never signed in. It uses the app's own deletion (private.delete_account).
-- Names nobody; counts only. The first is given by the md5 of v2's own id; the second is the only account made in the same
-- minutes that never signed in, whose saved place has the same phone number as the first's. All or nothing: it stops, and
-- changes nothing, if either isn't exactly that, if money touched one, if files are stored, if one is staff, in a family or
-- a pair, moved from the old app or posted anything, or if any other member's rows would change.
begin;
set local statement_timeout = '30s';
set local lock_timeout = '4s';
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_demo uuid;
  v_typo uuid;
  v_both uuid[];
  v_places int;
  v_before jsonb;
  v_after jsonb;
  v_user uuid;
begin
  select m.user_id into strict v_demo from public.memberships m
   where m.space_id = v_space and m.status = 'active' and m.role = 'member' and md5(m.user_id::text) = '5a344e2fa638b3642af2931f94eb8108' for update;
  select u.id into strict v_typo from auth.users u
   where u.created_at between timestamptz '2026-12-27 10:10+01' and timestamptz '2026-12-27 10:20+01' and u.id <> v_demo
     and u.last_sign_in_at is null and u.email_confirmed_at is null and not exists (select 1 from public.memberships m where m.user_id = u.id);
  v_both := array[v_demo, v_typo];
  if (select created_at from auth.users where id = v_demo) not between timestamptz '2026-12-27 10:10+01' and timestamptz '2026-12-27 10:20+01' then
    raise exception 'The first was not made this morning: nothing changed'; end if;
  if (select count(*) from public.memberships where user_id = v_demo) <> 1 then raise exception 'It is in another group: nothing changed'; end if;
  if (select count(distinct r.whatsapp) from public.website_registrations r join auth.users u on lower(btrim(u.email)) = lower(btrim(r.email)) where u.id = any (v_both)) <> 1
     or (select count(distinct u.id) from public.website_registrations r join auth.users u on lower(btrim(u.email)) = lower(btrim(r.email)) where u.id = any (v_both)) <> 2 then
    raise exception 'Their saved places do not share one number: nothing changed'; end if;
  if exists (select 1 from public.payments where user_id = any (v_both)) or exists (select 1 from public.billing_customers where user_id = any (v_both)) then
    raise exception 'Money touched one: nothing changed'; end if;
  if exists (select 1 from public.files where owner_id = any (v_both)) then raise exception 'Files are stored: nothing changed'; end if;
  if exists (select 1 from public.platform_staff where user_id = any (v_both)) then raise exception 'One is staff: nothing changed'; end if;
  if exists (select 1 from public.buddy_family_members where user_id = any (v_both))
     or exists (select 1 from public.buddy_pairs where member_a = any (v_both) or member_b = any (v_both)) then raise exception 'One has a family or a buddy: nothing changed'; end if;
  if exists (select 1 from public.community_posts where author_id = any (v_both)) or exists (select 1 from public.community_replies where author_id = any (v_both))
     or exists (select 1 from public.family_posts where author_id = any (v_both)) then raise exception 'One posted: nothing changed'; end if;
  if exists (select 1 from migration.id_map where new_id = any (v_both)) then raise exception 'One moved from the old app: nothing changed'; end if;

  select count(*) into v_places from public.website_registrations r
   where lower(btrim(r.email)) in (select lower(btrim(u.email)) from auth.users u where u.id = any (v_both));
  v_before := jsonb_build_object(
    'accounts', (select count(*) from auth.users where id <> all (v_both)), 'members', (select count(*) from public.memberships where user_id <> all (v_both)),
    'people', (select count(*) from public.profiles where id <> all (v_both)), 'ticks', (select count(*) from public.task_days where owner_id <> all (v_both)),
    'days', (select count(*) from public.day_results where user_id <> all (v_both)), 'goals', (select count(*) from public.goals where owner_id <> all (v_both)),
    'actions', (select count(*) from public.tasks where owner_id <> all (v_both)), 'pairs', (select count(*) from public.buddy_pairs),
    'places', (select count(*) from public.website_registrations) - v_places);

  -- The app's deletion takes away the saved place of a confirmed address only, so the mistyped one's goes here.
  delete from public.website_registrations r using auth.users u where u.id = v_typo and lower(btrim(r.email)) = lower(btrim(u.email));
  foreach v_user in array v_both loop
    update public.profiles set deletion_requested_at = now() where id = v_user;
    if private.delete_account(v_user) is not true then raise exception 'Not deleted: nothing changed'; end if;
  end loop;

  if exists (select 1 from auth.users where id = any (v_both)) or exists (select 1 from public.profiles where id = any (v_both))
     or exists (select 1 from public.memberships where user_id = any (v_both)) or exists (select 1 from public.goals where owner_id = any (v_both))
     or exists (select 1 from public.tasks where owner_id = any (v_both)) then raise exception 'Something is left: nothing changed'; end if;
  v_after := jsonb_build_object(
    'accounts', (select count(*) from auth.users), 'members', (select count(*) from public.memberships),
    'people', (select count(*) from public.profiles), 'ticks', (select count(*) from public.task_days),
    'days', (select count(*) from public.day_results), 'goals', (select count(*) from public.goals),
    'actions', (select count(*) from public.tasks), 'pairs', (select count(*) from public.buddy_pairs),
    'places', (select count(*) from public.website_registrations));
  if v_after is distinct from v_before then raise exception 'Another member''s rows would change: nothing changed'; end if;
  raise notice 'DONE: 2 demo accounts deleted, nobody else changed';
end;
$$;
select 'active members now' as what, count(*) from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt' where m.status = 'active';
commit;
