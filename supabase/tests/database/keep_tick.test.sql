-- KEEP-TICK: changing an action on the morning of the 1st keeps the tick already on it. Made-up members, all planning
-- February, which their December and January goals carry into:
--   m1 Lagos, one goal with six actions.  m2 London.  m3 Toronto.  m4 Lagos, moved from the old app.  m5 Lagos, dropped actions.
--   m6 to m11 Lagos: an admin (m12) approves a change to "Recite", or its removal, on the morning of the 1st.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(48);

create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('fd760000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.at(p text) returns void language sql as $$ select set_config('wmt.test_now', p, true) $$;
create function pg_temp.act(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('e' || to_hex(n)), 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', pg_temp.u('e' || to_hex(n))::text, true);
end $$;

insert into auth.users (id, email) select pg_temp.u('e' || to_hex(n)), 'keep-tick-m' || n || '@example.test' from generate_series(1, 12) n;
insert into public.spaces (id, slug, name) values (pg_temp.u('a1'), 'keeptick', 'Keep tick');
insert into public.space_settings (space_id, salah_built_in) values (pg_temp.u('a1'), false)
on conflict (space_id) do update set salah_built_in = false;
update public.profiles set first_name = 'Keep' || right(id::text, 1), time_zone = 'Africa/Lagos' where id::text like 'fd760000-%';
update public.profiles set time_zone = 'Europe/London' where id = pg_temp.u('e2');
update public.profiles set time_zone = 'America/Toronto' where id = pg_temp.u('e3');
insert into public.memberships (space_id, user_id, created_at) select pg_temp.u('a1'), pg_temp.u('e' || to_hex(n)), '2026-12-29 09:00+00' from generate_series(1, 12) n;
update public.memberships set role = 'admin' where user_id = pg_temp.u('ec');
delete from private.rules_first where space_id = pg_temp.u('a1');

-- January's goals, saved on 2 January; the job carries them into February. (Saved at the real now(), they'd be left alone by the
-- carry-on on a real 31 January evening: it waits for anything saved in its last 10 minutes.)
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, created_at)
select pg_temp.u('b' || to_hex(n)), pg_temp.u('a1'), pg_temp.u('e' || to_hex(n)), '2027-01-01', 'faith',
       case n when 4 then 'Faith (moved from old app)' else 'Closer to the Quran' end, 60, 'pages', '2027-01-02 09:00+00' from generate_series(1, 11) n;
insert into public.tasks (space_id, owner_id, goal_id, title, schedule, anchor, at_time, must, amount, effective_from, created_at)
select pg_temp.u('a1'), pg_temp.u('e' || to_hex(n)), pg_temp.u('b' || to_hex(n)), t, 'daily', 'at_time', '06:00', t = 'Recite', 2, '2027-01-02', '2027-01-02 09:00+00'
  from generate_series(1, 11) n, unnest('{Recite,Listen,Dhikr,Read,Walk,Write}'::text[]) t where n in (1, 5) or t in ('Recite', 'Listen');

select pg_temp.at('2027-01-31 20:30+01');
select private.carry_month(pg_temp.u('a1'), pg_temp.u('e' || to_hex(n)), private.rules_now()) from generate_series(1, 11) n;

create temp table feb as
select g.owner_id, t.title, t.id, t.series_id, g.id as goal from public.goals g join public.tasks t on t.goal_id = g.id
 where g.space_id = pg_temp.u('a1') and g.month = '2027-02-01';
create function pg_temp.t(n int, p text) returns uuid language sql as $$ select id from feb where owner_id = pg_temp.u('e' || to_hex(n)) and title = p $$;
create function pg_temp.tick(n int, p text, p_at timestamptz) returns jsonb language plpgsql as $$
begin
  perform pg_temp.act(n);
  return public.set_task_done(pg_temp.t(n, p), '2027-02-01', true, gen_random_uuid(), p_at);
end $$;
-- What the app sends: the newest copy of every action that runs to the month's end, with p_change (by the action's name in January) laid over it.
create function pg_temp.save(n int, p_change jsonb, p_leave_out text default null) returns uuid language plpgsql as $$
begin
  perform pg_temp.act(n);
  return public.save_goal((select jsonb_build_object('id', g.id, 'space_id', g.space_id, 'month', g.month, 'pillar', g.pillar, 'title', g.title,
      'why', '', 'target_value', g.target_value, 'target_unit', g.target_unit,
      'actions', (select jsonb_agg(jsonb_build_object('id', t.id, 'title', t.title, 'schedule', t.schedule, 'days', t.days, 'anchor', t.anchor,
                                     'at_time', t.at_time, 'must', t.must, 'amount', t.amount) || coalesce(p_change -> f.title, '{}'))
                    from public.tasks t join feb f on f.series_id = t.series_id
                   where t.goal_id = g.id and f.title is distinct from p_leave_out and coalesce(t.effective_to, 'infinity') >= '2027-02-28'
                     and not exists (select 1 from public.tasks l where l.goal_id = t.goal_id and l.series_id = t.series_id and l.effective_from > t.effective_from)))
    from public.goals g where g.owner_id = pg_temp.u('e' || to_hex(n)) and g.month = '2027-02-01' and g.dropped_from is null));
end $$;
create function pg_temp.done(n int) returns text language sql as $$
  select count(*) filter (where d.done) || '/' || count(*) from private.tasks_on(pg_temp.u('a1'), pg_temp.u('e' || to_hex(n)), '2027-02-01') t
    left join public.task_days d on d.task_id = t.id and d.day = '2027-02-01' $$;
create function pg_temp.pages(n int) returns int language plpgsql as $$
begin perform pg_temp.act(n); return (select sum(ticks) from public.my_goal_progress(pg_temp.u('a1'), '2027-02-01')); end $$;

select is((select count(*)::int from feb), 30, 'everyone''s January carried into February');

-- m1, Lagos: ticks five of six at 6:00 on the 1st.
select pg_temp.at('2027-02-01 06:00+01');
select pg_temp.tick(1, t, '2027-02-01 05:50+01') from unnest('{Recite,Listen,Dhikr,Read,Walk}'::text[]) t;
select is(pg_temp.done(1), '5/6', 'five ticked');
select is(pg_temp.pages(1), 10, 'ten pages');

select pg_temp.at('2027-02-01 09:30+01');
select lives_ok($$ select pg_temp.save(1, '{"Recite":{"at_time":"07:00"},"Listen":{"title":"Listen well"},"Dhikr":{"must":true},"Read":{"amount":5}}') $$, 'the plan is changed at 9:30');
select is(pg_temp.done(1), '5/6', 'still five ticked');
select is((select at_time from public.tasks where id = pg_temp.t(1, 'Recite')), '07:00'::time, 'the time changed');
select is((select title from public.tasks where id = pg_temp.t(1, 'Listen')), 'Listen well', 'the name changed');
select ok((select must from public.tasks where id = pg_temp.t(1, 'Dhikr')), 'MUST is on');
select is((select count(*)::int from public.task_days where owner_id = pg_temp.u('e1') and day = '2027-02-01' and ticked_at = '2027-02-01 05:50+01'), 5,
  'each tick keeps the time it was really made');
select is(pg_temp.pages(1), 13, 'the new amount counts for that day: 2 + 2 + 2 + 5 + 2');
select is((select count(*)::int from public.tasks where owner_id = pg_temp.u('e1') and effective_from >= '2027-02-01'), 6, 'nothing twice');

-- Again, the same morning.
select pg_temp.at('2027-02-01 09:31+01');
select pg_temp.save(1, '{"Recite":{"at_time":"07:30"},"Listen":{"title":"Listen"}}');
select is(pg_temp.done(1), '5/6', 'a second change keeps them too');
select is((select at_time::text || ' ' || title from public.tasks where id = pg_temp.t(1, 'Recite')), '07:30:00 Recite', 'the second change is the one that stands');

-- A tick made on a phone with no internet before the change arrives after it.
select lives_ok($$ select pg_temp.tick(1, 'Write', '2027-02-01 06:10+01') $$, 'no change yet: a tick arrives');
delete from public.task_days where task_id = pg_temp.t(1, 'Write');
select pg_temp.save(1, '{"Write":{"title":"Write a page"}}');
select lives_ok($$ select pg_temp.tick(1, 'Write', '2027-02-01 06:10+01') $$, 'a tick made before the change is taken after it');
select is(pg_temp.done(1), '6/6', 'all six');

-- New days that leave out the 1st (a Monday), and back.
select pg_temp.save(1, '{"Walk":{"schedule":"days","days":[2,4]}}');
select is(pg_temp.done(1), '5/5', 'an action that isn''t for Mondays any more isn''t asked for today');
select pg_temp.save(1, '{"Walk":{"schedule":"daily","days":null}}');
select is(pg_temp.done(1), '6/6', 'back to every day: its tick is still there');

-- The day closes once, perfect, and its XP is given once.
select pg_temp.at('2027-02-02 00:05+01');
select private.close_member_day(pg_temp.u('a1'), pg_temp.u('e1'), '2027-02-01');
select is((select status::text from public.day_results where user_id = pg_temp.u('e1') and day = '2027-02-01'), 'perfect', 'the day is perfect');
select private.close_member_day(pg_temp.u('a1'), pg_temp.u('e1'), '2027-02-01');
select is((select count(*)::int from public.xp_ledger where user_id = pg_temp.u('e1') and day = '2027-02-01' and reason ilike 'day %'), 1, 'its XP once');

-- London and Toronto, on their own clocks.
select pg_temp.at('2027-02-01 06:00+00');
select pg_temp.tick(2, t, null) from unnest('{Recite,Listen}'::text[]) t;
select pg_temp.at('2027-02-01 11:55+00');
select pg_temp.save(2, '{"Recite":{"at_time":"07:00"}}');
select is(pg_temp.done(2), '2/2', 'London, 11:55 on the 1st');
select pg_temp.at('2027-02-01 12:00+00');
select throws_ok($$ select pg_temp.save(2, '{"Recite":{"at_time":"08:00"}}') $$, 'edit_window_closed', 'London, noon: no more changes');
select pg_temp.at('2027-02-01 00:10-05');
select pg_temp.tick(3, t, null) from unnest('{Recite,Listen}'::text[]) t;
select pg_temp.at('2027-02-01 11:55-05');
select pg_temp.save(3, '{"Listen":{"title":"Listen well"}}');
select is(pg_temp.done(3), '2/2', 'Toronto, 11:55 on the 1st');

-- Moved from the old app: the goal's name was tidied on the way.
select pg_temp.at('2027-02-01 06:00+01');
select is((select title from public.goals where owner_id = pg_temp.u('e4') and month = '2027-02-01'), 'Faith', 'a moved member''s goal');
select pg_temp.tick(4, t, null) from unnest('{Recite,Listen}'::text[]) t;
select pg_temp.save(4, '{"Recite":{"at_time":"07:00","must":false}}');
select is(pg_temp.done(4), '2/2', 'a moved member''s ticks stay too');

-- Dropped: the tick goes with it, as before. A new action starts with none.
select pg_temp.tick(5, t, null) from unnest('{Recite,Listen,Dhikr,Read,Walk,Write}'::text[]) t;
select pg_temp.save(5, '{}', 'Dhikr');
select is(pg_temp.done(5), '5/5', 'an action left out takes its tick with it');
select is((select count(*)::int from public.task_days where owner_id = pg_temp.u('e5') and day = '2027-02-01'), 5, 'five ticks left');
select pg_temp.save(5, '{"Read":{"id":"","title":"Read more"}}');
select is(pg_temp.done(5), '4/5', 'an action sent as new is new');

-- The evening before: changed in place, then carried on as it was.
select pg_temp.at('2027-01-31 21:00-05');
select pg_temp.save(3, '{"Recite":{"amount":4}}');
select is((select amount || ' ' || effective_from from public.tasks where id = pg_temp.t(3, 'Recite')), '4 2027-02-01', 'on 31 January it still starts on the 1st');

-- A paused group refuses the change, as it did; a change to the goal's own words is still taken.
select pg_temp.at('2027-02-01 09:00+01');
update public.spaces set status = 'suspended' where id = pg_temp.u('a1');
select throws_ok($$ select pg_temp.save(4, '{"Recite":{"at_time":"08:00"}}') $$, 'space_paused', 'a paused group: refused');
select lives_ok($$ select pg_temp.save(4, '{}') $$, 'nothing changed: not refused');
update public.spaces set status = 'active' where id = pg_temp.u('a1');

-- A brother can't be given a sister's mark by a change.
select throws_ok($$ select pg_temp.save(4, '{"Recite":{"excused":true}}') $$, '42501', null, 'the excused mark is still checked');

-- An admin approves, at 8:00 on the 1st, what was asked for on 31 January. m8's is a removal. All had ticked everything at 6:00.
create function pg_temp.day(n int, p_day date default '2027-02-01') returns text language sql as $$
  select string_agg(t.title || coalesce(to_char(t.at_time, ' HH24:MI'), '') || case when d.done then ' ticked' else '' end, ', ' order by t.title)
    from private.tasks_on(pg_temp.u('a1'), pg_temp.u('e' || to_hex(n)), p_day) t left join public.task_days d on d.task_id = t.id and d.day = p_day $$;
select pg_temp.at('2027-02-01 06:00+01');
select pg_temp.tick(n, t, null) from generate_series(6, 11) n, unnest('{Recite,Listen}'::text[]) t;
insert into public.action_requests (space_id, user_id, kind, task_id, series_id, goal_id, before, after, reason)
select t.space_id, t.owner_id, case n when 8 then 'delete' else 'edit' end, t.id, t.series_id, t.goal_id, private.action_snapshot(t),
       case when n <> 8 then private.action_after(private.action_snapshot(t), '{"title":"Recite later"}') end, 'A made-up reason, long enough'
  from generate_series(6, 11) n join public.tasks t on t.id = pg_temp.t(n, 'Recite');
select pg_temp.at('2027-02-01 08:00+01');
select pg_temp.act(12);
select public.decide_action_request(id, true, null) from public.action_requests where space_id = pg_temp.u('a1');
select is(pg_temp.day(6) || ' | ' || pg_temp.day(6, '2027-02-02'), 'Listen 06:00 ticked, Recite 06:00 ticked | Listen 06:00, Recite later 06:00', 'approved: from the 2nd');

select pg_temp.at('2027-02-01 09:30+01');
select pg_temp.save(6, '{"Listen":{"at_time":"08:00"}}');
select is(pg_temp.day(6), 'Listen 08:00 ticked, Recite 06:00 ticked', 'another action changed: both stay ticked today');
select is(pg_temp.day(6, '2027-02-02'), 'Listen 08:00, Recite later 06:00', 'and the approved change still comes tomorrow');

select pg_temp.save(7, '{"Recite":{"at_time":"08:00"}}');
select is(pg_temp.day(7), 'Listen 06:00 ticked, Recite 06:00 ticked', 'the approved action changed again: today is as it was');
select is(pg_temp.day(7, '2027-02-02'), 'Listen 06:00, Recite later 08:00', 'and tomorrow has both changes');
select pg_temp.save(7, '{"Recite":{"at_time":"08:30"}}');
select is(pg_temp.day(7) || ' | ' || pg_temp.day(7, '2027-02-02'), 'Listen 06:00 ticked, Recite 06:00 ticked | Listen 06:00, Recite later 08:30', 'and once more');

select pg_temp.save(8, '{"Listen":{"at_time":"08:00"}}');
select is(pg_temp.day(8), 'Listen 08:00 ticked, Recite 06:00 ticked', 'a removal approved: it still counts today');
select is(pg_temp.day(8, '2027-02-02'), 'Listen 08:00', 'and is gone tomorrow');

-- m9 drops the action whose change was approved: all of it goes, today's copy too.
select pg_temp.save(9, '{}', 'Recite');
select is(pg_temp.day(9) || ' | ' || pg_temp.day(9, '2027-02-02'), 'Listen 06:00 ticked | Listen 06:00', 'dropped: gone today and tomorrow');

-- m10 and m11 opened the page before the approval and save after it, so the app sends today's copy.
create function pg_temp.save_old(n int, p jsonb) returns uuid language plpgsql as $$
begin
  perform pg_temp.act(n);
  return public.save_goal((select jsonb_build_object('id', g.id, 'space_id', g.space_id, 'month', g.month, 'pillar', g.pillar, 'title', g.title,
      'why', '', 'target_value', g.target_value, 'target_unit', g.target_unit,
      'actions', (select jsonb_agg(jsonb_build_object('id', f.id, 'title', f.title, 'schedule', 'daily', 'anchor', 'at_time',
                                     'at_time', '06:00', 'must', f.title = 'Recite', 'amount', 2) || coalesce(p -> f.title, '{}'))
                    from feb f where f.goal = g.id))
    from public.goals g where g.owner_id = pg_temp.u('e' || to_hex(n)) and g.month = '2027-02-01'));
end $$;
select pg_temp.save_old(10, '{"Listen":{"at_time":"08:00"}}');
select is(pg_temp.day(10), 'Listen 08:00 ticked, Recite 06:00 ticked', 'an older page, another action changed: today is right');
select is(pg_temp.day(10, '2027-02-02'), 'Listen 08:00, Recite later 06:00', 'and the approved change still comes');
select pg_temp.save_old(11, '{"Recite":{"at_time":"08:00"}}');
select is(pg_temp.day(11), 'Listen 06:00 ticked, Recite 08:00 ticked', 'an older page, the same action changed: the tick stays');
select is(pg_temp.day(11, '2027-02-02'), 'Listen 06:00, Recite 08:00', 'the last change stands, once');

select pg_temp.at('2027-02-02 00:05+01');
select private.close_member_day(pg_temp.u('a1'), pg_temp.u('e' || to_hex(n)), '2027-02-01') from generate_series(6, 11) n;
select is((select count(*)::int from public.day_results where space_id = pg_temp.u('a1') and day = '2027-02-01' and status = 'perfect' and right(user_id::text, 1) in ('6', '7', '8', '9', 'a', 'b')), 6,
  'all six days are perfect');
select is((select string_agg(tasks_done || '/' || tasks_total, ' ' order by user_id) from public.day_results where space_id = pg_temp.u('a1') and day = '2027-02-01' and right(user_id::text, 1) in ('6', '7', '8', '9', 'a', 'b')),
  '2/2 2/2 2/2 1/1 2/2 2/2', 'with everything they did counted');

select is((select count(*)::int from public.tasks t join feb f on f.id = t.id where t.owner_id in (pg_temp.u('e1'), pg_temp.u('e2'), pg_temp.u('e3'), pg_temp.u('e4'))), 12,
  'every changed action kept its id');

select * from finish();
rollback;
