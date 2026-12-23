-- DAY-ONE: nobody is quiet before their first day, and being quiet is counted from it; the morning after a missed day
-- says when each thing is due. u1 signs up on Mon 1 March 2027 and accepts the rules on Sat 6; u2 has been here since
-- January and last ticked on 3 March; u3, in New York, signs up and accepts on the same Monday. 15:00 in Lagos.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(13);

create function pg_temp.u(n int) returns uuid language sql as $$ select ('2f100000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.s() returns uuid language sql as $$ select '2f100000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.quiet(n int) returns int language sql as $$ select private.quiet_days(pg_temp.s(), pg_temp.u(n)) $$;
create function pg_temp.join(n int) returns text language sql as $$
  select private.join_membership(pg_temp.s(), pg_temp.u(n), 'member', '{}'::jsonb, null, null)
$$;
create function pg_temp.accept(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.accept_covenant(pg_temp.s());
  execute 'reset role';
end $$;
create function pg_temp.told(n int) returns text language sql as $$
  select body from public.notifications where user_id = pg_temp.u(n) and title = 'Yesterday was missed'
$$;

select pg_temp.at('2027-03-01 14:00+00');
insert into auth.users (id, email) select pg_temp.u(n), 'd1-u' || n || '@example.test' from generate_series(1, 3) n;
update public.profiles set gender = 'sister', first_name = 'Test' where id in (select pg_temp.u(n) from generate_series(1, 3) n);
update public.profiles set time_zone = 'America/New_York' where id = pg_temp.u(3);
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'd1-one', 'Day one');
insert into public.space_settings (space_id, salah_built_in, use_member_time_zone, lock_time) values (pg_temp.s(), true, true, '23:00');
insert into public.memberships (space_id, user_id, created_at) values (pg_temp.s(), pg_temp.u(2), '2027-01-05 09:00+00');
select is(pg_temp.join(1) || ' ' || pg_temp.join(3), 'joined joined', 'u1 and u3 sign up');
-- The clock of the test, not of the machine.
alter table public.memberships disable trigger user;
update public.memberships set created_at = '2027-03-01 14:00+00' where space_id = pg_temp.s() and user_id <> pg_temp.u(2);
alter table public.memberships enable trigger user;
select pg_temp.accept(3);
select pg_temp.at('2027-03-03 14:00+00');
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select pg_temp.s(), t.id, pg_temp.u(2), '2027-03-03', true, '2027-03-03 14:00+00', gen_random_uuid()
  from public.tasks t where t.space_id = pg_temp.s() and t.owner_id = pg_temp.u(2) and t.builtin = 'fajr';

select pg_temp.at('2027-03-06 14:00+00');
select is(pg_temp.quiet(1), 0, 'five days after signing up, the rules not accepted: her days wait, so she isn''t quiet');
select pg_temp.accept(1);
select is(pg_temp.quiet(1), 0, 'nor on the day she accepts, before her first day (it was 5)');
select is(pg_temp.quiet(2), 3, 'an earlier member is quiet from her last tick, as before');
select is(pg_temp.quiet(3), 4, 'u3 accepted on the Monday: Day 1 was Tuesday in New York, four days and more ago');
select pg_temp.at('2027-03-07 22:30+00');
select is(pg_temp.quiet(1), 0, 'Day 1, not a tick: not quiet yet');
select pg_temp.at('2027-03-08 22:30+00');
select is(pg_temp.quiet(1), 1, 'the next day: one');
select pg_temp.at('2027-03-08 23:30+00');
select is(pg_temp.quiet(1), 2, 'two whole days since Day 1 began, on her own clock: quiet');

-- The morning after ---------------------------------------------------------------------------------
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
select pg_temp.s(), pg_temp.u(n), '2027-03-07', 'missed', 5, 0, 0 from generate_series(1, 2) n
on conflict (space_id, user_id, day) do update set status = 'missed';
delete from public.miss_items where space_id = pg_temp.s();
insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds, amount_kobo, status) values
  (pg_temp.s(), pg_temp.u(1), pg_temp.u(1), '2027-03-07', 'reflection_note', '2027-03-08 08:00+00', 300, null, 'open'),
  (pg_temp.s(), pg_temp.u(1), pg_temp.u(1), '2027-03-07', 'donation', '2027-03-10 22:00+00', null, 500000, 'open'),
  (pg_temp.s(), pg_temp.u(2), pg_temp.u(2), '2027-03-07', 'reflection_note', '2027-03-08 08:00+00', 300, null, 'submitted'),
  (pg_temp.s(), pg_temp.u(2), pg_temp.u(2), '2027-03-07', 'donation', '2027-03-10 22:00+00', null, 500000, 'open');
select pg_temp.at('2027-03-08 05:30+00');   -- 6:30am
select is(private.queue_missed_morning(pg_temp.s(), pg_temp.u(1), private.rules_now()) || '', '1', 'told once');
select is(pg_temp.told(1), 'You owe a 5-minute voice note by 9am, and the proof of a ₦5,000 donation by 11pm Wed.',
  'each thing by its own deadline (it said both by 9am)');
select is(private.queue_missed_morning(pg_temp.s(), pg_temp.u(2), private.rules_now()) || '', '1', 'and u2');
select is(pg_temp.told(2), 'You owe the proof of a ₦5,000 donation by 11pm Wed.', 'the voice note is sent already: only the donation is left');

select ok(not has_function_privilege('authenticated', 'private.quiet_days(uuid,uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.queue_missed_morning(uuid,uuid,timestamptz)', 'execute'), 'neither can be called from outside');
select * from finish();
rollback;
