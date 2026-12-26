-- NEWCOMERS (891000; Reviewer, #830 25 Dec 16:11): on a practice day the family and the buddy see no "MUST left": the day
-- doesn't count. From the first counted day, as before. Made-up people in a group of their own, whose season starts 1 January.
--   n signs up on Sun 27 December and, on Mon 28 and Fri 1 January, has four actions done and her MUST open (80%): December's
--   goal and January's, the same five actions each.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(3);

create function pg_temp.u(k text) returns uuid language sql immutable as $$ select ('89100000-0000-4000-8000-' || lpad(k, 12, '0'))::uuid $$;
create function pg_temp.s() returns uuid language sql as $$ select pg_temp.u('900') $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.day_of(p_day date) returns void language sql as $$
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select pg_temp.s(), t.id, pg_temp.u('3'), p_day, true, now(), gen_random_uuid()
    from public.tasks t where t.owner_id = pg_temp.u('3') and not t.must and t.title like 'Small %' $$;

select pg_temp.at('2026-12-27 09:00+00');
insert into auth.users (id, email) select pg_temp.u(k), 'pm-' || k || '@example.test' from unnest(array['1', '3']) k;
update public.profiles set gender = 'sister', first_name = 'Test', time_zone = 'Africa/Lagos' where id in (pg_temp.u('1'), pg_temp.u('3'));
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'pm-one', 'Practice MUST, disposable');
insert into public.space_settings (space_id, salah_built_in, use_member_time_zone, open_seasons) values (pg_temp.s(), false, true, '{2027}');
insert into public.memberships (space_id, user_id, role) values (pg_temp.s(), pg_temp.u('1'), 'owner');
insert into private.season_first_days (space_id, season, first_day, signups_from) values (pg_temp.s(), '2027', '2027-01-01', '2026-12-26');
select private.join_membership(pg_temp.s(), pg_temp.u('3'), 'member', '{}'::jsonb, null, null);
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('3'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select public.accept_covenant(pg_temp.s());
reset role;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
values (pg_temp.u('950'), pg_temp.s(), pg_temp.u('3'), '2026-12-01', 'health', 'Practice', 30, 'days'),
       (pg_temp.u('951'), pg_temp.s(), pg_temp.u('3'), '2027-01-01', 'health', 'January', 30, 'days');
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, schedule, anchor, amount, must, effective_from)
select pg_temp.u(k::text), pg_temp.s(), pg_temp.u('3'), pg_temp.u(case when k < 20 then '950' else '951' end), pg_temp.u(k::text),
       case when k in (15, 25) then 'The MUST' else 'Small ' || k end, 'daily', 'any_time', 1, k in (15, 25), '2026-12-27'
  from unnest(array[11, 12, 13, 14, 15, 21, 22, 23, 24, 25]) k;

select pg_temp.at('2026-12-28 15:00+00');
select pg_temp.day_of('2026-12-28');
select is(private.counts_on(pg_temp.s(), pg_temp.u('3'), '2026-12-28'), false, 'PM-1: Monday 28 December is a practice day');
select is(private.family_must_left(pg_temp.s(), pg_temp.u('3')), null, 'PM-2: 80% with her MUST open: no "MUST left" for her family or buddy');

select pg_temp.at('2027-01-01 15:00+00');
select pg_temp.day_of('2027-01-01');
select is(private.family_must_left(pg_temp.s(), pg_temp.u('3')), 1, 'PM-3: the same on 1 January, a counted day: "1 MUST left", as before');

select * from finish();
rollback;
