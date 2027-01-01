-- One-off (Muheez, 1 January): finish deleting one account whose owner asked in the app (You > Settings > Delete my account) and is
-- already deactivated. The nightly job stays switched off on production. It uses the app's own deletion (private.delete_account), so
-- payment records stay, without the person. Names nobody; counts only. The account is the only deactivated one that asked between
-- 12:00 and 12:20 on 28 December. All or nothing: it stops, and changes nothing, if that isn't exactly one member, if files are
-- stored (they must leave storage first), if it's staff, an admin or in another group, if a membership is live, or if any other
-- member's account, days, ticks, goals or posts would change. What others wrote under this member's own posts goes with the post.
begin;
set local statement_timeout = '30s';
set local lock_timeout = '4s';
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_user uuid;
  v_money bigint;
  v_before jsonb;
  v_after jsonb;
  v_goes jsonb;
begin
  select m.user_id into strict v_user from public.memberships m join public.profiles p on p.id = m.user_id
   where m.space_id = v_space and m.status = 'deactivated' and m.role = 'member'
     and p.deletion_requested_at between timestamptz '2026-12-28 12:00+01' and timestamptz '2026-12-28 12:20+01' for update;
  if (select count(*) from public.memberships where user_id = v_user) <> 1 then raise exception 'It is in another group: nothing changed'; end if;
  if exists (select 1 from public.platform_staff where user_id = v_user) then raise exception 'It is staff: nothing changed'; end if;
  if exists (select 1 from public.files where owner_id = v_user) then
    raise exception 'Files are stored (%): nothing changed', (select count(*) from public.files where owner_id = v_user); end if;
  if exists (select 1 from public.subscriptions where user_id = v_user and status not in ('cancelled', 'ended')) then
    raise exception 'A membership is live: nothing changed'; end if;

  v_goes := jsonb_build_object(
    'days', (select count(*) from public.day_results where user_id = v_user), 'ticks', (select count(*) from public.task_days where owner_id = v_user),
    'goals', (select count(*) from public.goals where owner_id = v_user), 'posts', (select count(*) from public.community_posts where author_id = v_user),
    'others_replies_under_them', (select count(*) from public.community_replies r join public.community_posts c on c.id = r.post_id where c.author_id = v_user and r.author_id <> v_user),
    'others_reposts_of_them', (select count(*) from public.community_posts r join public.community_posts c on c.id = r.repost_of where c.author_id = v_user and r.author_id <> v_user),
    'payment_records_kept', (select count(*) from public.payments where user_id = v_user));
  if (v_goes ->> 'others_reposts_of_them')::int > 0 then raise exception 'Someone else''s post would go too: nothing changed'; end if;
  v_money := (select count(*) from public.payments);
  v_before := jsonb_build_object(
    'accounts', (select count(*) from auth.users where id <> v_user), 'members', (select count(*) from public.memberships where user_id <> v_user),
    'people', (select count(*) from public.profiles where id <> v_user), 'ticks', (select count(*) from public.task_days where owner_id <> v_user),
    'days', (select count(*) from public.day_results where user_id <> v_user), 'goals', (select count(*) from public.goals where owner_id <> v_user),
    'actions', (select count(*) from public.tasks where owner_id <> v_user), 'posts', (select count(*) from public.community_posts where author_id <> v_user),
    'pairs', (select count(*) from public.buddy_pairs where v_user not in (member_a, member_b)),
    'owed', (select count(*) from public.miss_items where owner_id <> v_user and member_id <> v_user));

  if private.delete_account(v_user) is not true then raise exception 'Not deleted: nothing changed'; end if;

  if exists (select 1 from auth.users where id = v_user) or exists (select 1 from public.profiles where id = v_user)
     or exists (select 1 from public.memberships where user_id = v_user) or exists (select 1 from public.goals where owner_id = v_user)
     or exists (select 1 from public.community_posts where author_id = v_user) then raise exception 'Something is left: nothing changed'; end if;
  if (select count(*) from public.payments) <> v_money then raise exception 'A payment record would go: nothing changed'; end if;
  v_after := jsonb_build_object(
    'accounts', (select count(*) from auth.users), 'members', (select count(*) from public.memberships),
    'people', (select count(*) from public.profiles), 'ticks', (select count(*) from public.task_days),
    'days', (select count(*) from public.day_results), 'goals', (select count(*) from public.goals),
    'actions', (select count(*) from public.tasks), 'posts', (select count(*) from public.community_posts),
    'pairs', (select count(*) from public.buddy_pairs), 'owed', (select count(*) from public.miss_items));
  if v_after is distinct from v_before then raise exception 'Another member''s rows would change (% to %): nothing changed', v_before, v_after; end if;
  raise notice 'DONE: 1 account deleted, nobody else changed. Gone with it: %', v_goes;
end;
$$;
select 'still waiting to be deleted' as what, count(*) from public.profiles where deletion_requested_at is not null;
commit;
