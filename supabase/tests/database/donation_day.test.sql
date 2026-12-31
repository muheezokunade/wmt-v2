-- DONATION-DAY (20270222960000, was 900000; Muheez's yes, #830 25 Dec 12:01): a finished day stays good even if that night's donation
-- proof isn't in; ticking pauses from the next day. Made-up members in a group of their own, which asks only for a donation
-- after a missed day (no voice notes, so nothing else is due). Mon 4 January is missed; its proof is due 11pm Thu 7 January.
--   u1 ticks everything on Thursday and sends no proof; u2 ticks nothing on Thursday; u3 sends the proof at 10:30pm on
--   Thursday; u4 sends it after the lock, at 11:30pm, and ticks on Friday.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(12);
-- PAUSED-DAYS (as other tests that need a few days in a row): the rule that only the first paused day asks applies here too.

create function pg_temp.u(n int) returns uuid language sql as $$ select ('90000000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.s() returns uuid language sql as $$ select '90000000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.act_as(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.close(n int, p_day text) returns text language sql as $$
  select private.close_member_day(pg_temp.s(), pg_temp.u(n), p_day::date)::text $$;
create function pg_temp.task(n int) returns uuid language sql as $$ select id from public.tasks where owner_id = pg_temp.u(n) and title = 'Walk' $$;
create function pg_temp.tick(n int, p_day text) returns text language plpgsql as $$
begin
  perform pg_temp.act_as(n);
  perform public.set_task_done(pg_temp.task(n), p_day::date, true, gen_random_uuid(), private.rules_now());
  execute 'reset role';
  return 'ticked';
exception when others then
  execute 'reset role';
  return sqlerrm;
end $$;
create function pg_temp.donation(n int) returns uuid language sql as $$
  select id from public.miss_items where owner_id = pg_temp.u(n) and kind = 'donation' and day = '2027-01-04' $$;
create function pg_temp.send_proof(n int) returns void language plpgsql as $$
declare v_file uuid;
begin
  perform set_config('request.jwt.claims', '', true);   -- the files Worker stores it (the owner as given)
  insert into public.files (space_id, owner_id, kind, r2_key, mime, size_bytes, stored_at)
  values (pg_temp.s(), pg_temp.u(n), 'donation_proof', 'test/' || gen_random_uuid(), 'image/jpeg', 50000, now()) returning id into v_file;
  perform pg_temp.act_as(n);
  perform public.submit_miss_item(pg_temp.donation(n), v_file);
  execute 'reset role';
  -- It's stamped by the real clock. This test's day is made up, so it's stamped by that: or it reads as sent late once the day has passed.
  update public.miss_items set submitted_at = private.rules_now() where id = pg_temp.donation(n);
end $$;

select pg_temp.at('2027-01-01 09:00+00');
set local session_replication_role = replica;
insert into auth.users (id, email) select pg_temp.u(n), 'dd-u' || n || '@example.test' from generate_series(1, 4) n;
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'dd-one', 'Donation day, disposable');
insert into public.space_settings (space_id, salah_built_in, miss_reflection_note, miss_buddy_note, miss_pledge_kobo, miss_pledge_due_hours, use_member_time_zone)
values (pg_temp.s(), false, false, false, 500000, 72, true);
insert into public.profiles (id, first_name, gender, time_zone) select pg_temp.u(n), 'Test', 'sister', 'Africa/Lagos' from generate_series(1, 4) n
  on conflict (id) do update set first_name = excluded.first_name, gender = excluded.gender, time_zone = excluded.time_zone;
insert into public.memberships (space_id, user_id, created_at) select pg_temp.s(), pg_temp.u(n), '2026-12-20' from generate_series(1, 4) n;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select pg_temp.u(n), pg_temp.s(), pg_temp.u(n), '2027-01-01', 'health', 'Walk every day', 30, 'walks' from generate_series(1, 4) n;
insert into public.tasks (space_id, owner_id, goal_id, title, schedule, anchor, amount, effective_from)
select pg_temp.s(), pg_temp.u(n), pg_temp.u(n), 'Walk', 'daily', 'any_time', 1, '2027-01-01' from generate_series(1, 4) n;
set local session_replication_role = origin;

-- Monday 4 January: nobody ticks; Tuesday's close finds it missed, and asks for a donation by 11pm on Thursday.
select pg_temp.at('2027-01-04 22:30+00');
select pg_temp.close(n, '2027-01-04') from generate_series(1, 4) n;
select is((select due_at from public.miss_items where id = pg_temp.donation(1)), private.lock_at(pg_temp.s(), pg_temp.u(1), '2027-01-07'),
  'DD-1: the proof is due at 11pm on Thursday, the minute Thursday locks');
-- Tuesday and Wednesday: everyone ticks.
select pg_temp.at('2027-01-05 12:00+00');
select pg_temp.tick(n, '2027-01-05') from generate_series(1, 4) n;
select pg_temp.at('2027-01-06 12:00+00');
select pg_temp.tick(n, '2027-01-06') from generate_series(1, 4) n;

-- Thursday: u1 ticks at 9pm, u3 sends the proof at 10:30pm and ticks; u2 ticks nothing.
select pg_temp.at('2027-01-07 20:00+00');
select is(pg_temp.tick(1, '2027-01-07'), 'ticked', 'DD-2: on the last day, before 11pm, ticking is open');
select pg_temp.tick(4, '2027-01-07');
select pg_temp.at('2027-01-07 21:30+00');
select pg_temp.send_proof(3);
select pg_temp.tick(3, '2027-01-07');

-- The lock, 11pm Thursday: the close at that minute.
select pg_temp.at('2027-01-07 22:00+00');
select is(pg_temp.close(1, '2027-01-07'), 'perfect', 'DD-3: ticked in full by 11pm, no proof: Thursday stays good');
select is((select blocked from public.day_results where user_id = pg_temp.u(1) and day = '2027-01-07'), false, 'DD-4: and isn''t marked blocked');
select is(pg_temp.close(2, '2027-01-07'), 'missed', 'DD-5: nothing ticked: missed by its ticks, as any day');
select is(pg_temp.close(3, '2027-01-07'), 'perfect', 'DD-6: proof in at 10:30pm: perfect');
select is(pg_temp.close(4, '2027-01-07'), 'perfect', 'DD-7: ticked, proof not in yet: perfect too');

-- After 11pm: ticking pauses for those whose proof isn't in. u4 sends it at 11:30pm.
select pg_temp.at('2027-01-07 22:30+00');
select pg_temp.send_proof(4);
select pg_temp.at('2027-01-08 12:00+00');
select is(pg_temp.tick(1, '2027-01-08'), 'ticking_blocked', 'DD-8: Friday: ticking is paused until the proof is in');
select is(pg_temp.tick(4, '2027-01-08'), 'ticked', 'DD-9: sent after the lock: Friday ticks');
select is(pg_temp.tick(3, '2027-01-08'), 'ticked', 'DD-10: sent before: Friday ticks');
select pg_temp.at('2027-01-08 22:05+00');
select is(pg_temp.close(1, '2027-01-08'), 'missed', 'DD-11: Friday, paused all day, is the first missed day');
select is((select blocked from public.day_results where user_id = pg_temp.u(1) and day = '2027-01-08'), true, 'DD-12: and it was blocked');
select * from finish();
rollback;
