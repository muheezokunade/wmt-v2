-- Dec-45: hold the old belt at the switch. A moved member's history XP doesn't promote them past
-- the belt they had in the old app; their first live XP after the switch lifts the hold, and then
-- G-04's rule applies (the belt their XP has earned). Members who weren't moved are never held.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(9);

select set_config('wmt.test_now', '2026-12-04 09:00+00', true);
insert into auth.users (id, email) values
  ('a4700000-0000-4000-8000-0000000000e1', 'hold-amina@example.test'),
  ('a4700000-0000-4000-8000-0000000000e2', 'hold-yusuf@example.test'),
  ('a4700000-0000-4000-8000-0000000000e3', 'hold-new@example.test');
insert into migration.old_users (id, email, is_active, is_admin, created_at) values
  ('b4700000-0000-4000-8000-000000000001', 'hold-amina@example.test', true, false, '2026-03-01'),
  ('b4700000-0000-4000-8000-000000000002', 'hold-yusuf@example.test', true, false, '2026-03-01');
-- Amina was Yellow in the old app; Yusuf never left White.
insert into migration.old_belt_history (id, user_id, to_belt, evaluation_date, created_at) values
  ('b4700000-0000-4000-8000-0000000000b1', 'b4700000-0000-4000-8000-000000000001', 'yellow', '2026-08-01', '2026-08-01');

create temp view wmt as select id from public.spaces where slug = 'wmt';
create function pg_temp.xp(p_user text, p_amount int, p_key text) returns void language sql as $$
  insert into public.xp_ledger (space_id, user_id, amount, reason, key, day)
  values ((select id from wmt), p_user::uuid, p_amount, 'day', 'day:' || p_key, '2026-11-01')
$$;
create function pg_temp.belt(p_user text) returns text language sql as $$
  select coalesce((select belt from public.member_belts where user_id = p_user::uuid order by rank desc limit 1), 'white')
$$;

select migration.run();
select is((migration.run_history() ->> 'belts_held')::int, 2, 'both moved members are held at their old belt');
select results_eq($$ select user_id::text, max_rank from private.belt_holds order by user_id $$,
  $$ values ('a4700000-0000-4000-8000-0000000000e1', 1::smallint), ('a4700000-0000-4000-8000-0000000000e2', 0::smallint) $$,
  'Amina at Yellow, Yusuf at White');

-- History XP during the move (as run_history_steps' day closing writes it).
select set_config('wmt.migrating', 'on', true);
select pg_temp.xp('a4700000-0000-4000-8000-0000000000e1', 5000, 'hist-a');
select pg_temp.xp('a4700000-0000-4000-8000-0000000000e2', 1500, 'hist-y');
select set_config('wmt.migrating', 'off', true);
select is(pg_temp.belt('a4700000-0000-4000-8000-0000000000e1'), 'yellow', 'history XP for Green doesn''t promote Amina past her old Yellow');
select is(pg_temp.belt('a4700000-0000-4000-8000-0000000000e2'), 'white', 'nor Yusuf past White');
select is((select xp from public.member_stats where user_id = 'a4700000-0000-4000-8000-0000000000e1'), 6000, 'her XP is kept (the 1,000 belt floor and 5,000 from history)');

-- After the switch: the first live XP lifts the hold.
select pg_temp.xp('a4700000-0000-4000-8000-0000000000e1', 10, 'live-a');
select is(pg_temp.belt('a4700000-0000-4000-8000-0000000000e1'), 'green', 'her first live XP: the belt her XP has earned');
select isnt((select released_at from private.belt_holds where user_id = 'a4700000-0000-4000-8000-0000000000e1'), null, 'and the hold is lifted');
select is((migration.run_history() ->> 'belts_held')::int, 0, 'running the move again doesn''t hold anyone again');

-- Someone who joined in v2 is never held.
insert into public.memberships (space_id, user_id) select id, 'a4700000-0000-4000-8000-0000000000e3' from wmt;
select pg_temp.xp('a4700000-0000-4000-8000-0000000000e3', 1200, 'new');
select is(pg_temp.belt('a4700000-0000-4000-8000-0000000000e3'), 'yellow', 'a v2 member gets their belt as before');

select * from finish();
rollback;
