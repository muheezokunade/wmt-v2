-- GOAL-STEPS (20270223033000, Muheez 2 January; docs/design/goal-steps): an action for a number of days, one that follows another,
-- and a target worked out from the actions. Made-up members; the group's people are in Lagos.
--   1 saves plans.   2 a newcomer whose first counted day is later.   3 the month's end.   4 change requests.   5 an admin.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(80);

create function pg_temp.u(n integer) returns uuid language sql immutable as $$ select ('f3300000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.s() returns uuid language sql immutable as $$ select 'f3300000-0000-4000-8000-0000000000a1'::uuid $$;
insert into auth.users (id, email) select pg_temp.u(n), 'steps-' || n || '@example.test' from generate_series(1, 5) n;
update public.profiles set gender = 'sister', first_name = 'Member', time_zone = 'Africa/Lagos' where id::text like 'f3300000-%';
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'goal-steps', 'Goal steps');
insert into public.space_settings (space_id) values (pg_temp.s());
insert into public.memberships (space_id, user_id, created_at, role)
select pg_temp.s(), pg_temp.u(n), '2026-12-01', (case n when 5 then 'admin' else 'member' end)::public.space_role from generate_series(1, 5) n;

create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.act_as(n integer) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

-- 1. The dates, by the table the app's own rules are tested with (src/lib/goalSteps.cases.json; a unit test checks these lines are its).
create temp table cases as select row_number() over () as n, c from jsonb_array_elements($cases$
[
["daily, 3 days","01-03",[["A","0123456",3,null]],[["A","01-03","01-05",3]],3],
["weekdays, 5 days from a Monday: ends on the Friday","01-04",[["A","12345",5,null]],[["A","01-04","01-08",5]],5],
["weekdays, 5 days, could start on a Saturday","01-09",[["A","12345",5,null]],[["A","01-11","01-15",5]],5],
["chosen days Mon Wed Fri, 4 days","01-03",[["A","135",4,null]],[["A","01-04","01-11",4]],4],
["chosen day Sunday, 2 days","01-04",[["A","0",2,null]],[["A","01-10","01-17",2]],2],
["all month","01-03",[["A","0123456",null,null]],[["A","01-03","01-31",29]],29],
["all month on weekdays, after one that ends on a Friday","01-04",[["A","12345",5,null],["B","12345",null,"A"]],[["A","01-04","01-08",5],["B","01-11","01-29",15]],20],
["a chain of three","01-03",[["A","0123456",3,null],["B","12345",5,"A"],["C","26",null,"B"]],[["A","01-03","01-05",3],["B","01-06","01-12",5],["C","01-16","01-30",5]],13],
["a chain of three, sent in the other order","01-03",[["C","26",null,"B"],["B","12345",5,"A"],["A","0123456",3,null]],[["A","01-03","01-05",3],["B","01-06","01-12",5],["C","01-16","01-30",5]],13],
["two follow the same one","01-03",[["A","0123456",2,null],["B","0123456",2,"A"],["C","12345",1,"A"]],[["A","01-03","01-04",2],["B","01-05","01-06",2],["C","01-05","01-05",1]],5],
["the month ends first: 5 asked, 3 fit","01-29",[["A","0123456",5,null]],[["A","01-29","01-31",3]],3],
["ends exactly on the last day","01-27",[["A","0123456",5,null]],[["A","01-27","01-31",5]],5],
["follows one that ends on the last day: no days","01-27",[["A","0123456",5,null],["B","0123456",1,"A"]],[["A","01-27","01-31",5],["B",null,null,0]],5],
["no Monday left: no days","01-25",[["A","0123456",2,null],["B","1",1,"A"]],[["A","01-25","01-26",2],["B",null,null,0]],2],
["cut short on Fri 29 (5 of 10 weekdays): what follows can't start","01-25",[["A","12345",10,null],["B","0123456",null,"A"]],[["A","01-25","01-29",5],["B",null,null,0]],5],
["next month, all 28 days","02-01",[["A","0123456",28,null]],[["A","02-01","02-28",28]],28],
["next month, weekdays then daily","02-01",[["A","12345",20,null],["B","0123456",null,"A"]],[["A","02-01","02-26",20],["B","02-27","02-28",2]],22],
["started: changed from daily to weekdays after 3 of its 5 days; what follows moves","01-07",[["A","12345",5,null,"01-04",3],["B","0123456",2,"A"]],[["A","01-04","01-08",5],["B","01-09","01-10",2]],7],
["what follows has started: it stays","01-08",[["A","12345",5,null,"01-04",3],["B","0123456",4,"A","01-07",1]],[["A","01-04","01-11",5],["B","01-07","01-10",4]],9],
["removed the one before, which followed nothing: starts on the first free day","01-06",[["B","0123456",2,null]],[["B","01-06","01-07",2]],2],
["the middle one removed: follows the one before it","01-05",[["A","0123456",3,null,"01-04",1],["C","12345",2,"A"]],[["A","01-04","01-06",3],["C","01-07","01-08",2]],5],
["added after one that has already ended: no day that has passed","01-13",[["A","0123456",3,null,"01-04",3],["B","0123456",2,"A"]],[["A","01-04","01-06",3],["B","01-13","01-14",2]],5],
["goal setting opened by the owner on 12 Jan: 5 days become 7, what follows moves, the days gone stay","01-13",[["A","0123456",7,null,"01-11",2],["B","12345",3,"A"]],[["A","01-11","01-17",7],["B","01-18","01-20",3]],10]
]
$cases$::jsonb) c;
create function pg_temp.solve(p jsonb) returns jsonb language plpgsql as $$
declare
  v_goal uuid;
  v_can date := ('2027-' || (p ->> 1))::date;
  a jsonb;
  v_ref uuid;
  v_week smallint[];
  v_all smallint[] := '{0,1,2,3,4,5,6}';
  v_days smallint;
  v_out jsonb;
begin
  insert into public.goals (space_id, owner_id, month, pillar, title, target_value, target_unit, target_auto)
  values (pg_temp.s(), pg_temp.u(1), date_trunc('month', v_can), 'work', 'Case', 1, 'actions', true) returning id into v_goal;
  for a in select * from jsonb_array_elements(p -> 2) loop
    v_ref := md5(v_goal || (a ->> 0))::uuid;
    v_week := string_to_array(regexp_replace(a ->> 1, '(.)(?=.)', '\1,', 'g'), ',')::smallint[];
    v_days := (a ->> 2)::smallint;
    if jsonb_array_length(a) > 4 then   -- begun: the days gone were daily
      insert into public.tasks (space_id, owner_id, goal_id, series_id, title, effective_from, effective_to, for_days, after_series)
      values (pg_temp.s(), pg_temp.u(1), v_goal, v_ref, 'Act ' || (a ->> 0), ('2027-' || (a ->> 4))::date,
              ('2027-' || (a ->> 4))::date + (a ->> 5)::integer - 1, case when (a ->> 5)::integer = v_days then v_days end, md5(v_goal || (a ->> 3))::uuid);
      continue when (a ->> 5)::integer = v_days;
    end if;
    insert into public.tasks (space_id, owner_id, goal_id, series_id, title, schedule, days, effective_from, for_days, after_series)
    values (pg_temp.s(), pg_temp.u(1), v_goal, v_ref, 'Act ' || (a ->> 0),
            (case when v_week = v_all then 'daily' when v_week = '{1,2,3,4,5}' then 'weekdays' else 'days' end)::public.task_schedule,
            case when v_week not in (v_all, '{1,2,3,4,5}') then v_week end, v_can, v_days, md5(v_goal || (a ->> 3))::uuid);
  end loop;
  perform private.plan_dates(v_goal, v_can);
  select jsonb_build_array(jsonb_agg(case when x.first > x.month_end then jsonb_build_array(x.title, null, null, 0)
                                          else jsonb_build_array(x.title, to_char(x.first, 'MM-DD'), to_char(x.last, 'MM-DD'), x.n) end order by x.title),
                           (select target_value from public.goals where id = v_goal)) into v_out
    from jsonb_array_elements(p -> 2) with ordinality o (a, i)
    join lateral (
      select right(t.title, 1) as title, min(t.effective_from) as first, max(d.day) as last, count(d.day) as n, (date_trunc('month', v_can) + interval '1 month')::date - 1 as month_end
        from public.tasks t
        left join lateral (select d::date as day from generate_series(t.effective_from::timestamp,
                             least(t.effective_to, (date_trunc('month', v_can) + interval '1 month')::date - 1)::timestamp, interval '1 day') d
                            where private.falls_on(t.schedule, t.days, d::date)) d on true
       where t.goal_id = v_goal and t.title = 'Act ' || (o.a ->> 0) group by t.title) x on true;
  delete from public.goals where id = v_goal;
  return v_out;
end $$;
select is(pg_temp.solve(c), jsonb_build_array(c -> 3, c -> 4), 'the table: ' || (c ->> 0)) from cases order by n;

-- 2. Saving. Monday 15 March 2027, 10 in the morning in Lagos: what's new starts on Tuesday 16.
create function pg_temp.goal(p_title text, p_actions jsonb, p_more jsonb default '{}') returns uuid language sql as $$
  select public.save_goal(jsonb_build_object('id', '', 'space_id', pg_temp.s(), 'month', '2027-03-01', 'pillar', 'work', 'title', p_title, 'why', '',
    'steps', true, 'target_auto', true, 'actions', p_actions) || p_more) $$;
create function pg_temp.shape(p_goal uuid) returns text language sql security definer as $$
  select string_agg(t.title || ' ' || to_char(t.effective_from, 'DD') || '-' || coalesce(to_char(t.effective_to, 'DD'), 'end')
                    || coalesce(' x' || t.for_days, '') || coalesce(' after ' || (select min(x.title) from public.tasks x where x.goal_id = p_goal and x.series_id = t.after_series), ''),
                    ', ' order by t.step nulls last, t.title, t.effective_from) from public.tasks t where t.goal_id = p_goal $$;
create function pg_temp.target(p_goal uuid) returns text language sql security definer as $$
  select target_value || ' ' || target_unit || case when target_auto then ' auto' else '' end from public.goals where id = p_goal $$;
create function pg_temp.act(p_goal uuid, p_title text) returns jsonb language sql security definer as $$
  select to_jsonb(t) from public.tasks t where t.goal_id = p_goal and t.title = p_title order by t.effective_from desc limit 1 $$;
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated;
create function pg_temp.id(p text) returns uuid language sql as $$ select v from ids where k = p $$;
create function pg_temp.fails(p_sql text) returns text language plpgsql as $$
declare
  v_detail text;
  v_hint text;
begin
  execute p_sql;
  return 'saved';
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail, v_hint = pg_exception_hint;
  return sqlstate || ' ' || sqlerrm || ' ' || v_detail || coalesce(' because of ' || nullif(v_hint, ''), '');
end $$;
create function pg_temp.fails_goal(p_actions text, p_more text default '{}') returns text language sql as $$
  select pg_temp.fails(format('select pg_temp.goal(''Refused'', %L::jsonb, %L::jsonb)', p_actions, p_more)) $$;
create function pg_temp.today(p_user integer, p_day date) returns text language sql security definer as $$
  select string_agg(title, ',' order by title) from private.tasks_on(pg_temp.s(), pg_temp.u(p_user), p_day) where builtin is null $$;

select pg_temp.at('2027-03-15 09:00+00');
select pg_temp.act_as(1);
insert into ids select 'chain', pg_temp.goal('Chain', '[{"title":"Talk","ref":"a","for_days":3,"after":null},
  {"title":"Draw","ref":"b","for_days":"2","schedule":"weekdays","after":"a"},{"title":"Build","ref":"c","after":"b","amount":2}]');
select is(pg_temp.shape(pg_temp.id('chain')), 'Talk 16-18 x3, Draw 19-22 x2 after Talk, Build 23-end after Draw', 'saved in one go: each from the day after the last one ends');
select is(pg_temp.target(pg_temp.id('chain')), '23 actions auto', 'the target: 3 + 2, and 9 days that count as 2');
select is((select array_agg(step::integer order by step) from public.tasks where goal_id = pg_temp.id('chain')), '{1,2,3}', 'their places in the list, which the member can read');
select is(array[pg_temp.today(1, '2027-03-15'), pg_temp.today(1, '2027-03-16'), pg_temp.today(1, '2027-03-19'), pg_temp.today(1, '2027-03-20'), pg_temp.today(1, '2027-03-31')],
  array[null, 'Talk', 'Draw', null, 'Build'], 'the day''s actions: each only between its first and last day');
select is(public.my_day(pg_temp.s()) -> 'up_next', jsonb_build_object('id', pg_temp.act(pg_temp.id('chain'), 'Draw') -> 'id', 'title', 'Draw', 'day', '2027-03-19'), 'up next: the first that follows another');

select is(pg_temp.fails_goal('[{"title":"Talk","for_days":0}]'), '22023 plan_bad_days 1', 'no days');
select is(pg_temp.fails_goal('[{"title":"Talk"},{"title":"Draw","for_days":32}]'), '22023 plan_bad_days 2', 'too many days, with its place');
select is(pg_temp.fails_goal('[{"title":"Talk","for_days":2.5}]'), '22023 plan_bad_days 1', 'half a day');
select is(pg_temp.fails_goal('[{"title":"Talk","for_days":2,"ref":"a"},{"title":"Draw","after":"z"}]'), '22023 plan_bad_after 2', 'follows nothing in the list');
select is(pg_temp.fails_goal('[{"title":"Talk","for_days":2,"ref":"a"},{"title":"Draw","ref":"a"}]'), '22023 plan_bad_after 2', 'the same ref twice');
select is(pg_temp.fails_goal(format('[{"title":"Talk","after":"%s"}]', pg_temp.act(pg_temp.id('chain'), 'Talk') ->> 'series_id')), '22023 plan_bad_after 1', 'an action of another goal');
select is(pg_temp.fails_goal('[{"title":"Talk","ref":"a"},{"title":"Draw","after":"a"}]'), '22023 plan_endless 2', 'follows one that runs all month');
select is(pg_temp.fails_goal('[{"title":"Talk","ref":"a","for_days":1,"after":"a"}]'), '22023 plan_loop 1', 'follows itself');
select is(pg_temp.fails_goal('[{"title":"Plain"},{"title":"Talk","ref":"a","for_days":1,"after":"b"},{"title":"Draw","ref":"b","for_days":1,"after":"a"}]'), '22023 plan_loop 2', 'two that follow each other');
select is(pg_temp.fails_goal('[{"title":"Talk","ref":"a","for_days":16},{"title":"Draw","for_days":1,"after":"a"}]'), '22023 plan_no_days 2', 'no day left for what follows');
select is(pg_temp.fails_goal('[{"title":"First","for_days":1},{"title":"Talk","ref":"a","schedule":"weekdays","for_days":13},{"title":"Draw","for_days":1,"after":"a"}]'), '22023 plan_no_days 3 because of 2', 'the month cuts one short: nothing can follow it, and it says which');
select is((select count(*)::integer from public.goals where title = 'Refused'), 0, 'and nothing of a refused goal is saved');

-- The same new goal sent again (a lost answer): one goal, one of each action.
select is(pg_temp.goal('Twice', '[{"title":"One","ref":"a","for_days":2},{"title":"Two","for_days":1,"after":"a"}]', '{"new_id":"f3300000-0000-4000-8000-0000000000b1"}'),
          pg_temp.goal('Twice', '[{"title":"One","ref":"a","for_days":2},{"title":"Two","for_days":1,"after":"a"}]', '{"new_id":"f3300000-0000-4000-8000-0000000000b1"}'), 'the same new goal sent twice');
select is(pg_temp.shape('f3300000-0000-4000-8000-0000000000b1'), 'One 16-17 x2, Two 18-18 x1 after One', 'has each action once');

-- Adding to it, a day later, after one that's there.
select pg_temp.at('2027-03-16 09:00+00');
select is(cardinality(public.add_goal_actions(pg_temp.id('chain'), format('[{"title":"Show","for_days":1,"after":"%s","ref":"s"},{"title":"Ask","for_days":1,"after":"s"}]',
  pg_temp.act(pg_temp.id('chain'), 'Draw') ->> 'series_id')::jsonb)), 2, 'two added, one after a saved action and one after the other');
select is(pg_temp.shape(pg_temp.id('chain')), 'Talk 16-18 x3, Draw 19-22 x2 after Talk, Build 23-end after Draw, Show 23-23 x1 after Draw, Ask 24-24 x1 after Show',
  'they come last in the list, and nothing that was there moves');
select is(pg_temp.target(pg_temp.id('chain')), '25 actions auto', 'the target grows by 2');
select is(pg_temp.fails(format('select public.add_goal_actions(%L, ''[{"title":"Late","for_days":1,"after":"%s"}]'')', pg_temp.id('chain'), pg_temp.act(pg_temp.id('chain'), 'Build') ->> 'series_id')),
  '22023 plan_endless 1', 'nothing can follow the one that runs all month');

-- 3. Without the new fields, as today.
insert into ids select 'plain', pg_temp.goal('Plain', '[{"title":"Walk"},{"title":"Read","schedule":"weekdays"}]', '{"steps":null,"target_auto":null,"target_value":30,"target_unit":"walks"}');
select is(pg_temp.shape(pg_temp.id('plain')) || ' | ' || pg_temp.target(pg_temp.id('plain')), 'Read 17-end, Walk 17-end | 30 walks', 'an ordinary goal: from tomorrow, all month, its own target');
select is((select count(*)::integer from public.tasks where goal_id = pg_temp.id('plain') and (for_days is not null or after_series is not null or step is not null)), 0, 'with every new field empty');

-- 4. Editing in the window: noon on 31 March, for April.
reset role;
select pg_temp.at('2027-03-20 09:00+00');
select pg_temp.act_as(1);
insert into ids select 'april', pg_temp.goal('April', '[{"title":"Talk","ref":"a","for_days":3},{"title":"Draw","ref":"b","for_days":2,"after":"a"},{"title":"Build","ref":"c","for_days":4,"after":"b"},{"title":"Share","after":"c"}]', '{"month":"2027-04-01"}');
select is(pg_temp.shape(pg_temp.id('april')) || ' | ' || pg_temp.target(pg_temp.id('april')),
  'Talk 01-03 x3, Draw 04-05 x2 after Talk, Build 06-09 x4 after Draw, Share 10-end after Build | 30 actions auto', 'a goal for next month starts on the 1st');
create function pg_temp.edit(p_goal uuid, p_actions jsonb, p_more jsonb default '{}') returns uuid language sql as $$
  select pg_temp.goal((select title from public.goals where id = p_goal), p_actions, jsonb_build_object('id', p_goal, 'month', (select month from public.goals where id = p_goal)) || p_more) $$;
-- As the app before this sends a saved action: its id and the old fields.
create function pg_temp.old(p_goal uuid, p_title text, p_more jsonb default '{}') returns jsonb language sql as $$
  select jsonb_build_object('id', x ->> 'id', 'title', x ->> 'title', 'schedule', x ->> 'schedule', 'days', x -> 'days', 'anchor', x ->> 'anchor', 'at_time', '',
                            'must', x -> 'must', 'amount', x -> 'amount') || p_more from pg_temp.act(p_goal, p_title) x $$;
select is(pg_temp.fails(format('select pg_temp.edit(%L, ''[{"title":"New"}]'')', pg_temp.id('april'))), 'P0001 edit_window_closed ', 'outside the window: as today');
select pg_temp.at('2027-03-31 12:00+00');
select pg_temp.edit(pg_temp.id('april'), jsonb_build_array(pg_temp.old(pg_temp.id('april'), 'Talk', '{"for_days":5,"ref":"a"}'), pg_temp.old(pg_temp.id('april'), 'Draw'),
  pg_temp.old(pg_temp.id('april'), 'Build'), pg_temp.old(pg_temp.id('april'), 'Share')));
select is(pg_temp.shape(pg_temp.id('april')) || ' | ' || pg_temp.target(pg_temp.id('april')),
  'Talk 01-05 x5, Draw 06-07 x2 after Talk, Build 08-11 x4 after Draw, Share 12-end after Build | 30 actions auto', 'more days for the first: all that follows moves');
-- The app before this: it shows only "Share" (the others end early), and sends it alone, renamed.
select pg_temp.edit(pg_temp.id('april'), jsonb_build_array(pg_temp.old(pg_temp.id('april'), 'Share', '{"title":"Share it"}')),
  '{"steps":null,"target_value":30,"target_unit":"actions"}'::jsonb - 'target_auto');
select is(pg_temp.shape(pg_temp.id('april')), 'Talk 01-05 x5, Draw 06-07 x2 after Talk, Build 08-11 x4 after Draw, Share it 12-end after Build', 'an app that doesn''t know plans keeps this one');
select pg_temp.edit(pg_temp.id('april'), jsonb_build_array(pg_temp.old(pg_temp.id('april'), 'Talk'), pg_temp.old(pg_temp.id('april'), 'Build'), pg_temp.old(pg_temp.id('april'), 'Share it')));
select is(pg_temp.shape(pg_temp.id('april')) || ' | ' || pg_temp.target(pg_temp.id('april')), 'Talk 01-05 x5, Build 06-09 x4 after Talk, Share it 10-end after Build | 30 actions auto', 'the middle one removed: what followed it follows the first');
select pg_temp.edit(pg_temp.id('april'), jsonb_build_array(pg_temp.old(pg_temp.id('april'), 'Talk', '{"for_days":null}'), pg_temp.old(pg_temp.id('april'), 'Build', '{"after":null}'), pg_temp.old(pg_temp.id('april'), 'Share it', '{"after":""}')));
select is(pg_temp.shape(pg_temp.id('april')) || ' | ' || pg_temp.target(pg_temp.id('april')), 'Talk 01-end, Build 01-04 x4, Share it 01-end | 64 actions auto', 'all month and following nothing: each from the 1st');
select pg_temp.edit(pg_temp.id('april'), jsonb_build_array(pg_temp.old(pg_temp.id('april'), 'Talk'), pg_temp.old(pg_temp.id('april'), 'Share it')));
select is(pg_temp.shape(pg_temp.id('april')), 'Talk 01-end, Share it 01-end', 'one that ends early, left out by the new screens, is removed');
select pg_temp.edit(pg_temp.id('april'), jsonb_build_array(pg_temp.old(pg_temp.id('april'), 'Talk'), pg_temp.old(pg_temp.id('april'), 'Share it')), '{"steps":null,"target_auto":false,"target_value":12,"target_unit":"talks"}');
select is(pg_temp.target(pg_temp.id('april')), '12 talks', 'a target of their own');

-- An old app and the worked-out target.
insert into ids select 'auto', pg_temp.goal('Auto', '[{"title":"Walk"}]', '{"month":"2027-04-01"}');
create function pg_temp.old_save(p_value integer, p_title text) returns text language sql as $$
  select pg_temp.target(public.save_goal(jsonb_build_object('id', pg_temp.id('auto'), 'space_id', pg_temp.s(), 'month', '2027-04-01', 'pillar', 'work', 'title', 'Auto', 'why', '',
    'target_value', p_value, 'target_unit', 'actions', 'actions', jsonb_build_array(pg_temp.old(pg_temp.id('auto'), p_title, '{"title":"Walk far","schedule":"weekdays"}'))))) $$;
select is(pg_temp.old_save(30, 'Walk'), '22 actions auto', 'the same number sent back: still worked out');
select is(pg_temp.old_save(50, 'Walk far'), '50 actions', 'another number: theirs now');

-- 5. A newcomer: their first counted day is Monday 22 March.
reset role;
select pg_temp.at('2027-03-16 09:00+00');
insert into private.rules_first (space_id, user_id, since, first_day, counts_from) values (pg_temp.s(), pg_temp.u(2), '2027-03-15', null, '2027-03-22');
select pg_temp.act_as(2);
insert into ids select 'new', pg_temp.goal('New', '[{"title":"Talk","ref":"a","for_days":3},{"title":"Draw","for_days":1,"after":"a"},{"title":"Pray early"}]');
select is(pg_temp.shape(pg_temp.id('new')) || ' | ' || pg_temp.target(pg_temp.id('new')), 'Talk 22-24 x3, Draw 25-25 x1 after Talk, Pray early 17-end | 14 actions auto',
  'a newcomer''s plan starts on their first counted day, and so does the target');
reset role;
update private.rules_first set counts_from = null where user_id = pg_temp.u(2);
do $$ begin perform private.plan_first_day(pg_temp.s(), pg_temp.u(2), '2027-03-17'); end $$;
select is(pg_temp.shape(pg_temp.id('new')), 'Talk 17-19 x3, Draw 20-20 x1 after Talk, Pray early 17-end', 'not accepted yet: from tomorrow');
select pg_temp.at('2027-03-19 09:00+00');
insert into public.covenant_acceptances (space_id, user_id, version) select pg_temp.s(), pg_temp.u(2), 1;
select is(pg_temp.shape(pg_temp.id('new')) || ' | ' || pg_temp.target(pg_temp.id('new')), 'Talk 20-22 x3, Draw 23-23 x1 after Talk, Pray early 17-end | 16 actions auto',
  'the rules accepted three days later: the plan starts the day after that, with all its days');

-- 6. Change requests. Member 4's goal from 16 March: five days of Talk, then Draw, then Build.
select pg_temp.at('2027-03-15 09:00+00');
select pg_temp.act_as(4);
insert into ids select 'ask', pg_temp.goal('Ask', '[{"title":"Talk","ref":"a","for_days":5},{"title":"Draw","ref":"b","for_days":2,"after":"a"},{"title":"Build","after":"b"}]');
select is(pg_temp.shape(pg_temp.id('ask')), 'Talk 16-20 x5, Draw 21-22 x2 after Talk, Build 23-end after Draw', 'before the request');
select pg_temp.at('2027-03-18 09:00+00');   -- Thursday: three days gone once today is over
insert into ids select 'r1', public.request_action_change((pg_temp.act(pg_temp.id('ask'), 'Talk') ->> 'id')::uuid, 'edit', '{"schedule":"weekdays"}', 'Weekends are for my family now.');
reset role;
do $$ begin perform private.apply_action_change(pg_temp.id('r1'), '2027-03-19'); end $$;
select is(pg_temp.shape(pg_temp.id('ask')) || ' | ' || pg_temp.target(pg_temp.id('ask')),
  'Talk 16-18, Talk 19-22 x5, Draw 23-24 x2 after Talk, Build 25-end after Draw | 14 actions auto', 'weekdays from Friday: its 5 days end on Monday, and the rest moves');
select pg_temp.at('2027-03-23 09:00+00');
select pg_temp.act_as(4);
insert into ids select 'r2', public.request_action_change((pg_temp.act(pg_temp.id('ask'), 'Draw') ->> 'id')::uuid, 'delete', null, 'I already have the drawings.');
reset role;
do $$ begin perform private.apply_action_change(pg_temp.id('r2'), '2027-03-24'); end $$;
select is((select string_agg(title || ' ' || effective_from || ' ' || coalesce(effective_to::text, 'end') || ' ' || coalesce(for_days::text, '-'), ', ' order by effective_from)
             from public.tasks where goal_id = pg_temp.id('ask') and title <> 'Talk'), 'Draw 2027-03-23 2027-03-23 -, Build 2027-03-24 end -', 'removed after one of its days: what followed starts the day it goes');
select is(pg_temp.target(pg_temp.id('ask')), '14 actions auto', 'its day gone still counts: 5 + 1 + 8');

-- Approved late in the month: what follows has no day left. It's kept, and nothing reads it.
select pg_temp.act_as(4);
insert into ids select 'late', pg_temp.goal('Late', '[{"title":"Sort","ref":"a","for_days":5,"excused":true},{"title":"Pack","for_days":2,"after":"a"}]');
select is(pg_temp.shape(pg_temp.id('late')), 'Sort 24-28 x5, Pack 29-30 x2 after Sort', 'from the 24th');
select ok((pg_temp.act(pg_temp.id('late'), 'Sort') ->> 'id')::uuid in (select public.my_excused_actions()), 'her own mark is read on an action that ends early');
select pg_temp.at('2027-03-25 09:00+00');
insert into ids select 'r3', public.request_action_change((pg_temp.act(pg_temp.id('late'), 'Sort') ->> 'id')::uuid, 'edit', '{"schedule":"days","days":[1,3]}', 'Only two days a week are free.');
reset role;
do $$ begin perform private.apply_action_change(pg_temp.id('r3'), '2027-03-26'); end $$;
select is((select string_agg(title || ' ' || effective_from || ' ' || effective_to, ', ' order by effective_from) from public.tasks where goal_id = pg_temp.id('late')),
  'Sort 2027-03-24 2027-03-25, Sort 2027-03-26 2027-03-31, Pack 2027-04-01 2027-04-01', 'the change is made, and "Pack" has no day left this month');
select is(array[pg_temp.target(pg_temp.id('late')), pg_temp.today(4, '2027-04-01')], array['4 actions auto', null], 'the target is the 4 that can be ticked, and April has nothing of it');
select is(private.plan_is_over(pg_temp.id('late')), true, 'nor is it carried');
select is(private.nothing_to_tick(pg_temp.s(), pg_temp.u(4), '2027-03-31') -> 'on', null, 'no screen says that it starts on 1 April');

-- 7. The month's end. Member 3, 1 to 31 March.
select pg_temp.at('2027-02-28 09:00+00');
select pg_temp.act_as(3);
insert into ids select 'over', pg_temp.goal('Over', '[{"title":"Talk","ref":"a","for_days":3},{"title":"Draw","for_days":28,"after":"a"}]');
insert into ids select 'part', pg_temp.goal('Part', '[{"title":"Plan","ref":"a","for_days":3},{"title":"Walk","after":"a"},{"title":"To the end","for_days":31}]');
select is(pg_temp.shape(pg_temp.id('over')), 'Talk 01-03 x3, Draw 04-31 x28 after Talk', 'a plan that ends on the last day');
reset role;
select pg_temp.at('2027-03-31 12:00+00');
select is(private.carry_goals(pg_temp.s(), pg_temp.u(3), '2027-03-01', '2027-04-01', '2027-04-01'), 1, 'the month''s end carries one goal of the two');
select is((select g.title || ': ' || pg_temp.shape(g.id) || ' | ' || pg_temp.target(g.id) from public.goals g where g.owner_id = pg_temp.u(3) and g.month = '2027-04-01'),
  'Part: Walk 01-end | 30 actions auto', 'with the action that runs all month, as an ordinary one, and the target for the new month');
select is(pg_temp.today(3, '2027-04-01'), 'Walk', 'nothing that had done its days comes back');
delete from public.goals where owner_id = pg_temp.u(3) and month = '2027-04-01';
delete from private.month_plans where user_id = pg_temp.u(3);
select pg_temp.act_as(3);
select is((select count(*)::integer from jsonb_object_keys(public.confirm_month_plan(pg_temp.s(), '2027-04-01',
  jsonb_build_array(jsonb_build_object('goal_id', pg_temp.id('over'), 'decision', 'keep'), jsonb_build_object('goal_id', pg_temp.id('part'), 'decision', 'change'))))), 1, 'Plan the month: the same');
select is((select string_agg(g.title || ': ' || pg_temp.shape(g.id), ', ') from public.goals g where g.owner_id = pg_temp.u(3) and g.month = '2027-04-01'), 'Part: Walk 01-end', 'kept: only what runs all month');

-- 8. What the member has, and who can't.
select ok((select bool_and(x ? 'for_days' and x ? 'after_series' and x ? 'step') from jsonb_array_elements(public.export_my_data() -> 'tasks') x), 'Download my data has the new fields');
reset role;
select is((select count(*)::integer from pg_proc p where p.pronamespace = 'private'::regnamespace and p.proname in ('falls_on', 'plan_days', 'plan_links', 'plan_dates', 'plan_mend', 'plan_save', 'plan_first_day', 'plan_is_over')
             and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute') or not 'search_path=""' = any (p.proconfig))), 0, 'nobody can call the helpers');
select ok(not has_column_privilege('authenticated', 'public.tasks', 'for_days', 'update') and not has_column_privilege('anon', 'public.tasks', 'for_days', 'select'), 'nor write the new fields');

select * from finish();
rollback;
