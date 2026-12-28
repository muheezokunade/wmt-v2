-- SYNC-LATER part A, a late untick (Reviewer, #830 27 Dec, c598): a change that reaches us after the lock never turns a met or
-- perfect day into a missed one. It's refused with day_locked and the day stays as it was; a late untick that leaves the day
-- counting, or lands on a day already missed, is taken. Own rows (5c4-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(18);

create function pg_temp.id(x text) returns uuid language sql as $$ select ('5c400000-0000-4000-8000-0000000000' || x)::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p_user), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.set(p_task text, p_day text, p_done boolean, p_made text) returns jsonb language sql as $$
  select public.set_task_done(pg_temp.id(p_task), p_day::date, p_done, gen_random_uuid(), p_made::timestamptz, private.rules_now()) $$;  -- part B: the phone's clock is right
create function pg_temp.status(p_day text) returns text language sql as $$
  select status::text from public.day_results where user_id = pg_temp.id('e1') and day = p_day::date $$;
create function pg_temp.owed(p_day text) returns int language sql as $$
  select count(*)::int from public.miss_items where member_id = pg_temp.id('e1') and day = p_day::date and status <> 'void' $$;
create function pg_temp.coins() returns int language sql as $$
  select coalesce(sum(amount), 0)::int from public.coin_ledger where user_id = pg_temp.id('e1') $$;
create function pg_temp.streak() returns text language sql as $$
  select coalesce((select streak || '/' || best_streak || '/' || last_closed_day from public.member_stats where user_id = pg_temp.id('e1')), '') $$;

insert into auth.users (id, email) values (pg_temp.id('e1'), '5c4-1@example.test');
update public.profiles set time_zone = 'Africa/Lagos' where id = pg_temp.id('e1');
insert into public.spaces (id, slug, name) values (pg_temp.id('a1'), '5c4-untick', 'Sample Circle');
insert into public.space_settings (space_id, miss_pledge_kobo) values (pg_temp.id('a1'), 500000);
insert into public.memberships (space_id, user_id, role, created_at) values (pg_temp.id('a1'), pg_temp.id('e1'), 'member', '2027-03-01 06:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  (pg_temp.id('b1'), pg_temp.id('a1'), pg_temp.id('e1'), '2027-03-01', 'health', 'Walk', 30, 'walks');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
select pg_temp.id('c' || n), pg_temp.id('a1'), pg_temp.id('e1'), pg_temp.id('b1'), 'Action ' || n, '2027-03-10' from generate_series(1, 5) n;

-- The 10th: 4 of 5 before the lock, exactly 80%, so met. The 11th: 5 of 5, perfect. The 12th: 3 of 5, missed. -----------------
select pg_temp.at('2027-03-12 21:00+00');
select pg_temp.act_as('e1');
select pg_temp.set('c' || n, '2027-03-10', true, '2027-03-10 20:00+00') from generate_series(1, 4) n;
select pg_temp.set('c' || n, '2027-03-11', true, '2027-03-11 20:00+00') from generate_series(1, 5) n;
select pg_temp.set('c' || n, '2027-03-12', true, '2027-03-12 20:00+00') from generate_series(1, 3) n;
reset role;
select pg_temp.at('2027-03-12 22:05+00');
select private.close_member_day(pg_temp.id('a1'), pg_temp.id('e1'), d::date) from (values ('2027-03-10'), ('2027-03-11'), ('2027-03-12')) v(d);
select is(pg_temp.status('2027-03-10') || ' ' || pg_temp.status('2027-03-11') || ' ' || pg_temp.status('2027-03-12'), 'met perfect missed',
  '(setup) the 10th met at exactly 80%, the 11th perfect, the 12th missed');
create temp table before_untick as select pg_temp.coins() as coins, pg_temp.streak() as streak;

-- Ten days later, untaps made before the locks reach us. ------------------------------------------------------------------------
select pg_temp.at('2027-03-20 09:00+00');
select pg_temp.act_as('e1');
select throws_ok($$ select pg_temp.set('c1', '2027-03-10', false, '2027-03-10 21:00+00') $$, 'P0001', 'day_locked',
  'a late untick that would make the 80% day missed is refused');
reset role;
select is(pg_temp.status('2027-03-10'), 'met', 'the day stays met');
select is((select done from public.task_days where task_id = pg_temp.id('c1') and day = '2027-03-10'), true, 'the action stays ticked');
select is(pg_temp.owed('2027-03-10'), 0, 'nothing is owed');
select is(pg_temp.coins(), (select coins from before_untick), 'coins are the same');
select is(pg_temp.streak(), (select streak from before_untick), 'and so is the streak');

select pg_temp.act_as('e1');
select lives_ok($$ select pg_temp.set('c1', '2027-03-11', false, '2027-03-11 21:00+00') $$, 'a late untick that leaves the day counting is taken');
reset role;
select is(pg_temp.status('2027-03-11'), 'met', 'the 11th is met now (4 of 5)');
select is(pg_temp.owed('2027-03-11'), 0, 'and owes nothing');

select is(pg_temp.owed('2027-03-12'), 2, '(setup) the missed 12th owes its reflection and donation');
select pg_temp.act_as('e1');
select lives_ok($$ select pg_temp.set('c1', '2027-03-12', false, '2027-03-12 21:00+00') $$, 'a late untick on a day already missed is taken');
reset role;
select is(pg_temp.status('2027-03-12'), 'missed', 'the 12th stays missed');
select is(pg_temp.owed('2027-03-12'), 2, 'with nothing new owed');

-- A late tick and then its untick, for the same action: the 12th was missed at 2 of 5; four late ticks make it met, and the
-- untick of one of them would make it missed again. -------------------------------------------------------------------------------
select pg_temp.act_as('e1');
select pg_temp.set('c' || n, '2027-03-12', true, '2027-03-12 21:10+00') from generate_series(1, 2) n;
select pg_temp.set('c4', '2027-03-12', true, '2027-03-12 21:10+00');
reset role;
select is(pg_temp.status('2027-03-12'), 'met', 'late ticks make the 12th met (4 of 5)');
select is(pg_temp.owed('2027-03-12'), 0, 'and cancel what it owed');
select pg_temp.act_as('e1');
select throws_ok($$ select pg_temp.set('c4', '2027-03-12', false, '2027-03-12 21:20+00') $$, 'P0001', 'day_locked',
  'its untick, arriving after, would make it missed again: refused');
reset role;
select is(pg_temp.status('2027-03-12') || ', owes ' || pg_temp.owed('2027-03-12'), 'met, owes 0', 'so the 12th stays met, owing nothing');

select * from finish();
rollback;
