-- FIRST-NIGHT (Reviewer, #27, 22 Dec), with RULES-FIRST (Muheez, 22 Dec: days count from the day after the rules are
-- accepted): joining on launch night never starts with a missed day. Four members join, and accept the rules then, a
-- group with WMT's rules (built-in prayers, 80% by 11pm Lagos, missed-day notes on) at 8:30pm, 10:59pm and 11:20pm
-- on Wed 30 December and 12:30am on Thu 31 December, Lagos time. The day each joins has no actions, so it closes
-- with nothing owed; their prayers start the next day. The clock is set with wmt.test_now.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(34);

insert into auth.users (id, email) select ('f1a70000-0000-4000-8000-0000000000e' || n)::uuid, 'first-night-' || n || '@example.test'
  from generate_series(1, 6) n;
update public.profiles set time_zone = 'Africa/Lagos', gender = 'brother'
 where id::text like 'f1a70000-0000-4000-8000-0000000000e%';
insert into public.spaces (id, slug, name) values ('f1a70000-0000-4000-8000-0000000000a1', 'first-night', 'First night');
insert into public.space_settings (space_id, default_time_zone, salah_built_in, lock_time, daily_standard_pct,
                                   miss_reflection_note, miss_buddy_note)
values ('f1a70000-0000-4000-8000-0000000000a1', 'Africa/Lagos', true, '23:00', 80, true, true);

create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('f1a70000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
-- She signs up at that moment: the membership is made then, and, as private.join_membership does for a sign-up, her
-- days wait for the rules (private.rules_first) from that day.
create function pg_temp.joins(n int, p_at text) returns void language plpgsql as $$
begin
  perform pg_temp.at(p_at);
  insert into public.memberships (space_id, user_id, created_at)
  values ('f1a70000-0000-4000-8000-0000000000a1', pg_temp.u(n), p_at::timestamptz);
  insert into private.rules_first (space_id, user_id, since)
  values ('f1a70000-0000-4000-8000-0000000000a1', pg_temp.u(n), private.member_date('f1a70000-0000-4000-8000-0000000000a1', pg_temp.u(n)));
end $$;
-- She accepts the rules (Welcome step 5) at that moment.
create function pg_temp.accepts(n int, p_at text) returns void language plpgsql as $$
begin
  perform pg_temp.at(p_at);
  insert into public.covenant_acceptances (space_id, user_id, version, accepted_at)
  values ('f1a70000-0000-4000-8000-0000000000a1', pg_temp.u(n), 'v1', p_at::timestamptz);
end $$;
create function pg_temp.actions(n int, p_day date) returns integer language sql as $$
  select count(*)::int from private.tasks_on('f1a70000-0000-4000-8000-0000000000a1', pg_temp.u(n), p_day)
$$;
create function pg_temp.drain() returns integer language plpgsql as $$
declare
  v_at timestamptz := private.rules_now();
  v_report jsonb;
  v_closed integer := 0;
begin
  for v_pass in 1..20 loop
    perform private.enqueue_day_closes(v_at, 60, 500, 'f1a70000-0000-4000-8000-0000000000a1');
    v_report := private.process_day_close_batch(v_at, 500, 'f1a70000-0000-4000-8000-0000000000a1');
    if (v_report->>'failed')::int <> 0 then raise exception 'a day close failed: %', v_report; end if;
    exit when (v_report->>'closed')::int = 0;
    v_closed := v_closed + (v_report->>'closed')::int;
  end loop;
  return v_closed;
end $$;

-- Wed 30 Dec, Lagos (UTC+1): 8:30pm, 10:59pm (a minute before the day locks), 11:20pm (after it locks); then
-- Thu 31 Dec at 12:30am.
select pg_temp.joins(1, '2026-12-30 20:30+01'); select pg_temp.accepts(1, '2026-12-30 20:35+01');
select pg_temp.joins(2, '2026-12-30 22:59+01'); select pg_temp.accepts(2, '2026-12-30 22:59:40+01');
select pg_temp.joins(3, '2026-12-30 23:20+01'); select pg_temp.accepts(3, '2026-12-30 23:25+01');
select pg_temp.joins(4, '2026-12-31 00:30+01'); select pg_temp.accepts(4, '2026-12-31 00:35+01');
-- RULES-FIRST: 5 signs up at 8:30pm and puts the welcome off until 9am the next morning; 6 never accepts.
select pg_temp.joins(5, '2026-12-30 20:30+01'); select pg_temp.accepts(5, '2026-12-31 09:00+01');
select pg_temp.joins(6, '2026-12-30 20:30+01');

-- The day she joins has no actions; the five prayers are there from the next day.
select is(pg_temp.actions(1, '2026-12-30'), 0, '8:30pm: no actions on the day she joins');
select is(pg_temp.actions(2, '2026-12-30'), 0, '10:59pm: no actions on the day she joins');
select is(pg_temp.actions(3, '2026-12-30'), 0, '11:20pm: no actions on the day she joins');
select is(pg_temp.actions(4, '2026-12-31'), 0, '12:30am: no actions on the day she joins (it is already the 31st)');
select is(pg_temp.actions(1, '2026-12-31'), 5, '8:30pm: the five prayers start the next day');
select is(pg_temp.actions(2, '2026-12-31'), 5, '10:59pm: the five prayers start the next day');
select is(pg_temp.actions(3, '2026-12-31'), 5, '11:20pm: the five prayers start the next day');
select is(pg_temp.actions(4, '2027-01-01'), 5, '12:30am: the five prayers start the next day, 1 January');
select is((select min(effective_from) from public.tasks where owner_id = pg_temp.u(3) and builtin is not null), '2026-12-31'::date,
  '11:20pm: after the lock, still the next day, not the day after');
select is((select min(effective_from) from public.tasks where owner_id = pg_temp.u(4) and builtin is not null), '2027-01-01'::date,
  '12:30am: her date is already the 31st, so the prayers start on the 1st');

-- A tick on the day she joins is refused: there is nothing to tick.
select pg_temp.at('2026-12-30 22:59:30+01');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(2), 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok(
  $$ select public.set_task_done((select id from public.tasks where owner_id = pg_temp.u(2) and builtin = 'fajr'),
                                 '2026-12-30', true, gen_random_uuid()) $$,
  'P0001', 'task_not_on_day', '10:59pm: tomorrow''s Fajr can''t be ticked on the day she joins');
reset role;

-- The joining days close: 30 Dec for the first three, 31 Dec for the fourth.
select pg_temp.at('2026-12-31 00:15+01');
select pg_temp.drain();
select pg_temp.at('2027-01-01 00:15+01');
select pg_temp.drain();
select isnt((select status::text from public.day_results where user_id = pg_temp.u(1) and day = '2026-12-30'), 'missed', '8:30pm: the joining day is not missed');
select isnt((select status::text from public.day_results where user_id = pg_temp.u(2) and day = '2026-12-30'), 'missed', '10:59pm: the joining day is not missed');
select isnt((select status::text from public.day_results where user_id = pg_temp.u(3) and day = '2026-12-30'), 'missed', '11:20pm: the joining day is not missed');
select isnt((select status::text from public.day_results where user_id = pg_temp.u(4) and day = '2026-12-31'), 'missed', '12:30am: the joining day is not missed');
select ok(coalesce((select status::text from public.day_results where user_id = pg_temp.u(1) and day = '2026-12-30'), 'no_tasks') = 'no_tasks',
  '8:30pm: the joining day is no_tasks (or not closed at all)');
select ok(coalesce((select status::text from public.day_results where user_id = pg_temp.u(4) and day = '2026-12-31'), 'no_tasks') = 'no_tasks',
  '12:30am: the joining day is no_tasks (or not closed at all)');
select is((select count(*)::int from public.miss_items
            where (member_id in (pg_temp.u(1), pg_temp.u(2), pg_temp.u(3)) and day = '2026-12-30')
               or (member_id = pg_temp.u(4) and day = '2026-12-31')), 0,
  'Nothing is owed for any joining day: no voice note, buddy note or donation');
select is((select count(*)::int from public.day_results
            where ((user_id in (pg_temp.u(1), pg_temp.u(2), pg_temp.u(3)) and day = '2026-12-30')
                or (user_id = pg_temp.u(4) and day = '2026-12-31'))
              and status::text = 'missed'), 0, 'No joining day is missed, for anyone');

-- Her first real day: the 31st (or the 1st). FIRST-PRAYERS (20270222898000): it's her first day with prayers and she has no
-- actions of her own, so untouched it closes at its own lock as "nothing to do", not missed, and owes nothing.
select is((select status::text from public.day_results where user_id = pg_temp.u(1) and day = '2026-12-31'), 'no_tasks',
  '8:30pm: her first day with prayers closes at its lock; untouched, with no actions of her own, it is nothing to do');
select is((select count(*)::int from public.miss_items where member_id = pg_temp.u(1) and day = '2026-12-31' and kind::text = 'reflection_note'), 0,
  'and owes no voice note');
select is((select count(*)::int from public.day_results where user_id = pg_temp.u(4) and day = '2027-01-01'), 0,
  '12:30am: her first day with prayers (1 Jan) has not closed yet');
select is((select count(*)::int from public.coin_ledger where user_id in (pg_temp.u(1), pg_temp.u(2), pg_temp.u(3), pg_temp.u(4))
            and amount > 0), 0, 'No coins for a joining day');
select is((select count(*)::int from public.xp_ledger where user_id in (pg_temp.u(1), pg_temp.u(2), pg_temp.u(3), pg_temp.u(4))), 0,
  'No XP for a joining day');

-- Ticking all five on the first day (from 9pm, before the lock) makes it a perfect day.
select pg_temp.at('2027-01-01 21:00+01');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(4), 'role', 'authenticated')::text, true);
create temp table first_day as select t.id from private.tasks_on('f1a70000-0000-4000-8000-0000000000a1', pg_temp.u(4), '2027-01-01') t;
grant select on first_day to authenticated;
set local role authenticated;
select public.set_task_done(id, '2027-01-01', true, gen_random_uuid()) from first_day;
reset role;
select pg_temp.at('2027-01-02 00:15+01');
select pg_temp.drain();
select is((select status::text from public.day_results where user_id = pg_temp.u(4) and day = '2027-01-01'), 'perfect',
  '12:30am: all five ticked on her first day is a perfect day');
select is((select count(*)::int from public.miss_items where member_id = pg_temp.u(4)), 0, 'and owes nothing');

-- RULES-FIRST: accepted the next morning, so her Day 1 is the day after that; the 31st doesn't count.
select is((select first_day from private.rules_first where user_id = pg_temp.u(5)), '2027-01-01'::date,
  'Accepted at 9am on the 31st: Day 1 is 1 January');
select is(pg_temp.actions(5, '2026-12-31'), 0, 'so the 31st has no actions for her');
select is(pg_temp.actions(5, '2027-01-01'), 5, 'and her prayers count from 1 January');
select is((select count(*)::int from public.day_results where user_id = pg_temp.u(5) and day <= '2026-12-31' and status::text = 'missed'), 0,
  'neither the 30th nor the 31st is missed');
select is((select count(*)::int from public.miss_items where member_id = pg_temp.u(5) and day <= '2026-12-31'), 0, 'and she owes nothing for them');
-- Never accepted: nothing counts, nothing is missed, nothing is owed.
select is((select first_day from private.rules_first where user_id = pg_temp.u(6)), null::date, 'Not accepted: no Day 1 yet');
select is(pg_temp.actions(6, '2027-01-01'), 0, 'no actions while the rules wait');
select is((select count(*)::int from public.day_results where user_id = pg_temp.u(6) and status::text = 'missed')
         + (select count(*)::int from public.miss_items where member_id = pg_temp.u(6)), 0, 'no missed day and nothing owed');

select * from finish();
rollback;
