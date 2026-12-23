-- GOALS-CARRY (420000), goals saved on the month's last day the way the app saves them (Claude 6's run, #27, 23 Dec). A new
-- goal's actions start the next day, so these start on 1 April. Made-up people in Lagos (UTC+1), 11pm lock.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(24);

create function pg_temp.u(n int) returns uuid language sql as $$ select ('1da40000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.s() returns uuid language sql as $$ select '1da40000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.as_user(n int, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  execute p_sql into v;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  -- Rows are stamped by the real clock: here, by the test's.
  update public.goals set created_at = private.rules_now() where owner_id = pg_temp.u(n) and created_at = now();
  update public.tasks set created_at = private.rules_now() where owner_id = pg_temp.u(n) and created_at = now();
  return v;
end $$;
-- save_goal, as the editor sends it. p_id is the goal being edited.
create function pg_temp.save(n int, p_title text, p_actions jsonb, p_month text default '2027-03-01', p_id uuid default null) returns uuid language sql as $$
  select pg_temp.as_user(n, format('select public.save_goal(%L)', jsonb_build_object('space_id', pg_temp.s(), 'month', p_month, 'id', p_id,
    'pillar', 'faith', 'title', p_title, 'target_value', 30, 'target_unit', 'pages', 'actions', p_actions)))::uuid $$;
create function pg_temp.job() returns void language plpgsql as $$
begin
  delete from private.producer_progress where producer = 'recurring';
  perform private.queue_due_notifications();
end $$;
create function pg_temp.asked(n int, p_day date) returns text language sql as $$
  select coalesce(string_agg(t.title, ', ' order by t.title), 'nothing') from private.tasks_on(pg_temp.s(), pg_temp.u(n), p_day) t where t.builtin is null $$;
create function pg_temp.plan(n int, p_goal uuid, p_decision text) returns void language sql as $$
  select pg_temp.as_user(n, format('select public.confirm_month_plan(%L, %L, %L)::text', pg_temp.s(), '2027-04-01',
    jsonb_build_array(jsonb_build_object('goal_id', p_goal, 'decision', p_decision)))) $$;

select pg_temp.at('2027-03-30 09:00+00');
insert into auth.users (id, email) select pg_temp.u(n), 'lda-u' || n || '@example.test' from generate_series(1, 9) n;
update public.profiles set gender = 'sister', first_name = 'Lda' || right(id::text, 1), time_zone = 'Africa/Lagos' where id in (select pg_temp.u(n) from generate_series(1, 9) n);
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'lda-one', 'Last day');
insert into public.space_settings (space_id, salah_built_in, use_member_time_zone, lock_time) values (pg_temp.s(), false, true, '23:00');
insert into public.memberships (space_id, user_id, role, created_at)
select pg_temp.s(), pg_temp.u(n), case when n = 7 then 'admin' else 'member' end::public.space_role, '2027-03-01 09:00+00' from generate_series(1, 9) n;

-- Before noon on the last day: "Add a goal" with March in its address, and "Write my own" in the welcome, which now opens April.
select pg_temp.at('2027-03-31 08:00+00');
create temp table g as select 1 as n, pg_temp.save(1, 'Read more', '[{"title":"Read 5 pages"},{"title":"Read tafsir"}]') as id;
insert into g select 2, pg_temp.save(2, 'My own', '[{"title":"Walk outside"}]', '2027-04-01');
insert into g select 3, pg_temp.save(3, 'Kept by hand', '[{"title":"Call my mother"}]');
insert into g select 4, pg_temp.save(4, 'Dropped', '[{"title":"Not this"}]');
select is((select string_agg(distinct effective_from::text, ',') from public.tasks where goal_id = (select id from g where n = 1)), '2027-04-01', 'a March goal saved on the 31st has actions that start on 1 April');
select pg_temp.at('2027-03-31 11:20+00');
select pg_temp.job();
select is(pg_temp.asked(1, '2027-04-01'), 'Read 5 pages, Read tafsir', 'added on the last day: 1 April has both actions');
select is(pg_temp.asked(2, '2027-04-01'), 'Walk outside', 'written for April in the welcome: once');
select is((select count(*)::int from public.goals where owner_id = pg_temp.u(2) and month = '2027-04-01'), 1, 'and one goal, not two');
select is(pg_temp.asked(1, '2027-03-31'), 'nothing', 'nothing is added to the 31st itself');

-- Kept or dropped by hand after the copy.
select pg_temp.at('2027-03-31 13:00+00');
select pg_temp.plan(3, (select id from g where n = 3), 'keep');
select is(pg_temp.asked(3, '2027-04-01'), 'Call my mother', 'kept by hand in "Plan April" after the copy: its action, once');
select pg_temp.plan(4, (select id from g where n = 4), 'drop');
select is(pg_temp.asked(4, '2027-04-01'), 'nothing', 'dropped by hand: gone');

-- Kept by hand before the job has copied it: saved at 12:05pm, planned at 12:07pm.
insert into g select 5, pg_temp.save(5, 'Quick', '[{"title":"Quick action"}]');
select is(pg_temp.asked(5, '2027-04-01'), 'nothing', 'setup: not copied yet');
select pg_temp.plan(5, (select id from g where n = 5), 'keep');
select is(pg_temp.asked(5, '2027-04-01'), 'Quick action', 'saved and kept within minutes: its action is there');
select pg_temp.at('2027-03-31 13:20+00');
select pg_temp.job();
select is(pg_temp.asked(5, '2027-04-01'), 'Quick action', 'and still once after the job');

-- An action changed on the 31st: 6 has had this goal since 10 March, and an admin approves the change before noon.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit, created_at)
values ('1da40000-0000-4000-8000-0000000000b6', pg_temp.s(), pg_temp.u(6), '2027-03-01', 'faith', 'Changed', 30, 'pages', '2027-03-10'),
       ('1da40000-0000-4000-8000-0000000000b8', pg_temp.s(), pg_temp.u(8), '2027-03-01', 'faith', 'Changed late', 30, 'pages', '2027-03-10'),
       ('1da40000-0000-4000-8000-0000000000b9', pg_temp.s(), pg_temp.u(9), '2027-03-01', 'faith', 'Changed, kept', 30, 'pages', '2027-03-10');
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, schedule, anchor, effective_from, effective_to, created_at)
select ('1da40000-0000-4000-8000-0000000000' || x.k || n)::uuid, pg_temp.s(), pg_temp.u(n), ('1da40000-0000-4000-8000-0000000000b' || n)::uuid,
       ('1da40000-0000-4000-8000-0000000000d' || n)::uuid, x.title, 'daily', 'any_time', x.a, x.b, '2027-03-10'
  from unnest(array[6, 9]) n cross join (values ('c', 'Old version', '2027-03-11'::date, '2027-03-31'::date), ('f', 'New version', '2027-04-01', null)) x(k, title, a, b);
insert into public.tasks (space_id, owner_id, goal_id, series_id, title, schedule, anchor, effective_from, created_at)
values (pg_temp.s(), pg_temp.u(8), '1da40000-0000-4000-8000-0000000000b8', '1da40000-0000-4000-8000-0000000000d8', 'Old version', 'daily', 'any_time', '2027-03-11', '2027-03-10');
select pg_temp.plan(9, '1da40000-0000-4000-8000-0000000000b9', 'keep');
select is(pg_temp.asked(9, '2027-04-01'), 'New version', 'an action changed on the 31st, kept by hand: the newest version, once');
select pg_temp.job();
select is(pg_temp.asked(6, '2027-03-31') || ' / ' || pg_temp.asked(6, '2027-04-01'), 'Old version / New version', 'an action changed on the 31st, carried on: one copy, the newest');
-- 8's change is approved at 4pm, after the copy was made.
select is(pg_temp.asked(8, '2027-04-01'), 'Old version', 'setup: copied as it was');
select pg_temp.at('2027-03-31 15:00+00');
create temp table req as select gen_random_uuid() as id;
insert into public.action_requests (id, space_id, user_id, series_id, kind, before, after, reason)
select r.id, pg_temp.s(), pg_temp.u(8), t.series_id, 'edit', private.action_snapshot(t), private.action_snapshot(t) || '{"title":"New version"}', 'It suits my mornings better.'
  from req r, public.tasks t where t.goal_id = '1da40000-0000-4000-8000-0000000000b8';
select private.apply_action_change((select id from req), '2027-04-01');
select pg_temp.job();
select is(pg_temp.asked(8, '2027-04-01'), 'New version', 'changed after the copy: April has the change, once');

-- One member's goals raise an error: everybody else's are still copied, and their reminders still go.
select pg_temp.at('2027-04-30 08:00+00');
update public.goals set created_at = '2027-04-02' where space_id = pg_temp.s();
update public.tasks set created_at = '2027-04-02' where space_id = pg_temp.s();
create function pg_temp.fail_for_1() returns trigger language plpgsql as $$
begin if new.owner_id = '1da40000-0000-4000-8000-0000000000e1' and new.month = '2027-05-01' then raise exception 'made to fail'; end if; return new; end $$;
create trigger fail_for_1 before insert on public.goals for each row execute function pg_temp.fail_for_1();
select pg_temp.at('2027-04-30 11:20+00');
select lives_ok('select pg_temp.job()', 'one member''s goals can''t be copied: the job goes on');
select is(pg_temp.asked(2, '2027-05-01') || ', ' || pg_temp.asked(3, '2027-05-01') || ', ' || pg_temp.asked(9, '2027-05-01'), 'Walk outside, Call my mother, New version', 'everyone else''s goals carry on');
select is(pg_temp.asked(1, '2027-05-01'), 'nothing', 'theirs wait');
select is((select count(*)::int from public.notifications where space_id = pg_temp.s() and dedupe_key = 'month-plan:2027-05-01'), 6, 'the others are told, and that one isn''t');
drop trigger fail_for_1 on public.goals;
select pg_temp.at('2027-04-30 11:35+00');
select pg_temp.job();
select is(pg_temp.asked(1, '2027-05-01'), 'Read 5 pages, Read tafsir', 'and once the error is gone, the next run copies theirs');

-- An action whose removal an admin approves on the month's last day stays gone in the new month (Claude 6). 2 leaves it to
-- the noon copy, 3 keeps the goal by hand, and 5's removal is approved after the copy. 6's action ends on the last day with
-- no request at all, as every member moved from the old app has it: it carries on.
select pg_temp.at('2027-05-31 08:00+00');
update public.goals set created_at = '2027-05-02' where space_id = pg_temp.s();
update public.tasks set created_at = '2027-05-02' where space_id = pg_temp.s();
insert into public.tasks (space_id, owner_id, goal_id, title, schedule, anchor, effective_from, created_at)
select space_id, owner_id, id, 'Remove this', 'daily', 'any_time', '2027-05-02', '2027-05-02' from public.goals
 where month = '2027-05-01' and dropped_from is null and owner_id in (pg_temp.u(2), pg_temp.u(3), pg_temp.u(5));
update public.tasks set effective_to = '2027-05-31' where owner_id = pg_temp.u(6) and effective_from >= '2027-05-01';
create function pg_temp.remove(n int) returns text language plpgsql as $$
declare v uuid;
begin
  insert into public.action_requests (space_id, user_id, series_id, kind, before, reason)
  select t.space_id, t.owner_id, t.series_id, 'delete', private.action_snapshot(t), 'I no longer need this one.'
    from public.tasks t where t.owner_id = pg_temp.u(n) and t.title = 'Remove this' and t.effective_from < '2027-06-01' returning id into v;
  return pg_temp.as_user(7, format('select public.decide_action_request(%L, true)::text', v));
end $$;
select pg_temp.remove(2);
select pg_temp.remove(3);
select is((select string_agg(distinct effective_to::text, ',') from public.tasks where title = 'Remove this' and owner_id in (pg_temp.u(2), pg_temp.u(3))), '2027-05-31', 'a removal approved on the 31st ends the action that day');
select pg_temp.at('2027-05-31 11:05+00');
select pg_temp.as_user(3, format('select public.confirm_month_plan(%L, %L, %L)::text', pg_temp.s(), '2027-06-01',
  (select jsonb_build_array(jsonb_build_object('goal_id', id, 'decision', 'keep')) from public.goals where owner_id = pg_temp.u(3) and month = '2027-05-01' and dropped_from is null)));
select is(pg_temp.asked(3, '2027-06-01'), 'Call my mother', 'kept by hand: the removed action stays gone');
select pg_temp.at('2027-05-31 11:20+00');
select pg_temp.job();
select is(pg_temp.asked(2, '2027-06-01'), 'Walk outside', 'carried on: the removed action stays gone');
select is(pg_temp.asked(6, '2027-06-01'), 'New version', 'an action that ends on the 31st with no removal carries on');
select pg_temp.at('2027-05-31 15:00+00');
select pg_temp.remove(5);
select pg_temp.job();
select is(pg_temp.asked(5, '2027-06-01'), 'Quick action', 'a removal approved after the copy: gone from June too');
select * from finish();
rollback;
