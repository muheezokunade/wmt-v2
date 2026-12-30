-- COACH-SUMS: what the simulator worked out, for the coach. Off by default, rests on past goals, and the member's own only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select no_plan();
insert into auth.users (id, email) select ('c0ac5000-0000-4000-8000-0000000000e' || u)::uuid, 'sums-' || u || '@example.test' from generate_series(1, 2) u;
insert into public.spaces (id, slug, name) values ('c0ac5000-0000-4000-8000-0000000000a1', 'coach-sums', 'One');
insert into public.space_settings (space_id) values ('c0ac5000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id, role)
select 'c0ac5000-0000-4000-8000-0000000000a1', ('c0ac5000-0000-4000-8000-0000000000e' || u)::uuid, 'member' from generate_series(1, 2) u;
create function pg_temp.uid(u int) returns uuid language sql as $$ select ('c0ac5000-0000-4000-8000-0000000000e' || u)::uuid $$;
create function pg_temp.act_as(u int) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(u), 'role', 'authenticated')::text, true); execute 'set local role authenticated'; end $$;
create function pg_temp.as_postgres() returns void language plpgsql as $$ begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $$;
create function pg_temp.sums() returns jsonb language sql as $$ select public.my_coach_sums('c0ac5000-0000-4000-8000-0000000000a1') $$;
create function pg_temp.turn(p_on boolean, p_version text default '2026-12-30') returns void language sql as $$ select public.coach_sums_set('c0ac5000-0000-4000-8000-0000000000a1', p_on, p_version) $$;
create function pg_temp.turn_past(p_on boolean) returns void language sql as $$ select public.coach_past_set('c0ac5000-0000-4000-8000-0000000000a1', p_on, '2026-12-28') $$;

-- One goal of each member this month with a snapshot; the first has another without one, one from last month, and one they dropped.
create temporary table day as select private.member_today(pg_temp.uid(1)) as today, date_trunc('month', private.member_today(pg_temp.uid(1)))::date as month;
grant select on day to authenticated;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, dropped_from)
select ('c0ac5000-0000-4000-8000-0000000000b' || n)::uuid, 'c0ac5000-0000-4000-8000-0000000000a1', pg_temp.uid(u), (d.month - make_interval(months => ago))::date, 'learning', title, 240, 'pages',
       case when gone then d.today end
  from day d, (values (1, 1, 0, 'Read more', false), (2, 1, 0, 'Learn to sew', false), (3, 1, 1, 'Read last month', false), (4, 2, 0, 'Theirs', false), (5, 1, 0, 'Given up', true)) v(n, u, ago, title, gone);
insert into public.goal_snapshots (goal_id, space_id, user_id, month, taken_on, until, recorded, recorded_from, projected, activity, unit, basis, rate, per_week, each_time, series, engine)
select g.id, g.space_id, g.owner_id, g.month, g.month, (date_trunc('year', d.today) + interval '2 years - 1 day')::date, 10, date_trunc('year', g.month)::date, 2300, 'general', 'pages', 'own', 0.8, 56, 8, '{}', 1
  from public.goals g, day d where g.space_id = 'c0ac5000-0000-4000-8000-0000000000a1' and g.title <> 'Learn to sew';

select is((select enabled from public.platform_flags where key = 'coach_sums'), false, 'its own flag is off by default');
update public.platform_flags set enabled = true where key in ('coach', 'coach_past');
insert into private.coach_people (user_id) values (pg_temp.uid(1)), (pg_temp.uid(2));
select pg_temp.act_as(1);
select public.coach_agree('2026-12-28', true);
select pg_temp.turn_past(true);
select ok(not public.my_coach() ? 'sums', 'the flag off: the app isn''t even told about it');
select throws_ok($$ select pg_temp.turn(true) $$, '22023', 'closed', 'and it can''t be turned on');
select is(pg_temp.sums() -> 'rows', '[]'::jsonb, 'and nothing comes');
select pg_temp.as_postgres();
update public.platform_flags set enabled = true where key = 'coach_sums';

select pg_temp.act_as(1);
select is(public.my_coach() -> 'sums', 'false'::jsonb, 'the flag on: offered, and off');
select is(pg_temp.sums() -> 'rows', '[]'::jsonb, 'off: nothing');
select throws_ok($$ select pg_temp.turn(true, '2026-01-01') $$, '22023', 'old_version', 'only the words as they are now');
select lives_ok($$ select pg_temp.turn(true) $$, 'on');
select is(public.my_coach() -> 'sums', 'true'::jsonb, 'and it says so');
select is(pg_temp.sums(), (select jsonb_build_object('today', today, 'rows', jsonb_build_array(jsonb_build_object('goal', 'c0ac5000-0000-4000-8000-0000000000b1', 'title', 'Read more', 'day', month,
  'until', (date_trunc('year', today) + interval '2 years - 1 day')::date, 'recorded', 10, 'projected', 2300, 'unit', 'pages', 'activity', 'general', 'basis', 'own'))) from day),
  'their own goal of this month, with its total and the day: no pace, no days, nobody else''s, not last month''s and not one they dropped');
select ok(public.export_my_data()::text ~ 'sums_version', 'Download my data has the switch');

-- It rests on past goals.
select pg_temp.turn_past(false);
select ok(not public.my_coach() ? 'sums', 'past goals off: not offered');
select is(pg_temp.sums() -> 'rows', '[]'::jsonb, 'and nothing comes');
select throws_ok($$ select pg_temp.turn(true) $$, '22023', 'not_agreed', 'nor can it be turned on alone');
select pg_temp.as_postgres();
-- In one transaction now() stands still, so the first agreement is put a minute back.
update public.coach_consents set past_on_at = now() - interval '2 minutes', past_off_at = now() - interval '1 minute', sums_on_at = now() - interval '2 minutes' where user_id = pg_temp.uid(1);
select pg_temp.act_as(1);
select pg_temp.turn_past(true);
select is(public.my_coach() -> 'sums', 'false'::jsonb, 'past goals on again: this stays off until they agree again');
select is(pg_temp.sums() -> 'rows', '[]'::jsonb, 'and nothing comes');
select pg_temp.turn(true);
select is(jsonb_array_length(pg_temp.sums() -> 'rows'), 1, 'agreed again: back');
select lives_ok($$ select pg_temp.turn(false, null) $$, 'off always works');
select is(pg_temp.sums() -> 'rows', '[]'::jsonb, 'and nothing comes');
select pg_temp.turn(true);

-- Stop, the flag, the list, and who they are.
select pg_temp.as_postgres();
update public.platform_flags set enabled = false where key = 'coach_sums';
select pg_temp.act_as(1);
select is(pg_temp.sums() -> 'rows', '[]'::jsonb, 'our own switch off: nothing, whatever they chose');
select lives_ok($$ select pg_temp.turn(false, null) $$, 'and they can still turn it off');
select pg_temp.as_postgres();
update public.platform_flags set enabled = true where key = 'coach_sums';
select pg_temp.act_as(1);
select pg_temp.turn(true);
select public.coach_stop();
select is(pg_temp.sums() -> 'rows', '[]'::jsonb, 'Stop turns it off');
select public.coach_agree('2026-12-28', true);
select ok(not public.my_coach() ? 'sums', 'and agreeing to the coach again leaves it off');
select pg_temp.act_as(2);
select is(pg_temp.sums() -> 'rows', '[]'::jsonb, 'somebody else, who never agreed: nothing');
select throws_ok($$ select private.coach_sums_on(pg_temp.uid(1)) $$, '42501', null, 'nor can they ask about anyone');
select pg_temp.as_postgres();
set local role anon;
select throws_ok($$ select public.my_coach_sums('c0ac5000-0000-4000-8000-0000000000a1') $$, '42501', null, 'nobody signed out can ask');
select throws_ok($$ select public.coach_sums_set('c0ac5000-0000-4000-8000-0000000000a1', true, '2026-12-30') $$, '42501', null, 'or turn it on');
reset role;
select * from finish();
rollback;
