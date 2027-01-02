-- One-off (Muheez, 1 January): finish deleting two accounts whose owners asked in the app (You > Settings > Delete my account).
-- The nightly job stays switched off on production. It uses the app's own deletion (private.delete_account). Names nobody;
-- counts only. Each account is given by the md5 of v2's own id. All or nothing: it stops, and changes nothing, if either
-- hasn't asked (or took it back), joined before 30 December, is in another group, if money touched it, if files are stored,
-- if it's staff, in a family or a pair, moved from the old app or posted, or if any other member's rows would change.
begin;
set local statement_timeout = '30s';
set local lock_timeout = '4s';
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_refs text[] := array['91ac8108077c3c29542d2da0f7ee3e5d', 'c5aa7a04e4d6ac38a2b8a8bc236c8834'];
  v_all uuid[];
  v_user uuid;
  v_before jsonb;
  v_after jsonb;
begin
  perform 1 from public.memberships m where m.space_id = v_space and md5(m.user_id::text) = any (v_refs) for update;
  perform 1 from public.profiles p where md5(p.id::text) = any (v_refs) for update;
  select array_agg(m.user_id) into v_all from public.memberships m join public.profiles p on p.id = m.user_id
   where m.space_id = v_space and m.status = 'active' and m.role = 'member' and md5(m.user_id::text) = any (v_refs)
     and m.created_at >= timestamptz '2026-12-30 00:00+01' and p.deletion_requested_at is not null;
  if coalesce(cardinality(v_all), 0) <> 2 then raise exception 'Not two new members who asked: nothing changed'; end if;
  if (select count(*) from public.memberships where user_id = any (v_all)) <> 2 then raise exception 'One is in another group: nothing changed'; end if;
  if exists (select 1 from public.payments where user_id = any (v_all)) or exists (select 1 from public.billing_customers where user_id = any (v_all)) then
    raise exception 'Money touched one: nothing changed'; end if;
  if exists (select 1 from public.files where owner_id = any (v_all)) then raise exception 'Files are stored: nothing changed'; end if;
  if exists (select 1 from public.platform_staff where user_id = any (v_all)) then raise exception 'One is staff: nothing changed'; end if;
  if exists (select 1 from public.buddy_family_members where user_id = any (v_all))
     or exists (select 1 from public.buddy_pairs where member_a = any (v_all) or member_b = any (v_all)) then raise exception 'One has a family or a buddy: nothing changed'; end if;
  if exists (select 1 from public.community_posts where author_id = any (v_all)) or exists (select 1 from public.community_replies where author_id = any (v_all))
     or exists (select 1 from public.family_posts where author_id = any (v_all)) then raise exception 'One posted: nothing changed'; end if;
  if exists (select 1 from migration.id_map where new_id = any (v_all)) then raise exception 'One moved from the old app: nothing changed'; end if;

  v_before := jsonb_build_object(
    'accounts', (select count(*) from auth.users where id <> all (v_all)), 'members', (select count(*) from public.memberships where user_id <> all (v_all)),
    'people', (select count(*) from public.profiles where id <> all (v_all)), 'ticks', (select count(*) from public.task_days where owner_id <> all (v_all)),
    'days', (select count(*) from public.day_results where user_id <> all (v_all)), 'goals', (select count(*) from public.goals where owner_id <> all (v_all)),
    'actions', (select count(*) from public.tasks where owner_id <> all (v_all)), 'pairs', (select count(*) from public.buddy_pairs));

  foreach v_user in array v_all loop
    if private.delete_account(v_user) is not true then raise exception 'Not deleted: nothing changed'; end if;
  end loop;

  if exists (select 1 from auth.users where id = any (v_all)) or exists (select 1 from public.profiles where id = any (v_all))
     or exists (select 1 from public.memberships where user_id = any (v_all)) or exists (select 1 from public.goals where owner_id = any (v_all))
     or exists (select 1 from public.tasks where owner_id = any (v_all)) then raise exception 'Something is left: nothing changed'; end if;
  v_after := jsonb_build_object(
    'accounts', (select count(*) from auth.users), 'members', (select count(*) from public.memberships),
    'people', (select count(*) from public.profiles), 'ticks', (select count(*) from public.task_days),
    'days', (select count(*) from public.day_results), 'goals', (select count(*) from public.goals),
    'actions', (select count(*) from public.tasks), 'pairs', (select count(*) from public.buddy_pairs));
  if v_after is distinct from v_before then raise exception 'Another member''s rows would change: nothing changed'; end if;
  raise notice 'DONE: 2 accounts deleted, nobody else changed';
end;
$$;
select 'active members now' as what, count(*) from public.memberships m join public.spaces s on s.id = m.space_id and s.slug = 'wmt' where m.status = 'active';
commit;
