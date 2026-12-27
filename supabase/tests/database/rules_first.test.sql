-- RULES-FIRST: nothing counts for someone who signed up until they accept the rules; Day 1 is the day after, on their own
-- clock. Moved members, and days already closed, stay as they were. Everyone signs up on Mon 1 March 2027.
-- u1 accepts that day; u2 on Thu 4 March, from New York; u3 moved from the old app; u4 signed up, then was moved;
-- u5 was here before, accepted then, left and came back; u6 the same but never accepted; u7 joins a group with a fee and no trial.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(35);
-- PAUSED-DAYS: this file needs several days owed in a row, so its days closed before that rule began.
update private.rule_dates set starts_at = 'infinity' where rule = 'paused_days_add_nothing';

create function pg_temp.u(n int) returns uuid language sql as $$ select ('2f000000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.s(n int default 1) returns uuid language sql as $$ select ('2f000000-0000-4000-8000-0000000000a' || n)::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.act_as(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.join(n int, p_space int default 1) returns text language sql as $$
  select private.join_membership(pg_temp.s(p_space), pg_temp.u(n), 'member', '{}'::jsonb, null, null)
$$;
create function pg_temp.accept(n int) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(n);
  perform public.accept_covenant(pg_temp.s());
  execute 'reset role';
end $$;
create function pg_temp.asks(n int, p_day text) returns int language sql as $$
  select count(*)::int from private.tasks_on(pg_temp.s(), pg_temp.u(n), p_day::date)
$$;
create function pg_temp.close(n int, p_day text, p_space int default 1) returns text language sql as $$
  select private.close_member_day(pg_temp.s(p_space), pg_temp.u(n), p_day::date)::text
$$;
create function pg_temp.owes(n int) returns int language sql as $$ select count(*)::int from public.miss_items where owner_id = pg_temp.u(n) and status <> 'void' $$;

select pg_temp.at('2027-03-01 09:00+00');
insert into auth.users (id, email) select pg_temp.u(n), 'rf-u' || n || '@example.test' from generate_series(1, 7) n;
update public.profiles set gender = 'sister', first_name = 'Test' where id in (select pg_temp.u(n) from generate_series(1, 7) n);
update public.profiles set time_zone = 'America/New_York' where id = pg_temp.u(2);
insert into public.spaces (id, slug, name) values (pg_temp.s(1), 'rf-one', 'Rules'), (pg_temp.s(2), 'rf-fee', 'Fee');
insert into public.space_settings (space_id, salah_built_in, miss_pledge_kobo, use_member_time_zone)
values (pg_temp.s(1), true, 500000, true), (pg_temp.s(2), true, 500000, true);
insert into public.member_plans (space_id, name, amount_kobo, trial_days, active) values (pg_temp.s(1), 'Monthly', 500000, 10, true), (pg_temp.s(2), 'Monthly', 500000, 0, true);
update public.spaces set priced_at = now() where id = pg_temp.s(2);
-- Two earlier members who left. u5 had accepted the rules; u6 never had, and missed a day in February.
insert into public.memberships (space_id, user_id, status, created_at) values
  (pg_temp.s(), pg_temp.u(5), 'left', '2027-02-10 09:00+00'), (pg_temp.s(), pg_temp.u(6), 'left', '2027-02-10 09:00+00');
insert into public.covenant_acceptances (space_id, user_id, version, accepted_at) values (pg_temp.s(), pg_temp.u(5), 'old', '2027-02-10');
insert into public.tasks (space_id, owner_id, builtin, title, schedule, anchor, must, effective_from)
values (pg_temp.s(), pg_temp.u(6), 'fajr', 'Fajr', 'daily', 'after_fajr', false, '2027-02-11');
select is(pg_temp.close(6, '2027-02-20'), 'missed', 'before: a day in February, closed as missed');

-- Signing up ---------------------------------------------------------------------------------------
select is(pg_temp.join(1), 'joined', 'u1 signs up');
select is(pg_temp.join(2), 'joined', 'u2 signs up');
select is(pg_temp.join(4), 'joined', 'u4 signs up');
select is(pg_temp.join(5) || ' ' || pg_temp.join(6), 'rejoined rejoined', 'u5 and u6 come back');
insert into public.memberships (space_id, user_id) values (pg_temp.s(), pg_temp.u(3));
insert into public.onboarding (space_id, user_id, step, from_old_app) values (pg_temp.s(), pg_temp.u(3), 1, true);
select pg_temp.accept(1);
select is(pg_temp.asks(1, '2027-03-01') || '/' || pg_temp.asks(1, '2027-03-02'), '0/5', 'accepting on the day she joins: Day 1 is tomorrow, as before');
select is(pg_temp.asks(2, '2027-03-02') || '/' || pg_temp.asks(2, '2027-04-02'), '0/0', 'not accepted: no day asks for anything');
select is(pg_temp.asks(3, '2027-03-02'), 5, 'moved from the old app, welcome never opened: counts as before');
select is(pg_temp.asks(5, '2027-03-02'), 5, 'back after accepting in an earlier stay: counts from tomorrow');
select is(pg_temp.asks(6, '2027-03-02'), 0, 'back without ever accepting: waits');

-- Tue 2 March: u1 and u2 are buddies, and nobody ticks anything ------------------------------------
insert into public.buddy_families (id, space_id, name) values ('2f000000-0000-4000-8000-0000000000f1', pg_temp.s(), 'Family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
values (pg_temp.s(), '2f000000-0000-4000-8000-0000000000f1', pg_temp.u(1), pg_temp.u(2), 'buddy', '2027-03-01');
select pg_temp.at('2027-03-02 12:00+00');
select pg_temp.act_as(2);
select is((public.my_day(pg_temp.s()) ->> 'rules_first')::boolean, true, 'Today can say why there is nothing to tick');
select throws_ok($$ select public.set_task_done((select id from public.tasks where owner_id = pg_temp.u(2) and builtin = 'asr' and space_id = pg_temp.s()),
                                               '2027-03-02', true, gen_random_uuid()) $$, 'P0001', 'task_not_on_day', 'and a tick sent anyway is refused');
reset role;
select is((select count(*)::int from public.subscriptions where user_id = pg_temp.u(2)), 0, 'so the free trial hasn''t started');
select pg_temp.at('2027-03-03 05:00+00');
select is(pg_temp.close(2, '2027-03-02'), 'no_tasks', 'u2''s day closes as nothing to do');
select is(pg_temp.owes(2), 0, 'and she owes nothing');
-- FIRST-PRAYERS (20270222898000): 2 March is u1's and u3's first day with prayers, and they have only the prayers, so an
-- untouched day is "nothing to do", not missed. u1's first missed day is the Friday, below.
select is(pg_temp.close(3, '2027-03-02'), 'no_tasks', 'the moved member''s day counts as before: their first day with prayers');
select is(pg_temp.close(1, '2027-03-02'), 'no_tasks', 'u1 accepted, so hers counts too, the same way');
select is((select string_agg(kind::text, ',' order by kind::text) from public.miss_items where member_id = pg_temp.u(1) and day = '2027-03-02'),
  null, 'u1 owes nothing for it, and u2, her buddy, isn''t asked for a voice note');

-- u4 is moved from the old app after signing up ----------------------------------------------------
select is(pg_temp.asks(4, '2027-03-03'), 0, 'u4 waits');
insert into public.onboarding (space_id, user_id, step, from_old_app) values (pg_temp.s(), pg_temp.u(4), 1, true);
select is(pg_temp.asks(4, '2027-03-03'), 5, 'once moved, counts like every moved member');

-- Thu 4 March, 10pm in New York (already Friday in Lagos): u2 accepts --------------------------------
select pg_temp.at('2027-03-05 03:00+00');
select pg_temp.accept(2);
select is(pg_temp.asks(2, '2027-03-04') || '/' || pg_temp.asks(2, '2027-03-05'), '0/5', 'Day 1 is Friday, the day after on her own clock');
select pg_temp.act_as(2);
select is((public.my_day(pg_temp.s()) ->> 'rules_first')::boolean, false, 'Today goes back to "your first day starts tomorrow"');
select is(jsonb_array_length(public.my_tomorrow(pg_temp.s()) -> 'tasks') || ' ' || (public.my_tomorrow(pg_temp.s()) ->> 'first_day'), '5 true', 'and shows tomorrow''s plan');
reset role;
update public.profiles set time_zone = 'Pacific/Auckland' where id = pg_temp.u(2);
insert into public.covenant_acceptances (space_id, user_id, version) values (pg_temp.s(), pg_temp.u(2), 'a-later-version');
select is(pg_temp.asks(2, '2027-03-04') || '/' || pg_temp.asks(2, '2027-03-05'), '0/5', 'a new time zone, or a later version of the rules, doesn''t move Day 1');
update public.profiles set time_zone = 'America/New_York' where id = pg_temp.u(2);

select pg_temp.at('2027-03-05 18:00+00');
select pg_temp.act_as(2);
select is((public.set_task_done((select id from public.tasks where owner_id = pg_temp.u(2) and builtin = 'fajr' and space_id = pg_temp.s()),
                                '2027-03-05', true, gen_random_uuid()) ->> 'pct')::int, 20, 'on Day 1 a tick counts');
reset role;
select is((select (trial_ends_at at time zone 'America/New_York')::date from public.subscriptions where user_id = pg_temp.u(2)), '2027-03-14'::date,
  'and her 10 free days start then, none lost to the wait');
select pg_temp.at('2027-03-06 05:00+00');
select is(pg_temp.close(1, '2027-03-05'), 'missed', 'u1 misses the Friday');
select is((select owner_id from public.miss_items where member_id = pg_temp.u(1) and day = '2027-03-05' and kind = 'buddy_note'), pg_temp.u(2),
  'u2 has started, so the buddy''s voice note is asked for again');
select is(pg_temp.close(2, '2027-03-04'), 'no_tasks', 'closing a waiting day again after accepting changes nothing');
select is(pg_temp.close(2, '2027-03-05'), 'missed', 'and from Day 1 a missed day is a missed day');

-- An earlier stay is history: February closes again the same way -------------------------------------
select is(pg_temp.close(6, '2027-02-20'), 'missed', 'a day closed before u6 came back stays missed');
select is(pg_temp.close(6, '2027-03-05'), 'no_tasks', 'and the days since wait');

-- A group with a fee from the start: the unpaid fee alone used to make every day a missed one ---------
select pg_temp.at('2027-03-06 12:00+00');
select is(pg_temp.join(7, 2), 'joined', 'u7 joins it');
select pg_temp.at('2027-03-08 12:00+00');
select is(pg_temp.close(7, '2027-03-07', 2) || ' ' || pg_temp.owes(7), 'no_tasks 0', 'before the rules, nothing is missed or owed');

select ok(not has_table_privilege('authenticated', 'private.rules_first', 'select,insert,update,delete'), 'nobody can read or move Day 1 from outside');

select * from finish();
rollback;
