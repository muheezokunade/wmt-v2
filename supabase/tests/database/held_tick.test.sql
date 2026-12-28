-- OFFLINE-REFUSED: the phone keeps a tick refused while ticking is paused, and sends the very same one again. It counts once
-- the overdue item is done, up to 14 days after its day locks (AUD-01, SYNC-LATER), and never after that. Own rows (4e1-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(12);

create function pg_temp.id(x text) returns uuid language sql as $$ select ('4e100000-0000-4000-8000-0000000000' || x)::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.me() returns void language sql as $$ select set_config('request.jwt.claims', json_build_object('sub', pg_temp.id('e1'), 'role', 'authenticated')::text, true) $$;
-- The phone's tick: one id, made at 8pm Lagos on the 11th.
create function pg_temp.send(p_task text, p_id text) returns jsonb language sql as $$
  select public.set_task_done(pg_temp.id(p_task), '2027-03-11', true, pg_temp.id(p_id), '2027-03-11 19:00+00') $$;

insert into auth.users (id, email) values (pg_temp.id('e1'), '4e1-1@example.test');
update public.profiles set first_name = 'Synth', gender = 'sister', time_zone = 'Africa/Lagos' where id = pg_temp.id('e1');
insert into public.spaces (id, slug, name) values (pg_temp.id('a1'), '4e1-one', 'Sample Circle');
insert into public.space_settings (space_id) values (pg_temp.id('a1'));
insert into public.memberships (space_id, user_id, role, created_at) values (pg_temp.id('a1'), pg_temp.id('e1'), 'member', '2027-03-10 06:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values (pg_temp.id('b1'), pg_temp.id('a1'), pg_temp.id('e1'), '2027-03-01', 'health', 'Walk', 30, 'walks');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  (pg_temp.id('c1'), pg_temp.id('a1'), pg_temp.id('e1'), pg_temp.id('b1'), 'Walk', '2027-03-10'),
  (pg_temp.id('c2'), pg_temp.id('a1'), pg_temp.id('e1'), pg_temp.id('b1'), 'Stretch', '2027-03-10');

-- She missed the 10th, and what she owes for it is overdue from the next morning.
select pg_temp.at('2027-03-10 22:05+00');
select private.close_member_day(pg_temp.id('a1'), pg_temp.id('e1'), '2027-03-10');
select is((select status::text from public.day_results where user_id = pg_temp.id('e1') and day = '2027-03-10'), 'missed', '(setup) the 10th is missed');
select pg_temp.at('2027-03-11 20:00+00'), pg_temp.me();
select throws_ok($$ select pg_temp.send('c1', 'd1') $$, 'P0001', 'ticking_blocked', 'the tick arrives while something is overdue: refused');
select is((select count(*)::int from public.task_days where owner_id = pg_temp.id('e1') and day = '2027-03-11'), 0, 'and nothing is written');

-- She does it at 9:30pm. The phone sends the same tick again.
update public.miss_items set status = 'confirmed', submitted_at = '2027-03-11 20:25+00', confirmed_at = '2027-03-11 20:25+00' where owner_id = pg_temp.id('e1');
select pg_temp.at('2027-03-11 20:30+00');
select lives_ok($$ select pg_temp.send('c1', 'd1') $$, 'once it''s done, the same tick is taken');
select is((select ticked_at from public.task_days where task_id = pg_temp.id('c1') and day = '2027-03-11'), '2027-03-11 19:00+00'::timestamptz, 'at the time it was made');
select lives_ok($$ select pg_temp.send('c1', 'd1') $$, 'sent twice, it''s still one tick');
select is((select count(*)::int from public.task_days where owner_id = pg_temp.id('e1') and day = '2027-03-11'), 1, 'one row');

-- The other was still waiting when the day locked at 11pm.
select pg_temp.at('2027-03-11 23:50+00');
select lives_ok($$ select pg_temp.send('c2', 'd2') $$, 'inside the 14 days after the lock it still counts (SYNC-LATER)');
select pg_temp.at('2027-03-25 22:01+00');
select throws_ok($$ select pg_temp.send('c2', 'd3') $$, 'P0001', 'day_locked', 'after them it doesn''t, and the member is told');

-- What blocked her is done only after the lock. SYNC-LATER: a held tick for a day that has locked isn't refused for what's
-- overdue any more; it's taken, but the day was already lost, as it always was (DEC-21).
update public.miss_items set submitted_at = '2027-03-11 22:20+00', confirmed_at = '2027-03-11 22:20+00' where owner_id = pg_temp.id('e1') and day = '2027-03-10';
delete from public.task_days where owner_id = pg_temp.id('e1');
delete from public.day_results where user_id = pg_temp.id('e1') and day = '2027-03-11';
select pg_temp.at('2027-03-11 22:10+00');
select lives_ok($$ select pg_temp.send('c1', 'd4') $$, 'still overdue ten minutes after the lock: the tick for the locked day is taken');
select pg_temp.at('2027-03-11 22:30+00');
select lives_ok($$ select pg_temp.send('c1', 'd4'), pg_temp.send('c2', 'd5') $$, 'done at 11:20pm: both held ticks are taken');
select is((select status::text from public.day_results where user_id = pg_temp.id('e1') and day = '2027-03-11'), 'missed', 'but doing it late never saves a day that locked with it overdue');

select * from finish();
rollback;
