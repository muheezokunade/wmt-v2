-- MY-PROGRESS (20270223006000): the monthly report's numbers, for the signed-in member only. Made-up people; rolls back.
--   a and b are sisters who ticked exactly the same in February 2027: the five prayers every day, "Read 2 pages" and
--   "Gym" (an action they marked to be set aside on excused days). a was on excused days from the 5th to the 9th, so her
--   Gym was set aside then and she didn't tick it. c is an admin with no days of her own. d belongs to another group.
-- Both: no day on the 1st (before their first day), missed on the 3rd, pardoned on the 10th, leave on the 14th. Both carry
-- "Read 2 pages" into March; a drops hers on 15 March.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(42);
select set_config('wmt.test_now', '2027-04-02 10:00+00', true);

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

-- Their actions. The five prayers come with joining a group with built-in salah; from 1 January here.
update public.tasks set effective_from = '2027-01-01'
 where space_id = '97600000-0000-4000-8000-0000000000f1' and owner_id in (pg_temp.u('0a'), pg_temp.u('0b')) and builtin is not null;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, dropped_from)
select ('97600000-0000-4000-8000-0000000001' || right(x, 1) || m)::uuid, '97600000-0000-4000-8000-0000000000f1', pg_temp.u(x),
       ('2027-0' || m || '-01')::date, 'faith', 'Read', 28, 'pages', case when x = '0a' and m = '3' then '2027-03-15'::date end
  from unnest(array['0a','0b']) x, unnest(array['2','3']) m;
-- "Read 2 pages", one series carried into March: the February action keeps no end date, as the carry-over leaves it.
create temp table series as select x, gen_random_uuid() as s from unnest(array['0a','0b']) x;
insert into public.tasks (space_id, owner_id, goal_id, series_id, title, schedule, anchor, effective_from, amount)
select '97600000-0000-4000-8000-0000000000f1', pg_temp.u(series.x), ('97600000-0000-4000-8000-0000000001' || right(series.x, 1) || m)::uuid, series.s,
       'Read 2 pages', 'daily', 'morning', ('2027-0' || m || '-01')::date, 2
  from series, unnest(array['2','3']) m;
insert into public.tasks (space_id, owner_id, goal_id, title, schedule, anchor, effective_from, excused)
select '97600000-0000-4000-8000-0000000000f1', pg_temp.u(x), ('97600000-0000-4000-8000-0000000001' || right(x, 1) || '2')::uuid,
       'Gym', 'daily', 'evening', '2027-02-01', true
  from unnest(array['0a','0b']) x;
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u('0a'), '2027-02-05', '2027-02-10');

-- Their ticks, as they were saved on the day. On the 20th, Isha was ticked at 00:30 the next morning, before the lock.
set local session_replication_role = replica;
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select t.space_id, t.id, t.owner_id, d::date, true,
       case when t.builtin = 'isha' and d::date = '2027-02-20' then (d::date + 1 + time '00:30') at time zone 'Africa/Lagos'
            else (d::date + coalesce((array['05:30','13:15','16:30','18:45','20:15'])[array_position(array['fajr','dhuhr','asr','maghrib','isha'], t.builtin)],
                                     case t.title when 'Gym' then '19:00' else '07:00' end)::time) at time zone 'Africa/Lagos' end,
       gen_random_uuid()
  from public.tasks t, generate_series('2027-02-02'::date, '2027-03-31'::date, interval '1 day') d
 where t.owner_id in (pg_temp.u('0a'), pg_temp.u('0b')) and d::date >= t.effective_from
   and (t.builtin is not null or t.title = 'Gym' or date_trunc('month', d)::date = (select g.month from public.goals g where g.id = t.goal_id))
   and not (t.title = 'Gym' and d::date >= '2027-03-01')
   and not (extract(month from d) = 2 and extract(day from d)::int in (3, 10, 14))
   and not (t.owner_id = pg_temp.u('0a') and t.title = 'Gym' and d::date between '2027-02-05' and '2027-02-09')
   and not (t.owner_id = pg_temp.u('0a') and t.title = 'Read 2 pages' and d::date >= '2027-03-15');
set local session_replication_role = origin;
-- Their days, closed as the close would have: the actions on that day (private.tasks_on), so the one set aside is left out.
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
select '97600000-0000-4000-8000-0000000000f1', pg_temp.u(x), d,
       (case when extract(month from d) = 2 and extract(day from d)::int = 3 then 'missed'
             when extract(month from d) = 2 and extract(day from d)::int = 10 then 'pardoned'
             when extract(month from d) = 2 and extract(day from d)::int = 14 then 'leave' else 'met' end)::public.day_status,
       n.total, n.done, round(100.0 * n.done / greatest(n.total, 1))::int
  from unnest(array['0a','0b']) x, generate_series('2027-02-02'::date, '2027-03-31'::date, interval '1 day') d
 cross join lateral (select count(*)::int as total,
                            count(*) filter (where exists (select 1 from public.task_days td where td.task_id = t.id and td.day = d::date and td.done))::int as done
                       from private.tasks_on('97600000-0000-4000-8000-0000000000f1', pg_temp.u(x), d::date) t) n;
insert into public.member_stats (space_id, user_id, best_streak, streak) values ('97600000-0000-4000-8000-0000000000f1', pg_temp.u('0a'), 21, 14);
insert into public.member_belts (space_id, user_id, belt, rank, xp_at, reached_at)
values ('97600000-0000-4000-8000-0000000000f1', pg_temp.u('0a'), 'yellow', 2, 500, '2027-02-14 12:00+00');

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
select is(public.my_progress('97600000-0000-4000-8000-0000000000f1', '2027-04-01'), null, 'a month with no closed day yet: null');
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
select is((select e ->> 'at' from ra, jsonb_array_elements(r #> '{days,19,acts}') e where e ->> 'k' = 'Isha'), '24.50',
  '00:30 the next morning, before the lock: 24.5, counted from the start of that day');

-- Rule 2: excused days leave no trace, and the report never disagrees with itself -----------------------------------------
create function pg_temp.no_at(p jsonb) returns jsonb language sql as $$
  -- Each member's own goals have their own ids; the prayers are named the same for everyone.
  select jsonb_agg(d - 'acts' || jsonb_build_object('acts', (select coalesce(jsonb_agg(a - 'at' - 'k' || jsonb_build_object('k', case when (a ->> 'prayer')::boolean then a ->> 'k' else 'goal' end)
                                                                                     order by (a ->> 'prayer')::boolean desc, a ->> 'k', a ->> 'done'), '[]'::jsonb)
                                                              from jsonb_array_elements(d -> 'acts') a)))
    from jsonb_array_elements(p) d $$;
select is((select pg_temp.no_at(r -> 'days') from ra), (select pg_temp.no_at(r -> 'days') from rb),
  'rule 2: the same days, actions and ticks as a sister who ticked her Gym on those days, apart from the times');
select is((select count(*)::int from ra, jsonb_array_elements(r -> 'days') d, jsonb_array_elements(d -> 'acts') a where (a ->> 'prayer')::boolean and (a ->> 'done')::boolean),
          (select count(*)::int from rb, jsonb_array_elements(r -> 'days') d, jsonb_array_elements(d -> 'acts') a where (a ->> 'prayer')::boolean and (a ->> 'done')::boolean),
  'the five prayers: the same count and "out of" for both');
select is((select count(*)::int from ra, jsonb_array_elements(r -> 'days') d, jsonb_array_elements(d -> 'acts') a
            where (a ->> 'done')::boolean and a -> 'at' = 'null'::jsonb), 5, 'the action set aside: done, with no time, on her five excused days (never a made-up one)');
select is((select count(*)::int from ra, jsonb_array_elements(r -> 'days') d, jsonb_array_elements(d -> 'acts') a
            where (a ->> 'prayer')::boolean and (a ->> 'done')::boolean and a -> 'at' = 'null'::jsonb), 0, 'every prayer done has its real time: prayers come from the ticks');
select ok((select r::text from ra) !~* 'excus', 'nothing in it names excused days');
select is((select string_agg(k, ',' order by k) from ra, jsonb_object_keys(r) k), (select string_agg(k, ',' order by k) from rb, jsonb_object_keys(r) k), 'the same shape for both');
-- The actions against the day's own numbers. b's always match. a's match too, except that on her excused days the action set
-- aside is one more, and done: the close leaves it out, and the report shows it as done so nothing hints at those days.
create function pg_temp.drift(p_r jsonb, p_user uuid) returns table (d int, acts int, done int, total int, tdone int) language sql as $$
  select (x ->> 'd')::int, jsonb_array_length(x -> 'acts'), (select count(*)::int from jsonb_array_elements(x -> 'acts') a where (a ->> 'done')::boolean),
         r.tasks_total, r.tasks_done
    from jsonb_array_elements(p_r -> 'days') x
    join public.day_results r on r.user_id = p_user and r.day = ('2027-02-' || lpad(x ->> 'd', 2, '0'))::date
   where x ->> 'status' in ('perfect', 'met', 'missed') $$;
select is((select count(*)::int from rb, pg_temp.drift(r, pg_temp.u('0b')) x where x.acts <> x.total or x.done <> x.tdone), 0,
  'b: every counted day''s actions match its own total and its done count');
select is((select count(*)::int from ra, pg_temp.drift(r, pg_temp.u('0a')) x
            where (x.d between 5 and 9 and (x.acts <> x.total + 1 or x.done <> x.tdone + 1)) or (x.d not between 5 and 9 and (x.acts <> x.total or x.done <> x.tdone))), 0,
  'a: the same, with the one action set aside on her excused days (and only then)');

-- An action carried into the next month, and one dropped mid-month (Reviewer, 13:36) -------------------------------------
select is(private.my_series_month('97600000-0000-4000-8000-0000000000f1', pg_temp.u('0b'), (select s from series where x = '0b'), '2027-02-01'), 96, 'February: 24 of the 25 counted days (not the missed 3rd)');
select is(private.my_series_month('97600000-0000-4000-8000-0000000000f1', pg_temp.u('0b'), (select s from series where x = '0b'), '2027-03-01'), 100,
  'March, carried on in the same series: still 100 (February''s action, with no end date, isn''t counted again)');
select is(private.my_series_month('97600000-0000-4000-8000-0000000000f1', pg_temp.u('0a'), (select s from series where x = '0a'), '2027-03-01'), 100,
  'dropped on 15 March: only the days before it count');

-- The rest ----------------------------------------------------------------------------------------------------------------
select is((select (r #>> '{since,best}')::int from ra), 21, 'since.best is the app''s own longest streak (member_stats.best_streak)');
select is((select r -> 'belts' from ra), '[["Yellow", "2027-02-01"]]'::jsonb, 'belts carry the month as a date, not a word');
select is((select r -> 'prayers' from ra), '["Fajr", "Dhuhr", "Asr", "Maghrib", "Isha"]'::jsonb, 'the five prayers, in order');
select is((select g - 'id' from ra, jsonb_array_elements(r -> 'goals') g where g ->> 'title' = 'Read 2 pages'),
          '{"on": [0, 1, 2, 3, 4, 5, 6], "per": 2, "area": "faith", "unit": "pages", "title": "Read 2 pages", "before": [null, null]}'::jsonb,
  'a goal action: every day, 2 pages, nothing before February');
select is((select (r ->> 'first_month')::boolean from ra), true, 'February is her first month: no comparisons');

-- PRAYERS-APART (Reviewer, #830 28 Dec 00:59): never compared across the start date ----------------------------------------
create function pg_temp.march_b() returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.as_user(pg_temp.u('0b'));
  v := public.my_progress('97600000-0000-4000-8000-0000000000f1', '2027-03-01');
  reset role;
  return v;
end $$;
create function pg_temp.march() returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.as_user(pg_temp.u('0a'));
  v := public.my_progress('97600000-0000-4000-8000-0000000000f1', '2027-03-01');
  reset role;
  return v;
end $$;
select is(pg_temp.march() -> 'apart_from', 'null'::jsonb, 'no start date set: no apart_from');
select ok((pg_temp.march() ->> 'prev_counted') is not null, 'and March is compared with February, as now');
-- Reviewer, 02:18: one action against itself is the same across the start date, so goals.before stays filled.
create temp table march_before as select jsonb_agg(g -> 'before' order by g ->> 'title') as b from jsonb_array_elements(pg_temp.march() -> 'goals') g;
select ok((select exists (select 1 from jsonb_array_elements((select b from march_before)) x, jsonb_array_elements(x) y where y <> 'null'::jsonb)),
  'March''s goals carry their earlier months (so the next check means something)');
-- Reviewer, 28 Dec 09:57: a is on excused days from 2 to 6 March, with Dhuhr and Asr not ticked on the 3rd and the 4th.
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u('0a'), '2027-03-02', '2027-03-07');   -- back on the 7th: the 2nd to the 6th
set local session_replication_role = replica;
delete from public.task_days d using public.tasks t
 where d.task_id = t.id and t.owner_id = pg_temp.u('0a') and t.builtin in ('dhuhr', 'asr') and d.day in ('2027-03-03', '2027-03-04');
set local session_replication_role = origin;
create function pg_temp.prayers_on(p_r jsonb, p_day int) returns text language sql as $$
  select string_agg(a ->> 'k' || '=' || (a ->> 'done') || '@' || coalesce(a ->> 'at', '-'), ' ' order by a ->> 'k')
    from jsonb_array_elements(p_r #> array['days', (p_day - 1)::text, 'acts']) a where (a ->> 'prayer')::boolean $$;
select is(pg_temp.prayers_on(pg_temp.march(), 4),
  'Asr=false@- Dhuhr=false@- Fajr=true@5.50 Isha=true@20.25 Maghrib=true@18.75',
  'no start date: her excused days'' prayers come from the real ticks, as before');
create function pg_temp.apart_checks() returns setof text language plpgsql as $$
begin
  if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'space_settings'
                    and column_name = 'prayers_apart_from') then
    return next skip('PRAYERS-APART (997500) is not in this database yet', 6);
    return;
  end if;
  -- 997500 refuses a start date once a day on or after it has closed, as here; the test lifts triggers for this one change.
  set local session_replication_role = replica;
  execute $q$ update public.space_settings set prayers_apart_from = '2027-03-01' where space_id = '97600000-0000-4000-8000-0000000000f1' $q$;
  set local session_replication_role = origin;
  return next is(pg_temp.march() ->> 'apart_from', '2027-03-01', 'the start date comes with the report');
  return next is(pg_temp.march() -> 'prev_counted', 'null'::jsonb,
    'with the start date on 1 March, March isn''t compared with February: nothing can say "up from February"');
  return next is((select jsonb_agg(g -> 'before' order by g ->> 'title') from jsonb_array_elements(pg_temp.march() -> 'goals') g),
    (select b from march_before), 'but each goal is still compared with itself: goals.before is the same with the start date set');
  -- Reviewer, 28 Dec 09:57: the start date on 4 March, inside her excused days.
  set local session_replication_role = replica;
  execute $q$ update public.space_settings set prayers_apart_from = '2027-03-04' where space_id = '97600000-0000-4000-8000-0000000000f1' $q$;
  set local session_replication_role = origin;
  return next is(pg_temp.prayers_on(pg_temp.march(), 3),
    'Asr=false@- Dhuhr=false@- Fajr=true@5.50 Isha=true@20.25 Maghrib=true@18.75',
    'before the start date, an excused day''s prayers are as ticked, as before');
  return next is((select string_agg(pg_temp.prayers_on(pg_temp.march(), d), ' | ' order by d) from generate_series(4, 6) d),
    'Asr=true@- Dhuhr=true@- Fajr=true@- Isha=true@- Maghrib=true@- | Asr=true@- Dhuhr=true@- Fajr=true@- Isha=true@- Maghrib=true@- | Asr=true@- Dhuhr=true@- Fajr=true@- Isha=true@- Maghrib=true@-',
    'from the start date, every prayer on her excused days is done with no time, ticked or not');
  return next is((select string_agg(regexp_replace(pg_temp.prayers_on(pg_temp.march(), d), '@[^ ]*', '', 'g'), ' | ' order by d) from generate_series(4, 6) d),
    (select string_agg(regexp_replace(pg_temp.prayers_on(pg_temp.march_b(), d), '@[^ ]*', '', 'g'), ' | ' order by d) from generate_series(4, 6) d),
    'and leaves no trace: without the times, the same as b, who wasn''t excused');
  -- Both months after it: 1 February.
  set local session_replication_role = replica;
  execute $q$ update public.space_settings set prayers_apart_from = '2027-02-01' where space_id = '97600000-0000-4000-8000-0000000000f1' $q$;
  set local session_replication_role = origin;
end $$;
select * from pg_temp.apart_checks();
select ok(not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'space_settings'
                         and column_name = 'prayers_apart_from') or (pg_temp.march() ->> 'prev_counted') is not null,
  'with both months after the start date, they''re compared again');

select * from finish();
rollback;
