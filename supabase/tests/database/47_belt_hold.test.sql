-- Dec-45 (revised 5 Dec): every moved member starts v2 with 0 XP and keeps their old-app belt.
-- After the switch, G-04's rule applies: the next belt comes when v2 XP crosses its line.
-- Members who weren't moved get their belts as before.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(10);
-- The restore test runs this on a copy of a live group too: only this test's old records count. Rolls back.
do $$ declare t regclass; begin
  for t in select oid from pg_class where relnamespace = 'migration'::regnamespace and relkind = 'r' loop
    execute format('truncate %s cascade', t);
  end loop;
end $$;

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
create function pg_temp.xp_of(p_user text) returns int language sql as $$
  select coalesce((select xp from public.member_stats where user_id = p_user::uuid), 0)
$$;

select migration.run();
select is((migration.run_history() ->> 'belts_written')::int, 3, 'Amina gets White and Yellow, Yusuf White');

-- History XP written while the move runs (as run_history_steps' day closing would) is dropped.
select set_config('wmt.migrating', 'on', true);
select pg_temp.xp('a4700000-0000-4000-8000-0000000000e1', 5000, 'hist-a');
select set_config('wmt.migrating', 'off', true);
select is(pg_temp.xp_of('a4700000-0000-4000-8000-0000000000e1'), 0, 'Amina starts v2 with 0 XP');
select is(pg_temp.xp_of('a4700000-0000-4000-8000-0000000000e2'), 0, 'so does Yusuf');
select is(pg_temp.belt('a4700000-0000-4000-8000-0000000000e1'), 'yellow', 'Amina keeps her old Yellow');
select is(pg_temp.belt('a4700000-0000-4000-8000-0000000000e2'), 'white', 'Yusuf keeps White');
select is((select count(*)::int from public.member_belts where user_id = 'a4700000-0000-4000-8000-0000000000e1' and seen_at is null),
  0, 'no celebration for a belt she already had');

-- After the switch: live XP, G-04's rule.
select pg_temp.xp('a4700000-0000-4000-8000-0000000000e1', 1200, 'live-a1');
select is(pg_temp.belt('a4700000-0000-4000-8000-0000000000e1'), 'yellow', 'crossing Yellow''s line again gives nothing new');
select pg_temp.xp('a4700000-0000-4000-8000-0000000000e1', 2900, 'live-a2');
select is(pg_temp.belt('a4700000-0000-4000-8000-0000000000e1'), 'green', 'crossing Green''s line with v2 XP gives Green');

select is((migration.run_history() ->> 'belts_written')::int, 0, 'running the move again writes no belt twice');

-- Someone who joined in v2 gets their belt as before.
insert into public.memberships (space_id, user_id) select id, 'a4700000-0000-4000-8000-0000000000e3' from wmt;
select pg_temp.xp('a4700000-0000-4000-8000-0000000000e3', 1200, 'new');
select is(pg_temp.belt('a4700000-0000-4000-8000-0000000000e3'), 'yellow', 'a v2 member gets Yellow at 1,000 XP');

select * from finish();
rollback;
