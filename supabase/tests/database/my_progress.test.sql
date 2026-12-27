-- MY-PROGRESS (20270223006000): the monthly report's numbers, for the signed-in member only. Made-up people; rolls back.
--   a and b are sisters who ticked exactly the same in February 2027, except that a was on excused days from the 5th to the
--   9th and so ticked no prayer then. c is an admin with no days of her own. d belongs to another group.
-- Both a and b: no day on the 1st (before their first day), missed on the 3rd, pardoned on the 10th, leave on the 14th.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(23);
select set_config('wmt.test_now', '2027-03-02 10:00+00', true);

create function pg_temp.u(p text) returns uuid language sql as $$ select ('97600000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

insert into auth.users (id, email) select pg_temp.u(x), 'mp-' || x || '@example.test' from unnest(array['0a','0b','0c','0d']) x;
update public.profiles set first_name = 'Made-up ' || right(id::text, 1), gender = 'sister', time_zone = 'Africa/Lagos'
 where id in (select pg_temp.u(x) from unnest(array['0a','0b','0c','0d']) x);
insert into public.spaces (id, slug, name) values ('97600000-0000-4000-8000-0000000000f1', 'mp-space', 'Made-up group'),
                                                  ('97600000-0000-4000-8000-0000000000f2', 'mp-other', 'Another made-up group');
insert into public.space_settings (space_id, salah_built_in) values ('97600000-0000-4000-8000-0000000000f1', true), ('97600000-0000-4000-8000-0000000000f2', true);
insert into public.memberships (space_id, user_id, role, created_at)
select '97600000-0000-4000-8000-0000000000f1', pg_temp.u(x), (case x when '0c' then 'admin' else 'member' end)::public.space_role, '2027-01-20'
  from unnest(array['0a','0b','0c']) x;
insert into public.memberships (space_id, user_id, role) values ('97600000-0000-4000-8000-0000000000f2', pg_temp.u('0d'), 'member');

-- Their actions: the five prayers (which don't count on excused days) and one daily goal action.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('97600000-0000-4000-8000-0000000001' || right(x, 1) || '0')::uuid, '97600000-0000-4000-8000-0000000000f1', pg_temp.u(x), '2027-02-01', 'faith', 'Read', 28, 'pages'
  from unnest(array['0a','0b']) x;
insert into public.tasks (space_id, owner_id, goal_id, title, schedule, anchor, effective_from, amount)
select '97600000-0000-4000-8000-0000000000f1', pg_temp.u(x), ('97600000-0000-4000-8000-0000000001' || right(x, 1) || '0')::uuid,
       'Read 2 pages', 'daily', 'morning', '2027-02-01', 2
  from unnest(array['0a','0b']) x;
-- The five prayers come with joining a group with built-in salah; from 1 January here.
update public.tasks set effective_from = '2027-01-01'
 where space_id = '97600000-0000-4000-8000-0000000000f1' and owner_id in (pg_temp.u('0a'), pg_temp.u('0b')) and builtin is not null;

-- Their days and ticks, written in as the day close would have left them.
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
select '97600000-0000-4000-8000-0000000000f1', pg_temp.u(x), d,
       (case extract(day from d)::int when 3 then 'missed' when 10 then 'pardoned' when 14 then 'leave' else 'met' end)::public.day_status,
       6, 5, case extract(day from d)::int when 3 then 50 else 83 end
  from unnest(array['0a','0b']) x, generate_series('2027-02-02'::date, '2027-02-28'::date, interval '1 day') d;
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u('0a'), '2027-02-05', '2027-02-10');
set local session_replication_role = replica;   -- the ticks as they were saved on the day, past the lock
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select t.space_id, t.id, t.owner_id, d::date, true,
       (d::date + coalesce((array['05:30','13:15','16:30','18:45','20:15'])[array_position(array['fajr','dhuhr','asr','maghrib','isha'], t.builtin)], '07:00')::time) at time zone 'Africa/Lagos',
       gen_random_uuid()
  from public.tasks t, generate_series('2027-02-02'::date, '2027-02-28'::date, interval '1 day') d
 where t.owner_id in (pg_temp.u('0a'), pg_temp.u('0b')) and extract(day from d)::int not in (3, 10, 14)
   and not (t.owner_id = pg_temp.u('0a') and t.builtin is not null and d::date between '2027-02-05' and '2027-02-09');
set local session_replication_role = origin;
insert into public.member_stats (space_id, user_id, best_streak, streak) values ('97600000-0000-4000-8000-0000000000f1', pg_temp.u('0a'), 21, 14);

-- Who can read it -------------------------------------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.my_progress('97600000-0000-4000-8000-0000000000f1', '2027-02-01') $$, '42501', null, 'signed out: nothing');
reset role;
select pg_temp.as_user(pg_temp.u('0d'));
select throws_ok($$ select public.my_progress('97600000-0000-4000-8000-0000000000f1', '2027-02-01') $$, '42501', null, 'someone from another group: nothing');
reset role;
select pg_temp.as_user(pg_temp.u('0c'));
select is(public.my_progress('97600000-0000-4000-8000-0000000000f1', '2027-02-01'), null, 'an admin gets only her own report (no days: none), never a member''s');
reset role;
select ok(not exists (select 1 from pg_proc p where p.proname = 'my_progress' and pg_get_function_arguments(p.oid) ~ 'p_user'), 'there is no member argument to pass');
select is(has_function_privilege('anon', 'public.my_progress(uuid, date)', 'execute'), false, 'the signed-out role can''t call it');

select pg_temp.as_user(pg_temp.u('0a'));
create temp table ra as select public.my_progress('97600000-0000-4000-8000-0000000000f1', '2027-02-01') as r;
select is(public.my_progress('97600000-0000-4000-8000-0000000000f1', '2027-03-01'), null, 'a month with no closed day yet: null');
reset role;
select pg_temp.as_user(pg_temp.u('0b'));
create temp table rb as select public.my_progress('97600000-0000-4000-8000-0000000000f1', '2027-02-01') as r;
reset role;

-- The days ----------------------------------------------------------------------------------------------------------------
select is(jsonb_array_length((select r -> 'days' from ra)), 28, 'every day of February, closed');
select is((select r #>> '{days,0,status}' from ra), 'before', 'the 1st: before her first day');
select is((select r #>> '{days,2,status}' from ra), 'missed', 'the 3rd: missed');
select is((select r #>> '{days,9,status}' from ra), 'out', 'the 10th: pardoned, left out as History does (Reviewer, 13:03)');
select is((select r #>> '{days,13,status}' from ra), 'out', 'the 14th: leave, left out');
select is((select r #> '{days,13,acts}' from ra), '[]'::jsonb, 'a day left out has no actions');
select is((select (r #>> '{days,1,wd}')::int from ra), 1, 'Tuesday 2 February: 0 is Monday');
select is((select e ->> 'at' from ra, jsonb_array_elements(r #> '{days,1,acts}') e where e ->> 'k' = 'Fajr'), '5.50', 'a tick''s time, in her own hours');

-- Rule 2: excused days leave no trace -------------------------------------------------------------------------------------
create function pg_temp.no_at(p jsonb) returns jsonb language sql as $$
  -- Each member's own goal has its own id; the prayers are named the same for everyone.
  select jsonb_agg(d - 'acts' || jsonb_build_object('acts', (select coalesce(jsonb_agg(a - 'at' - 'k' || jsonb_build_object('k', case when (a ->> 'prayer')::boolean then a ->> 'k' else 'goal' end)), '[]'::jsonb)
                                                              from jsonb_array_elements(d -> 'acts') a)))
    from jsonb_array_elements(p) d $$;
select is((select pg_temp.no_at(r -> 'days') from ra), (select pg_temp.no_at(r -> 'days') from rb),
  'rule 2: the same days, the same actions and the same ticks as a sister who ticked on those days, apart from the times');
select is((select count(*)::int from ra, jsonb_array_elements(r -> 'days') d, jsonb_array_elements(d -> 'acts') a where (a ->> 'prayer')::boolean and (a ->> 'done')::boolean),
          (select count(*)::int from rb, jsonb_array_elements(r -> 'days') d, jsonb_array_elements(d -> 'acts') a where (a ->> 'prayer')::boolean and (a ->> 'done')::boolean),
  'rule 2: all five prayers have the same "out of" and the same count');
select is((select count(*)::int from ra, jsonb_array_elements(r -> 'days') d, jsonb_array_elements(d -> 'acts') a
            where (a ->> 'prayer')::boolean and (a ->> 'done')::boolean and a -> 'at' = 'null'::jsonb), 25,
  'on those days a prayer counts as done with no time: never a made-up one (5 days x 5)');
select ok((select r::text from ra) !~* 'excus', 'nothing in it names excused days');
select is((select jsonb_object_keys_agg from (select string_agg(k, ',' order by k) as jsonb_object_keys_agg from ra, jsonb_object_keys(r) k) x),
          (select string_agg(k, ',' order by k) from rb, jsonb_object_keys(r) k), 'the same shape for both');

-- The rest ----------------------------------------------------------------------------------------------------------------
select is((select (r #>> '{since,best}')::int from ra), 21, 'since.best is the app''s own longest streak (member_stats.best_streak)');
select is((select r -> 'prayers' from ra), '["Fajr", "Dhuhr", "Asr", "Maghrib", "Isha"]'::jsonb, 'the five prayers, in order');
select is((select (r #> '{goals,0}') - 'id' from ra),
          '{"on": [0, 1, 2, 3, 4, 5, 6], "per": 2, "area": "faith", "unit": "pages", "title": "Read 2 pages", "before": [null, null]}'::jsonb,
  'a goal action: every day, 2 pages, nothing before February');
select is((select (r ->> 'first_month')::boolean from ra), true, 'February is her first month: no comparisons');

select * from finish();
rollback;
