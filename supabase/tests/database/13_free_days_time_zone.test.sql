-- D-12: the free-days list (DEC-17) and the member's time zone setting (DEC-19). Done when: a free
-- day pauses tasks for every member; a zone change applies from the next day, at most once in 30
-- days, and is in the audit log. Space F: owner o; m1 in Lagos, m2 on UTC. Own rows only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(20);

insert into auth.users (id, email) values
  ('d1200000-0000-4000-8000-0000000000e0', 'd12-owner@example.test'),
  ('d1200000-0000-4000-8000-0000000000e1', 'd12-m1@example.test'),
  ('d1200000-0000-4000-8000-0000000000e2', 'd12-m2@example.test');
update public.profiles set time_zone = 'UTC' where id = 'd1200000-0000-4000-8000-0000000000e2';
insert into public.spaces (id, slug, name) values ('d1200000-0000-4000-8000-0000000000a1', 'd12-free', 'Free days');
insert into public.space_settings (space_id) values ('d1200000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id, role, created_at) values
  ('d1200000-0000-4000-8000-0000000000a1', 'd1200000-0000-4000-8000-0000000000e0', 'owner', '2027-03-09 06:00+00'),
  ('d1200000-0000-4000-8000-0000000000a1', 'd1200000-0000-4000-8000-0000000000e1', 'member', '2027-03-09 06:00+00'),
  ('d1200000-0000-4000-8000-0000000000a1', 'd1200000-0000-4000-8000-0000000000e2', 'member', '2027-03-09 06:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('d1200000-0000-4000-8000-0000000000b' || n)::uuid, 'd1200000-0000-4000-8000-0000000000a1',
       ('d1200000-0000-4000-8000-0000000000e' || n)::uuid, '2027-03-01', 'faith', 'Salah', 150, 'prayers'
  from generate_series(1, 2) n;
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from)
select 'd1200000-0000-4000-8000-0000000000a1', ('d1200000-0000-4000-8000-0000000000e' || n)::uuid,
       ('d1200000-0000-4000-8000-0000000000b' || n)::uuid, 'Fajr', '2027-03-01'
  from generate_series(1, 2) n;

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;

-- Free days -----------------------------------------------------------------------------------
select pg_temp.at('2027-03-09 12:00+00');
select pg_temp.act_as('d1200000-0000-4000-8000-0000000000e1');
select throws_ok($$ select public.add_free_day('d1200000-0000-4000-8000-0000000000a1', '2027-03-10', 'Eid') $$,
  '42501', 'not_allowed', 'members can''t add free days');
select pg_temp.act_as('d1200000-0000-4000-8000-0000000000e0');
select lives_ok($$ select public.add_free_day('d1200000-0000-4000-8000-0000000000a1', '2027-03-10', 'Test Eid') $$,
  'the owner adds a free day');
select throws_ok($$ select public.add_free_day('d1200000-0000-4000-8000-0000000000a1', '2027-03-10', 'Again') $$,
  'P0001', 'already_free', 'once per day');
select throws_ok($$ select public.add_free_day('d1200000-0000-4000-8000-0000000000a1', '2027-03-08', 'Too late') $$,
  'P0001', 'day_passed', 'not for a day that has passed');
select throws_ok($$ select public.add_free_day('d1200000-0000-4000-8000-0000000000a1', '2027-03-20', ' ') $$,
  'P0001', 'reason_needed', 'with a reason');
select lives_ok($$ select public.add_free_day('d1200000-0000-4000-8000-0000000000a1', '2027-03-20', 'Later') $$, 'another, later');
reset role;

select pg_temp.at('2027-03-11 01:00+00');
select results_eq(
  $$ select private.close_member_day('d1200000-0000-4000-8000-0000000000a1', u, '2027-03-10')::text
       from unnest(array['d1200000-0000-4000-8000-0000000000e1', 'd1200000-0000-4000-8000-0000000000e2']::uuid[]) u $$,
  $$ values ('free'), ('free') $$, 'a free day is free for every member, whatever their time zone');
select pg_temp.act_as('d1200000-0000-4000-8000-0000000000e0');
select throws_ok($$ select public.remove_free_day('d1200000-0000-4000-8000-0000000000a1', '2027-03-10') $$,
  'P0001', 'day_passed', 'a free day that has passed stays');
select lives_ok($$ select public.remove_free_day('d1200000-0000-4000-8000-0000000000a1', '2027-03-20') $$,
  'one still ahead can be removed');
reset role;
select is((select count(*)::int from public.audit_log where space_id = 'd1200000-0000-4000-8000-0000000000a1'
            and action in ('free_day.added', 'free_day.removed')), 3, 'each change is in the audit log');

-- Time zone (DEC-19) ----------------------------------------------------------------------------
select pg_temp.at('2027-03-11 10:00+00');
select pg_temp.act_as('d1200000-0000-4000-8000-0000000000e1');
select throws_ok($$ update public.profiles set time_zone = 'Europe/London' where id = 'd1200000-0000-4000-8000-0000000000e1' $$,
  '42501', null, 'members can''t change their zone directly');
select throws_ok($$ select public.set_my_time_zone('Mars/Olympus') $$, '22023', 'invalid_time_zone', 'only real zones');
select is(public.set_my_time_zone('Europe/London'), '2027-03-12'::date, 'a change starts the next day');
select throws_ok($$ select public.set_my_time_zone('UTC') $$, 'P0001', 'too_soon', 'and can''t be made again within 30 days');
reset role;
select is((select details ->> 'to' from public.audit_log where action = 'profile.time_zone_changed'
            and target_id = 'd1200000-0000-4000-8000-0000000000e1'), 'Europe/London', 'it is in the audit log');

select pg_temp.at('2027-03-11 22:59+00');   -- 23:59 on the 11th in Lagos
select is(private.member_today('d1200000-0000-4000-8000-0000000000e1'), '2027-03-11'::date, 'until her midnight, Lagos is in force');
select pg_temp.at('2027-03-11 23:30+00');   -- 00:30 on the 12th in Lagos, still 23:30 on the 11th in London
select is(private.member_today('d1200000-0000-4000-8000-0000000000e1'), '2027-03-12'::date,
  'moving west, the 11th never comes back: Lagos stays in force until London reaches the 12th too');
select pg_temp.at('2027-03-12 00:30+00');   -- 01:30 on the 12th in Lagos, 00:30 in London
select is(private.member_time_zone('d1200000-0000-4000-8000-0000000000a1', 'd1200000-0000-4000-8000-0000000000e1'), 'Europe/London',
  'from the 12th, London is');
select is(private.lock_at('d1200000-0000-4000-8000-0000000000a1', 'd1200000-0000-4000-8000-0000000000e1', '2027-03-12'),
  '2027-03-12 23:00+00'::timestamptz, 'and her 11pm lock follows it');

select pg_temp.at('2027-04-11 10:01+00');
select pg_temp.act_as('d1200000-0000-4000-8000-0000000000e1');
select lives_ok($$ select public.set_my_time_zone('Africa/Lagos') $$, '30 days on, she can change it again');

select * from finish();
rollback;
