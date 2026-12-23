-- ONE-TURN-EACH (560000): an error for one member in the reminders job stops nobody else's. Made-up people in Lagos (UTC+1).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(18);

create function pg_temp.u(n int) returns uuid language sql as $$ select ('07e00000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.s() returns uuid language sql as $$ select '07e00000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.job() returns void language plpgsql as $$
begin
  delete from private.producer_progress where producer = 'recurring';
  perform private.run_job('wmt-queue-notifications');
end $$;
create function pg_temp.got(p_key text) returns text language sql as $$
  select coalesce(string_agg(right(n.user_id::text, 1), ' ' order by n.user_id), 'nobody') from public.notifications n where n.space_id = pg_temp.s() and n.dedupe_key like p_key $$;
create function pg_temp.runs() returns text language sql as $$
  select string_agg(case when ok then 'ok' else error_code end, ' ' order by id) from private.job_runs where job = 'wmt-queue-notifications' $$;

delete from private.job_runs;
select pg_temp.at('2027-03-02 08:00+00');
insert into auth.users (id, email) select pg_temp.u(n), 'ote-u' || n || '@example.test' from generate_series(1, 3) n;
update public.profiles set gender = 'sister', first_name = 'Ote' || right(id::text, 1), time_zone = 'Africa/Lagos' where id in (select pg_temp.u(n) from generate_series(1, 3) n);
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'ote-one', 'One turn');
insert into public.space_settings (space_id, salah_built_in, use_member_time_zone, lock_time, weekly_review) values (pg_temp.s(), false, true, '23:00', true);
-- The job goes in this order, so 1 is always before 2 and 3.
insert into public.memberships (id, space_id, user_id, role, created_at) select pg_temp.u(n), pg_temp.s(), pg_temp.u(n), 'member', '2027-02-20 09:00+00' from generate_series(1, 3) n;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, created_at)
select ('07e00000-0000-4000-8000-0000000000b' || n)::uuid, pg_temp.s(), pg_temp.u(n), '2027-03-01', 'health', 'Walk', 30, 'walks', '2027-03-01 09:00+00' from generate_series(1, 3) n;
insert into public.tasks (space_id, owner_id, goal_id, title, schedule, anchor, effective_from, created_at)
select space_id, owner_id, id, 'Walk daily', 'daily', 'any_time', '2027-03-01', '2027-03-01 09:00+00' from public.goals where space_id = pg_temp.s();

-- Every notice whose key starts with wmt.fail can't be written for the first member.
create function pg_temp.fail_one() returns trigger language plpgsql as $$
begin
  if new.user_id = pg_temp.u(1) and new.dedupe_key like current_setting('wmt.fail', true) || '%' then raise exception 'made to fail' using errcode = '22012'; end if;
  return new;
end $$;
create trigger fail_one before insert on public.notifications for each row execute function pg_temp.fail_one();

select set_config('wmt.fail', 'morning:', true);
select pg_temp.at('2027-03-03 05:05+00');
select lives_ok('select pg_temp.job()', 'morning: the run finishes');
select is(pg_temp.got('morning:2027-03-03'), '2 3', 'the first member''s error doesn''t stop the others');
select is(pg_temp.runs(), 'BATCH_FAILED', 'one run recorded, as failed: the health check still sees it');
select set_config('wmt.fail', 'none', true);
select pg_temp.at('2027-03-03 05:20+00');
select pg_temp.job();
select is(pg_temp.got('morning:2027-03-03'), '1 2 3', 'fixed 15 minutes later: the first gets theirs, the others nothing twice');
select is(pg_temp.runs(), 'BATCH_FAILED ok', 'and the run is recorded as fine, once');

select set_config('wmt.fail', 'nudge:', true);
select pg_temp.at('2027-03-03 19:05+00');
select pg_temp.job();
select is(pg_temp.got('nudge:2027-03-03'), '2 3', '8pm nudge: the others get theirs');
select set_config('wmt.fail', 'lastcall:', true);
select pg_temp.at('2027-03-03 21:05+00');
select pg_temp.job();
select is(pg_temp.got('lastcall:2027-03-03'), '2 3', 'an hour before the lock: the others get theirs');

insert into public.miss_items (space_id, member_id, owner_id, day, kind, due_at, min_seconds, status)
select pg_temp.s(), pg_temp.u(n), pg_temp.u(n), '2027-03-03', 'reflection_note', '2027-03-04 08:00+00', 300, 'open' from generate_series(1, 3) n;
select set_config('wmt.fail', 'item:', true);
select pg_temp.at('2027-03-04 06:35+00');
select pg_temp.job();
select is((select string_agg(right(user_id::text, 1), ' ' order by user_id) from public.notifications where space_id = pg_temp.s() and kind = 'deadline'), '2 3', 'something due at 9am: the others are told');
select is(pg_temp.got('morning:2027-03-04'), '2 3', 'the turn is all or nothing, so nothing is sent twice when it''s tried again');
delete from public.miss_items where space_id = pg_temp.s();

-- The weekly review and any other step: the function itself fails.
alter function private.queue_weekly_review_reminder(uuid, uuid, timestamptz) rename to weekly_kept;
create function private.queue_weekly_review_reminder(p_space uuid, p_user uuid, p_now timestamptz) returns integer language plpgsql as $$
begin
  if p_user = pg_temp.u(1) then raise exception 'made to fail'; end if;
  return private.weekly_kept(p_space, p_user, p_now);
end $$;
select set_config('wmt.fail', 'none', true);
select pg_temp.at('2027-03-07 19:05+00');
select pg_temp.job();
select is(pg_temp.got('nudge:2027-03-07'), '2 3', 'weekly review fails for one: the others still get theirs');
select is(pg_temp.got('weekly-review:%'), '2 3', 'and their weekly review reminder');

-- A reminder that keeps failing never stops their goals, and goals that fail never stop their reminders.
select pg_temp.at('2027-03-31 11:05+00');
select pg_temp.job();
select is((select count(*)::int from public.goals where owner_id = pg_temp.u(1) and month = '2027-04-01'), 1, 'reminders fail for the first member: their goals still carry on');
select is(pg_temp.got('month-plan:%'), '1 2 3', 'and everybody is told');
drop function private.queue_weekly_review_reminder(uuid, uuid, timestamptz);
alter function private.weekly_kept(uuid, uuid, timestamptz) rename to queue_weekly_review_reminder;
select set_config('wmt.fail', 'month-plan:2027-05', true);
select pg_temp.at('2027-04-30 11:05+00');
select pg_temp.job();
select is((select string_agg(right(owner_id::text, 1), ' ' order by owner_id) from public.goals where space_id = pg_temp.s() and month = '2027-05-01'), '2 3', 'goals fail for the first member: the others'' carry on');
select pg_temp.at('2027-04-30 19:05+00');
select pg_temp.job();
select is(pg_temp.got('nudge:2027-04-30'), '1 2 3', 'and their evening reminder still comes');
select set_config('wmt.fail', 'none', true);
select pg_temp.at('2027-05-03 08:05+00');
select pg_temp.job();
select is((select string_agg(right(owner_id::text, 1), ' ' order by owner_id) from public.goals where space_id = pg_temp.s() and month = '2027-05-01'), '1 2 3', 'fixed on the 3rd: theirs carry on from the 4th');

-- An error outside anyone's turn is still recorded.
alter table private.producer_progress rename to producer_progress_away;
delete from private.job_runs;
select lives_ok($$ select private.run_job('wmt-queue-notifications') $$, 'an error before the first member doesn''t escape the job');
select is((select ok::text from private.job_runs where job = 'wmt-queue-notifications'), 'false', 'and is recorded as failed');
select * from finish();
rollback;
