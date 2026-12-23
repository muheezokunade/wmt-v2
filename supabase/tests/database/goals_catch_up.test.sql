-- GOALS-CATCH-UP (560000): goals the job missed at the turn of the month carry on later. Made-up people in Lagos (UTC+1).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(17);

create function pg_temp.u(n int) returns uuid language sql as $$ select ('ca7c0000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.s() returns uuid language sql as $$ select 'ca7c0000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.job() returns void language plpgsql as $$
begin
  delete from private.producer_progress where producer = 'recurring';
  perform private.queue_due_notifications();
end $$;
create function pg_temp.goal(n int, p_month date, p_title text) returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.goals (space_id, owner_id, month, pillar, title, target_value, target_unit, created_at)
  values (pg_temp.s(), pg_temp.u(n), p_month, 'health', p_title, 30, 'walks', p_month + time '09:00') returning id into v;
  insert into public.tasks (space_id, owner_id, goal_id, title, schedule, anchor, effective_from, created_at)
  values (pg_temp.s(), pg_temp.u(n), v, p_title || ' daily', 'daily', 'any_time', p_month + 1, p_month + time '09:00');
  return v;
end $$;
create function pg_temp.asked(n int, p_day date) returns text language sql as $$
  select coalesce(string_agg(t.title, ', ' order by t.title), 'nothing') from private.tasks_on(pg_temp.s(), pg_temp.u(n), p_day) t where t.builtin is null $$;
create function pg_temp.told(n int) returns text language sql as $$
  select coalesce(string_agg(title || ' | ' || body, ' // ' order by dedupe_key), 'nothing') from public.notifications where user_id = pg_temp.u(n) and dedupe_key like 'month-plan:%' $$;
create function pg_temp.copies(n int, p_month date) returns int language sql as $$ select count(*)::int from public.goals where owner_id = pg_temp.u(n) and month = p_month $$;

select pg_temp.at('2027-03-01 08:00+00');
insert into auth.users (id, email) select pg_temp.u(n), 'cat-u' || n || '@example.test' from generate_series(1, 8) n;
update public.profiles set gender = 'sister', first_name = 'Cat' || right(id::text, 1), time_zone = 'Africa/Lagos' where id in (select pg_temp.u(n) from generate_series(1, 8) n);
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'cat-one', 'Catch up');
insert into public.space_settings (space_id, salah_built_in, use_member_time_zone, lock_time) values (pg_temp.s(), false, true, '23:00');
insert into public.memberships (space_id, user_id, role, created_at) select pg_temp.s(), pg_temp.u(n), 'member', '2027-02-20 09:00+00' from generate_series(1, 8) n;
-- 1 is missed; 2 confirmed April and dropped everything; 3 has added an April goal of their own; 4 dropped their March goal;
-- 5 added an April goal and dropped it; 6's zone is Toronto; 7 has no goals; 8's goals fail to copy until the 5th.
create temp table g as select n, pg_temp.goal(n, '2027-03-01', 'Walk') as id from unnest(array[1, 2, 3, 4, 5, 6, 8]) n;
insert into private.month_plans (space_id, user_id, month, planned_at) values (pg_temp.s(), pg_temp.u(2), '2027-04-01', '2027-03-31 12:00+00');
select pg_temp.goal(3, '2027-04-01', 'Swim');
update public.goals set dropped_from = '2027-03-20' where owner_id = pg_temp.u(4);
select pg_temp.goal(5, '2027-04-01', 'Read');
update public.goals set dropped_from = '2027-04-02' where owner_id = pg_temp.u(5) and month = '2027-04-01';
update public.profiles set time_zone = 'America/Toronto' where id = pg_temp.u(6);
create function pg_temp.fail_8() returns trigger language plpgsql as $$
begin if new.owner_id = pg_temp.u(8) and new.month = '2027-04-01' then raise exception 'made to fail'; end if; return new; end $$;
create trigger fail_8 before insert on public.goals for each row execute function pg_temp.fail_8();

-- The job didn't run at all from noon on the 31st to noon on the 1st. It comes back at 3pm in Lagos, 10am in Toronto.
select pg_temp.at('2027-04-01 14:05+00');
select is(pg_temp.asked(1, '2027-04-01'), 'nothing', 'setup: nothing was copied in time');
select pg_temp.job();
select is(pg_temp.asked(1, '2027-04-02'), 'Walk daily', 'missed at the turn of the month: their goals carry on from the next day');
select is(pg_temp.asked(1, '2027-04-01'), 'nothing', 'the day already begun doesn''t change');
select is(pg_temp.told(1), 'Your goals carry on into April | Their actions start tomorrow, Fri 2 Apr.', 'told when they start, and nothing about a noon that has passed');
select is(pg_temp.copies(2, '2027-04-01'), 0, 'planned April with nothing in it: left alone');
select is(pg_temp.asked(3, '2027-04-10'), 'Swim daily', 'has a goal of their own in April: left alone');
select is(pg_temp.copies(4, '2027-04-01'), 0, 'a goal they dropped in March doesn''t come back');
select is(pg_temp.asked(5, '2027-04-10') || ' ' || pg_temp.copies(5, '2027-04-01'), 'nothing 1', 'added an April goal and dropped it: that was their plan');
select is(pg_temp.told(6), 'Your goals carry on into April | Change or drop one by noon on Thu 1 Apr. If you''re happy with them, there''s nothing to do.', 'still before noon in Toronto: the ordinary way');
select is(pg_temp.told(7) || ' ' || pg_temp.copies(7, '2027-04-01'), 'nothing 0', 'no goals in March: nothing to carry');
select is(pg_temp.copies(8, '2027-04-01'), 0, 'one whose copy fails doesn''t stop the others');

select pg_temp.at('2027-04-01 14:20+00');
select pg_temp.job();
select is(pg_temp.copies(1, '2027-04-01') || ' ' || (select count(*) from public.notifications where user_id = pg_temp.u(1) and dedupe_key like 'month-plan:%'), '1 1', 'the next run copies and says nothing more');
drop trigger fail_8 on public.goals;
select pg_temp.at('2027-04-05 09:05+00');
select pg_temp.job();
select is(pg_temp.asked(8, '2027-04-05') || ' / ' || pg_temp.asked(8, '2027-04-06'), 'nothing / Walk daily', 'once the error is fixed on the 5th, theirs start on the 6th');

-- On a month's last day it's the next month's turn.
delete from public.goals where owner_id = pg_temp.u(8) and month = '2027-04-01';
delete from private.month_plans where user_id = pg_temp.u(8);
select pg_temp.at('2027-04-30 08:05+00');
select pg_temp.job();
select is(pg_temp.copies(8, '2027-04-01'), 0, 'the last morning of the month: nothing is added to a month with no days left');

-- Months before January 2027 stay as their members left them.
insert into public.goals (space_id, owner_id, month, pillar, title, target_value, target_unit, created_at) values (pg_temp.s(), pg_temp.u(7), '2026-11-01', 'health', 'Old walk', 30, 'walks', '2026-11-01');
select pg_temp.at('2026-12-26 09:05+00');
select is(private.catch_up_month(pg_temp.s(), pg_temp.u(7), '2026-12-26 09:05+00'), 0, 'someone with goals in November and none in December isn''t given any on 26 December');
select is(pg_temp.copies(7, '2026-12-01'), 0, 'and has none');
select ok(not has_function_privilege('authenticated', 'private.catch_up_month(uuid,uuid,timestamptz)', 'execute'), 'can''t be reached from the app');
select * from finish();
rollback;
