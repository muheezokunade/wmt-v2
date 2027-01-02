-- GOAL-WINDOW-OWNER (20270223034000, Muheez 2 January): the owner opens goal setting in the middle of a month. Made-up people,
-- in Lagos.  1 the owner.  2 an admin.  3 changes a goal with a plan.  4 drops one.  5 a member it isn't opened for.  6 in Auckland.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(57);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$ select ('f3400000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.s() returns uuid language sql immutable as $$ select 'f3400000-0000-4000-8000-0000000000a1'::uuid $$;
insert into auth.users (id, email) select pg_temp.u(n), 'opening-' || n || '@example.test' from generate_series(1, 6) n;
update public.profiles set gender = 'sister', first_name = 'Member', time_zone = case id when pg_temp.u(6) then 'Pacific/Auckland' else 'Africa/Lagos' end where id::text like 'f3400000-%';
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'goal-opening', 'Goal opening');
insert into public.space_settings (space_id) values (pg_temp.s());
insert into public.memberships (space_id, user_id, created_at, role)
select pg_temp.s(), pg_temp.u(n), '2027-02-01', (case n when 1 then 'owner' when 2 then 'admin' else 'member' end)::public.space_role from generate_series(1, 6) n;

create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.act_as(n integer) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.fails(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'done';
exception when others then return sqlstate || ' ' || sqlerrm;
end $$;
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;
create function pg_temp.id(p text) returns uuid language sql as $$ select v from ids where k = p $$;
create function pg_temp.shape(p_goal uuid) returns text language sql security definer as $$
  select string_agg(t.title || ' ' || to_char(t.effective_from, 'DD') || '-' || coalesce(to_char(t.effective_to, 'DD'), 'end') || coalesce(' x' || t.for_days, ''),
                    ', ' order by min_step, t.effective_from)
    from (select t.*, min(t.step) over (partition by t.series_id) as min_step from public.tasks t where t.goal_id = p_goal) t $$;
create function pg_temp.act(p_goal uuid, p_title text, p_more jsonb default '{}') returns jsonb language sql security definer as $$
  select jsonb_build_object('id', t.id, 'title', t.title, 'schedule', t.schedule, 'days', t.days, 'anchor', t.anchor, 'at_time', '', 'must', t.must, 'amount', t.amount) || p_more
    from public.tasks t where t.goal_id = p_goal and t.title = p_title order by t.effective_from desc limit 1 $$;
create function pg_temp.save(p_goal uuid, p_actions jsonb, p_more jsonb default '{}') returns uuid language sql as $$
  select public.save_goal(jsonb_build_object('id', coalesce(p_goal::text, ''), 'space_id', pg_temp.s(), 'month', '2027-03-01', 'pillar', 'work', 'title', 'Goal', 'why', '',
    'steps', true, 'target_auto', true, 'actions', p_actions) || p_more) $$;
-- Everything a closed day is, and today's list, for one member.
create function pg_temp.days(n integer, p_to date) returns jsonb language sql security definer as $$
  select jsonb_build_object(
    'results', (select jsonb_agg(to_jsonb(r) order by r.day) from public.day_results r where r.user_id = pg_temp.u(n)),
    'ticks', (select jsonb_agg(to_jsonb(d) order by d.day, d.task_id) from public.task_days d where d.owner_id = pg_temp.u(n)),
    'stats', (select to_jsonb(m) from public.member_stats m where m.user_id = pg_temp.u(n)),
    'coins', (select jsonb_agg(to_jsonb(c) order by c.id) from public.coin_ledger c where c.user_id = pg_temp.u(n)),
    'xp', (select jsonb_agg(to_jsonb(c) order by c.id) from public.xp_ledger c where c.user_id = pg_temp.u(n)),
    'owed', (select jsonb_agg(to_jsonb(i) order by i.id) from public.miss_items i where i.owner_id = pg_temp.u(n)),
    'lists', (select jsonb_agg(jsonb_build_object('day', x::date, 'id', t.id, 'title', t.title, 'must', t.must, 'amount', t.amount, 'anchor', t.anchor) order by x, t.id)
                from generate_series('2027-03-01'::timestamp, p_to::timestamp, interval '1 day') x cross join lateral private.tasks_on(pg_temp.s(), pg_temp.u(n), x::date) t)) $$;
create temp table kept (k text primary key, v jsonb);

-- March's goals, saved on 28 February: 3 and 4 have a plan and an ordinary action; 5 and 6 an ordinary one.
select pg_temp.at('2027-02-28 09:00+00');
select pg_temp.act_as(3);
insert into ids select 'g3', pg_temp.save(null, '[{"title":"Talk","ref":"a","for_days":2},{"title":"Draw","ref":"b","for_days":12,"after":"a"},{"title":"Build","ref":"c","for_days":4,"after":"b"},{"title":"Walk","must":true,"excused":false}]');
select pg_temp.act_as(4);
insert into ids select 'g4', pg_temp.save(null, '[{"title":"Talk","ref":"a","for_days":20},{"title":"Walk"}]');
select pg_temp.act_as(5);
insert into ids select 'g5', pg_temp.save(null, '[{"title":"Walk"}]');
insert into ids select 'n5', pg_temp.save(null, '[{"title":"Walk"}]', '{"month":"2027-04-01"}');
select pg_temp.act_as(6);
insert into ids select 'g6', pg_temp.save(null, '[{"title":"Walk"}]');
reset role;
select is(pg_temp.shape(pg_temp.id('g3')), 'Talk 01-02 x2, Draw 03-14 x12, Build 15-18 x4, Walk 01-end', 'the plan of 3');

-- Nine days closed for 3 and 4: some met, some missed.
create function pg_temp.close(n integer, p_day date, p_left text[]) returns text language plpgsql as $$
begin
  perform pg_temp.at((p_day + time '12:00')::text || '+00');
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select t.space_id, t.id, t.owner_id, p_day, true, (p_day || ' 12:00+00')::timestamptz, gen_random_uuid()
    from private.tasks_on(pg_temp.s(), pg_temp.u(n), p_day) t where not (t.title = any (p_left));
  perform pg_temp.at((p_day + 1 + time '12:00')::text || '+00');
  return private.close_member_day(pg_temp.s(), pg_temp.u(n), p_day)::text;
end $$;
select is((select count(x)::integer || ' ' || count(distinct x) from (
    select pg_temp.close(n, d::date, case when extract(day from d) in (4, 7) then array['Walk', 'Draw'] else '{}' end) as x
      from generate_series(3, 4) n cross join generate_series('2027-03-01'::timestamp, '2027-03-09'::timestamp, interval '1 day') d order by n, d) y), '18 2', 'nine days closed for each, perfect and missed ones');

-- Wednesday 10 March, 10 in the morning in Lagos. 3 has ticked Walk.
select pg_temp.at('2027-03-10 09:00+00');
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select t.space_id, t.id, t.owner_id, '2027-03-10', true, '2027-03-10 08:00+00', gen_random_uuid() from private.tasks_on(pg_temp.s(), pg_temp.u(3), '2027-03-10') t where t.title = 'Walk';
insert into kept select 'd' || n, pg_temp.days(n, '2027-03-10') from generate_series(3, 4) n;
select ok((select v -> 'results' <> 'null' and v -> 'coins' <> 'null' and v -> 'xp' <> 'null' and v -> 'stats' <> 'null' and v -> 'owed' <> 'null' from kept where k = 'd3'), 'there is something to compare');

-- Closed: as today.
select pg_temp.act_as(3);
select is(public.my_goal_opening(pg_temp.s()), null, 'not open');
select is(pg_temp.fails($$ select pg_temp.save(pg_temp.id('g3'), '[{"title":"New"}]') $$), 'P0001 edit_window_closed', 'a change is refused');
select is(pg_temp.fails($$ select public.drop_goal(pg_temp.id('g3')) $$), 'P0001 edit_window_closed', 'so is dropping it');
insert into ids select 'r1', public.request_action_change((pg_temp.act(pg_temp.id('g3'), 'Walk') ->> 'id')::uuid, 'edit', '{"title":"Walk slowly"}', 'My knee hurts on long walks.');
insert into ids select 'r2', public.request_action_change((pg_temp.act(pg_temp.id('g3'), 'Draw') ->> 'id')::uuid, 'delete', null, 'The drawings are already done.');

-- Only the owner.
select is(array[pg_temp.fails($$ select public.open_goal_setting(pg_temp.s(), '2027-03-12 20:00+00') $$), pg_temp.fails($$ select public.close_goal_setting(pg_temp.s()) $$),
                pg_temp.fails($$ select public.goal_setting_openings(pg_temp.s()) $$)], array_fill('42501 not_allowed'::text, array[3]), 'a member can''t open, close or see it');
select pg_temp.act_as(2);
select is(array[pg_temp.fails($$ select public.open_goal_setting(pg_temp.s(), '2027-03-12 20:00+00') $$), pg_temp.fails($$ select public.close_goal_setting(pg_temp.s()) $$),
                pg_temp.fails($$ select public.goal_setting_openings(pg_temp.s()) $$)], array_fill('42501 not_allowed'::text, array[3]), 'nor an admin: the same refusal');
select pg_temp.act_as(1);
select is(pg_temp.fails($$ select public.open_goal_setting(pg_temp.s(), '2027-03-10 09:00+00') $$), '22023 bad_until', 'not until a time that has passed');
select is(pg_temp.fails($$ select public.open_goal_setting(pg_temp.s(), '2027-03-17 09:01+00') $$), '22023 bad_until', 'nor more than 7 days ahead');
select is(pg_temp.fails($$ select public.open_goal_setting(pg_temp.s(), null) $$), '22023 bad_until', 'nor for ever');
select is(pg_temp.fails($$ select public.open_goal_setting(pg_temp.s(), '2027-03-12 20:00+00', gen_random_uuid()) $$), 'P0001 not_a_member', 'nor for someone who isn''t in the group');
select is(pg_temp.fails($$ select public.open_goal_setting(pg_temp.s(), '2027-03-11 20:00+00', pg_temp.u(3)) $$), 'done', 'opened for one member');
select is(pg_temp.fails($$ select public.open_goal_setting(pg_temp.s(), '2027-03-12 20:00+00', pg_temp.u(3)) $$), 'done', 'and again, for longer');
select is((select jsonb_agg(x - 'id') from jsonb_array_elements(public.goal_setting_openings(pg_temp.s())) x),
  jsonb_build_array(jsonb_build_object('user_id', pg_temp.u(3), 'first_name', 'Member', 'opened_at', '2027-03-10T09:00:00+00:00'::timestamptz, 'until', '2027-03-12T20:00:00+00:00'::timestamptz)), 'the owner sees the one that stands');
select is((select array_agg(action || ' ' || coalesce(details ->> 'member', '-') order by created_at, details ->> 'until') from public.audit_log where space_id = pg_temp.s() and action like 'goal_setting%'),
  array['goal_setting.opened ' || pg_temp.u(3), 'goal_setting.opened ' || pg_temp.u(3)], 'each is in the audit log');
select pg_temp.act_as(2);
select is((select count(*)::integer from public.audit_log where space_id = pg_temp.s()), 0, 'read by the owner only');
select is(public.my_goal_opening(pg_temp.s()), null, 'not open for 2');
select pg_temp.act_as(5);
select is(public.my_goal_opening(pg_temp.s()), null, 'nor for 5');
select is(pg_temp.fails($$ select public.drop_goal(pg_temp.id('g5')) $$), 'P0001 edit_window_closed', 'whose goals stay shut');

-- 3 changes the plan: Talk (done) as it is, Draw 12 days to 10 and a MUST, Walk excused and only on weekdays, Build left out, Ask added.
select pg_temp.act_as(3);
select is(public.my_goal_opening(pg_temp.s()), jsonb_build_object('until', '2027-03-12 20:00+00'::timestamptz, 'month', '2027-03-01', 'starts', '2027-03-11'), 'open for 3, until when, and from which day');
select is(pg_temp.fails($$ select public.request_action_change((pg_temp.act(pg_temp.id('g3'), 'Build') ->> 'id')::uuid, 'delete', null, 'No need to build it any more.') $$), 'P0001 edit_directly', 'no request needed now');
select is(pg_temp.save(pg_temp.id('g3'), jsonb_build_array(pg_temp.act(pg_temp.id('g3'), 'Talk', '{"for_days":2,"title":"Talk more"}'),
  pg_temp.act(pg_temp.id('g3'), 'Draw', '{"for_days":10,"must":true,"ref":"b"}'), pg_temp.act(pg_temp.id('g3'), 'Walk', '{"excused":true}'), '{"title":"Ask","for_days":3,"after":"b"}'::jsonb)), pg_temp.id('g3'), 'saved');
reset role;
select is(pg_temp.shape(pg_temp.id('g3')), 'Talk 01-02 x2, Draw 03-10, Draw 11-12 x10, Walk 01-10, Walk 11-end, Ask 13-15 x3',
  'from tomorrow: what was done stays, 8 days of the 10 are gone, the excused mark is a new version, and what follows moves');
select is((select target_value from public.goals where id = pg_temp.id('g3')), 2 + 10 + 31 + 3, 'the target: every day of the plan, those gone included');
select is(pg_temp.days(3, '2027-03-10'), (select v from kept where k = 'd3'), 'results, ticks, streak, XP, coins, what''s owed and every list up to today: exactly as they were');
select is((select string_agg(title || case when must then '!' else '' end, ',' order by title) from private.tasks_on(pg_temp.s(), pg_temp.u(3), '2027-03-11')), 'Draw!,Walk!', 'tomorrow''s list is the new one');

-- The two requests from before: neither undoes what 3 has set.
select is(pg_temp.fails(format('select private.apply_action_change(%L, ''2027-03-11'')', pg_temp.id('r2'))), 'P0001 action_changed', 'the removal of an action changed since isn''t approved');
select is(pg_temp.fails(format('select private.apply_action_change(%L, ''2027-03-11'')', pg_temp.id('r1'))), 'done', 'one that still describes the action is');
select is(pg_temp.shape(pg_temp.id('g3')), 'Talk 01-02 x2, Draw 03-10, Draw 11-12 x10, Walk 01-10, Walk slowly 11-end, Ask 13-15 x3', 'and nothing else moves');
select ok((select excused from public.tasks where goal_id = pg_temp.id('g3') and title = 'Walk slowly'), 'with the mark 3 has set');

-- Fewer days than it has had; then the last of it removed.
select pg_temp.act_as(3);
select pg_temp.save(pg_temp.id('g3'), jsonb_build_array(pg_temp.act(pg_temp.id('g3'), 'Talk'), pg_temp.act(pg_temp.id('g3'), 'Draw', '{"for_days":5,"ref":"b"}'),
  pg_temp.act(pg_temp.id('g3'), 'Walk slowly'), pg_temp.act(pg_temp.id('g3'), 'Ask', '{"after":"b"}')));
select is(pg_temp.shape(pg_temp.id('g3')), 'Talk 01-02 x2, Draw 03-10 x8, Walk 01-10, Walk slowly 11-end, Ask 11-13 x3', 'five days, when it has had eight: it''s done today, and what follows starts tomorrow');
select is(pg_temp.fails($$ select pg_temp.save(pg_temp.id('g3'), jsonb_build_array(pg_temp.act(pg_temp.id('g3'), 'Walk slowly'))) $$), 'done', 'only the walk is left');
select is((select string_agg(x, ', ' order by x) from regexp_split_to_table(pg_temp.shape(pg_temp.id('g3')), ', ') x), 'Draw 03-10 x8, Talk 01-02 x2, Walk 01-10, Walk slowly 11-end', 'what hasn''t started goes; what was done can''t be removed');
reset role;
select is(pg_temp.days(3, '2027-03-10'), (select v from kept where k = 'd3'), 'and every day up to today is still exactly as it was');

-- Opened for everyone: 4 drops the goal.
select pg_temp.act_as(1);
select is(pg_temp.fails($$ select public.open_goal_setting(pg_temp.s(), '2027-03-12 20:00+00') $$), 'done', 'opened for everyone');
select is((select jsonb_agg(x -> 'user_id') from jsonb_array_elements(public.goal_setting_openings(pg_temp.s())) x), jsonb_build_array(null, pg_temp.u(3)), 'beside the one for 3');
select pg_temp.act_as(4);
select is(pg_temp.fails($$ select public.drop_goal(pg_temp.id('g4')) $$), 'done', '4 drops the only goal');
select is(jsonb_build_array(public.my_day(pg_temp.s()) -> 'has_goals', jsonb_array_length(public.my_day(pg_temp.s()) -> 'tasks')), '[true, 2]'::jsonb, 'today still has its two actions, and a goal');
reset role;
select is((select dropped_from from public.goals where id = pg_temp.id('g4')), '2027-03-11'::date, 'dropped from tomorrow');
select is(pg_temp.days(4, '2027-03-10'), (select v from kept where k = 'd4'), 'and every day up to today is exactly as it was');
select is((select count(*)::integer from private.tasks_on(pg_temp.s(), pg_temp.u(4), '2027-03-11') where builtin is null), 0, 'tomorrow has nothing of it');

-- Nothing but this month's goals, and no planning of the month.
select pg_temp.act_as(5);
select is(pg_temp.fails($$ select pg_temp.save(pg_temp.id('n5'), '[{"title":"Run"}]', '{"month":"2027-04-01"}') $$), 'P0001 edit_window_closed', 'a goal for April waits for its own window');
select is(array[pg_temp.fails($$ select public.confirm_month_plan(pg_temp.s(), '2027-03-01', '[]') $$), pg_temp.fails($$ select public.confirm_month_plan(pg_temp.s(), '2027-04-01', '[]') $$)],
  array['P0001 edit_window_closed', 'P0001 edit_window_closed'], 'planning a month, this one or the next, stays shut');
select is(public.my_day(pg_temp.s()) -> 'plan_month', 'null'::jsonb, 'and Today doesn''t ask for it');

-- Their own day: in Auckland it's already the 11th.
select pg_temp.at('2027-03-10 12:00+00');
select pg_temp.act_as(6);
select is(public.my_goal_opening(pg_temp.s()) ->> 'starts', '2027-03-12', 'a member in Auckland: from the 12th');
select pg_temp.save(pg_temp.id('g6'), jsonb_build_array(pg_temp.act(pg_temp.id('g6'), 'Walk', '{"title":"Run"}')));
select is(pg_temp.shape(pg_temp.id('g6')), 'Walk 01-11, Run 12-end', 'whose own today isn''t touched');

-- Closed early; and over by itself.
select pg_temp.act_as(1);
select is(pg_temp.fails($$ select public.close_goal_setting(pg_temp.s()) $$), 'done', 'closed early for everyone');
select pg_temp.act_as(5);
select is(public.my_goal_opening(pg_temp.s()), null, 'shut for 5');
select pg_temp.act_as(3);
select ok(public.my_goal_opening(pg_temp.s()) is not null, 'still open for 3');
select pg_temp.at('2027-03-12 20:00+00');
select is(jsonb_build_array(public.my_goal_opening(pg_temp.s()), pg_temp.fails($$ select public.drop_goal(pg_temp.id('g3')) $$)), '[null, "P0001 edit_window_closed"]'::jsonb, 'until its time comes');

-- The month's last day, and its own window.
reset role;
insert into private.goal_openings (space_id, user_id, opened_at, until) values (pg_temp.s(), null, '2027-03-28 09:00+00', '2027-04-03 09:00+00');
select pg_temp.at('2027-03-31 08:00+00');
select pg_temp.act_as(5);
select is(jsonb_build_array(public.my_goal_opening(pg_temp.s()), pg_temp.fails($$ select public.drop_goal(pg_temp.id('g5')) $$)), '[null, "P0001 edit_window_closed"]'::jsonb, 'the last day, before noon: March has no tomorrow');
select pg_temp.at('2027-04-01 09:00+00');
select pg_temp.save(pg_temp.id('n5'), jsonb_build_array(pg_temp.act(pg_temp.id('n5'), 'Walk', '{"title":"Run"}')), '{"month":"2027-04-01"}');
select is(pg_temp.shape(pg_temp.id('n5')), 'Run 01-end', 'on the 1st before noon, the month''s own window: from the 1st, as today');
select pg_temp.at('2027-04-01 12:00+00');
select pg_temp.save(pg_temp.id('n5'), jsonb_build_array(pg_temp.act(pg_temp.id('n5'), 'Run', '{"title":"Swim"}')), '{"month":"2027-04-01"}');
select is(pg_temp.shape(pg_temp.id('n5')), 'Run 01-01, Swim 02-end', 'after noon, the owner''s opening: from tomorrow');

-- Who can call what.
reset role;
select is((select count(*)::integer from pg_proc p where p.proname in ('open_goal_setting', 'close_goal_setting', 'goal_setting_openings', 'my_goal_opening', 'goal_open_now', 'goal_opened_until')
             and (has_function_privilege('anon', p.oid, 'execute') or not 'search_path=""' = any (p.proconfig)
                  or (p.pronamespace = 'private'::regnamespace) = has_function_privilege('authenticated', p.oid, 'execute'))), 0, 'nobody signed out; the helpers, nobody');
select ok(not has_table_privilege('authenticated', 'private.goal_openings', 'select'), 'nor read the list of openings');
select pg_temp.act_as(3);
select is(jsonb_array_length(public.export_my_data() -> 'goal_openings'), 2, 'Download my data: when it was open for them');
reset role;
select * from finish();
rollback;
