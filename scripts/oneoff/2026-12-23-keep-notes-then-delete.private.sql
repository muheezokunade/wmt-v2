-- Muheez, 23 Dec: "delete the new account completely": the second account one member signed up with by mistake, and the
-- group it made for itself. The moved account in WMT stays, and takes the daily notes they wrote in the second one, shared
-- with nobody. It uses the app's own deletion (private.delete_account).
-- It stops, changing nothing, if the group has or had anyone else in it, if money touched either, if files are stored, or
-- if the moved account's two days aren't in place yet.
-- Names nobody here. PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Delete after use.
begin;
\x off
-- Exactly one such pair, or this stops at the next query (\gset sets nothing for none, and fails for more).
with wmt as (select id from public.spaces where slug = 'wmt')
select a.id as moved, b.id as own, wmt.id as wmt
  from wmt
  join public.memberships ma on ma.space_id = wmt.id
  join public.profiles a on a.id = ma.user_id and exists (select 1 from migration.id_map m where m.old_table = 'users' and m.new_id = a.id)
  join public.profiles b on b.id <> a.id and lower(btrim(b.first_name)) = lower(btrim(a.first_name))
  join auth.users u on u.id = b.id and u.created_at >= timestamptz '2026-12-20 23:00+01' and u.created_at < timestamptz '2026-12-20 23:15+01'
 where exists (select 1 from public.memberships mb where mb.user_id = b.id and mb.role = 'owner')
   and not exists (select 1 from public.memberships mb where mb.user_id = b.id and mb.space_id = wmt.id)
\gset
select set_config('oneoff.moved', :'moved', true) is not null as set_moved, set_config('oneoff.own', :'own', true) is not null as set_own,
       set_config('oneoff.wmt', :'wmt', true) is not null as set_wmt;

do $$
declare
  v_moved uuid := current_setting('oneoff.moved')::uuid;
  v_own uuid := current_setting('oneoff.own')::uuid;
  v_wmt uuid := current_setting('oneoff.wmt')::uuid;
  v_group uuid;
  v_moved_before jsonb;
  v_members integer;
  v_notes integer;
begin
  -- One group, theirs, with nobody else in it now or before.
  select m.space_id into strict v_group from public.memberships m where m.user_id = v_own;
  if v_group = v_wmt or not exists (select 1 from public.memberships where space_id = v_group and user_id = v_own and role = 'owner') then
    raise exception 'The group is not their own';
  end if;
  if (select count(*) from public.memberships where space_id = v_group) <> 1 then raise exception 'Someone else is in the group'; end if;
  if (select count(*) from public.day_results where space_id = v_wmt and user_id = v_moved and status = 'perfect'
         and day in (date '2026-12-21', date '2026-12-22')) <> 2 then raise exception 'The two days are not in place yet'; end if;
  if exists (select 1 from public.payments where user_id = v_own or space_id = v_group)
     or exists (select 1 from public.subscriptions where user_id = v_own or space_id = v_group)
     or exists (select 1 from public.billing_customers where user_id = v_own)
     or exists (select 1 from public.website_registrations where space_id = v_group)
     or exists (select 1 from public.space_payouts where space_id = v_group)
     or exists (select 1 from public.store_orders where space_id = v_group)
     or exists (select 1 from public.webhook_events where space_id = v_group) then raise exception 'Money or orders are tied to it'; end if;
  if exists (select 1 from public.files where owner_id = v_own or space_id = v_group) then raise exception 'Files are stored for it'; end if;
  if exists (select 1 from public.platform_staff where user_id = v_own) then raise exception 'They are staff'; end if;

  select to_jsonb(m) || jsonb_build_object('ticks', (select count(*) from public.task_days where owner_id = v_moved),
         'days', (select count(*) from public.day_results where user_id = v_moved), 'goals', (select count(*) from public.goals where owner_id = v_moved))
    into v_moved_before from public.memberships m where m.space_id = v_wmt and m.user_id = v_moved;
  select count(*) into v_members from public.memberships where space_id = v_wmt;

  -- Their daily notes first: same person, now under the account that stays. Shared with nobody there.
  select count(*) into v_notes from public.journal_entries where user_id = v_own;
  update public.journal_entries set space_id = v_wmt, user_id = v_moved, share_with = '{}', share_with_family = false where user_id = v_own;
  if exists (select 1 from public.journal_entries where user_id = v_own) then raise exception 'A note stayed behind'; end if;

  update public.profiles set deletion_requested_at = now() where id = v_own;
  if private.delete_account(v_own) is not true then raise exception 'Not deleted'; end if;
  delete from public.spaces where id = v_group;

  if (select count(*) from public.journal_entries where user_id = v_moved and space_id = v_wmt and share_with = '{}') < v_notes then raise exception 'A note is missing'; end if;
  if exists (select 1 from auth.users where id = v_own) or exists (select 1 from public.profiles where id = v_own)
     or exists (select 1 from public.spaces where id = v_group) then raise exception 'Something is left'; end if;
  if v_members is distinct from (select count(*)::integer from public.memberships where space_id = v_wmt)
     or v_moved_before is distinct from (
       select to_jsonb(m) || jsonb_build_object('ticks', (select count(*) from public.task_days where owner_id = v_moved),
              'days', (select count(*) from public.day_results where user_id = v_moved), 'goals', (select count(*) from public.goals where owner_id = v_moved))
         from public.memberships m where m.space_id = v_wmt and m.user_id = v_moved) then raise exception 'The moved account changed'; end if;
end $$;

select (select count(*) from auth.users where id = :'own') as second_account_left,
       (select count(*) from public.journal_entries where user_id = :'moved') as notes_kept,
       (select count(*) from auth.users where id = :'moved') as moved_account_kept,
       (select count(*) from public.task_days where owner_id = :'moved') as moved_ticks,
       (select count(*) from public.day_results where user_id = :'moved' and day >= date '2026-12-21' and status = 'perfect') as perfect_days_since_21;
commit;
