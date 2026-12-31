-- TEN-DAYS: a newcomer's first ten days (#27, 23 Dec): goals that carry on (420000), two pages that count two (430000),
-- being told about a family and a buddy (440000), and reminders that are true (450000). Made-up people, 11pm lock, Lagos.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(45);

create function pg_temp.u(n int) returns uuid language sql as $$ select ('2f200000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.s() returns uuid language sql as $$ select '2f200000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.as_user(n int, p_sql text) returns text language plpgsql as $$
declare v text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  execute p_sql into v;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return v;
end $$;
create function pg_temp.job() returns void language plpgsql as $$
begin
  delete from private.producer_progress where producer = 'recurring';
  perform private.queue_due_notifications();
end $$;
-- Saved on its month's 1st: at the real now(), the carry-on would leave it alone on a real 31 March near noon (its last 10 minutes).
create function pg_temp.goal(n int, p_month date, p_title text, p_unit text default 'pages') returns uuid language plpgsql as $$
declare v uuid;
begin
  insert into public.goals (space_id, owner_id, month, pillar, title, target_value, target_unit, created_at)
  values (pg_temp.s(), pg_temp.u(n), p_month, 'faith', p_title, 60, p_unit, p_month + time '09:00') returning id into v;
  insert into public.tasks (space_id, owner_id, goal_id, title, schedule, anchor, amount, effective_from, created_at)
  values (pg_temp.s(), pg_temp.u(n), v, 'Read 2 pages of Qur''an', 'daily', 'after_fajr', 1, p_month + 5, p_month + time '09:00');
  return v;
end $$;
-- A goal saved at a given moment.
create function pg_temp.late(n int, p_title text, p_at text, p_month date default '2027-03-01') returns void language plpgsql as $$
declare v uuid := pg_temp.goal(n, p_month, p_title);
begin
  update public.goals set created_at = p_at::timestamptz where id = v;
  update public.tasks set created_at = p_at::timestamptz where goal_id = v;
end $$;
create function pg_temp.goals(n int, p_month date) returns text language sql as $$
  select coalesce(string_agg(title, ', ' order by title), 'none') from public.goals
   where owner_id = pg_temp.u(n) and month = p_month and dropped_from is null
$$;
create function pg_temp.asked(n int, p_day date) returns int language sql as $$
  select count(*)::int from private.tasks_on(pg_temp.s(), pg_temp.u(n), p_day) t where t.builtin is null
$$;
create function pg_temp.told(n int, p_key text) returns text language sql as $$
  select string_agg(title || ' | ' || body, ' // ' order by created_at, dedupe_key) from public.notifications
   where user_id = pg_temp.u(n) and dedupe_key like p_key
$$;
create function pg_temp.today(n int, p_field text) returns text language sql as $$
  select pg_temp.as_user(n, format('select public.my_day(%L) ->> %L', pg_temp.s(), p_field))
$$;
create function pg_temp.decide(n int, p_goal uuid, p_decision text, p_month date) returns text language sql as $$
  select pg_temp.as_user(n, format('select public.confirm_month_plan(%L, %L, %L)::text', pg_temp.s(), p_month,
    jsonb_build_array(jsonb_build_object('goal_id', p_goal, 'decision', p_decision))))
$$;

select pg_temp.at('2027-03-10 09:00+00');
insert into auth.users (id, email) select pg_temp.u(n), 'td-u' || n || '@example.test' from generate_series(1, 9) n;
update public.profiles set gender = 'sister', first_name = (array['Amina', 'Bilqis', 'Hafsa', 'Maryam', 'Safiya', 'Zainab', 'Khadijah', 'Ruqayyah', 'Sumayyah'])[right(id::text, 1)::int]
 where id in (select pg_temp.u(n) from generate_series(1, 9) n);
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'td-one', 'Ten days');
insert into public.space_settings (space_id, salah_built_in, use_member_time_zone, lock_time) values (pg_temp.s(), false, true, '23:00');
insert into public.memberships (space_id, user_id, role, created_at)
select pg_temp.s(), pg_temp.u(n), case when n = 7 then 'owner' else 'member' end::public.space_role, '2027-03-01 09:00+00' from generate_series(1, 9) n;
select pg_temp.at('2027-03-10 09:00+00');

-- ---- 420000: goals carry on -------------------------------------------------------------
-- 1 does nothing; 2 has planned April already; 3 dropped a goal; 4 will drop at 11am on the 1st; 5 added an April goal;
-- 8 is saving a plan as the job runs; 9 is deactivated over the 1st.
create temp table g as select 1 as n, pg_temp.goal(1, '2027-03-01', 'One') as id
  union all select 2, pg_temp.goal(2, '2027-03-01', 'Two') union all select 3, pg_temp.goal(3, '2027-03-01', 'Three')
  union all select 4, pg_temp.goal(4, '2027-03-01', 'Four') union all select 5, pg_temp.goal(5, '2027-03-01', 'Five');
grant select on g to authenticated;
update public.goals set dropped_from = '2027-03-20' where id = (select id from g where n = 3);

select pg_temp.goal(9, '2027-03-01', 'Nine');
select pg_temp.at('2027-03-28 09:00+00');
select pg_temp.as_user(7, format('select public.deactivate_member(%L, %L, %L)::text', pg_temp.s(), pg_temp.u(9), 'Asked for a short break.'));

select pg_temp.at('2027-03-31 10:50+00');  -- 11:50am
select pg_temp.job();
select is(pg_temp.goals(1, '2027-04-01'), 'none', 'before noon on the last day nothing is copied');
select pg_temp.at('2027-03-31 11:01+00');  -- planning is open; 2 and 5 are quicker than the job
select pg_temp.decide(2, (select id from g where n = 2), 'drop', '2027-04-01');
select pg_temp.goal(5, '2027-04-01', 'New in April');
select pg_temp.at('2027-03-31 11:05+00');
select pg_temp.job(); select pg_temp.job();
select is(pg_temp.goals(1, '2027-04-01'), 'One', 'at noon the goal is copied, once however often the job runs');
select is((select t.title || ' x' || t.amount from public.tasks t join public.goals x on x.id = t.goal_id
            where x.owner_id = pg_temp.u(1) and x.month = '2027-04-01'), 'Read 2 pages of Qur''an x1', 'with its action, as it was');
select is(pg_temp.told(1, 'month-plan:%'), 'Your goals carry on into April | Change or drop one by noon on Thu 1 Apr. If you''re happy with them, there''s nothing to do.',
  'and they are told, once');
select is(pg_temp.goals(2, '2027-04-01') || ' / ' || coalesce(pg_temp.told(2, 'month-plan:%'), 'not told'), 'none / not told', 'a month they planned stays as they planned it, even with nothing kept');
select is(pg_temp.goals(3, '2027-04-01'), 'none', 'a goal they dropped does not come back');
select is(pg_temp.goals(5, '2027-04-01'), 'Five, New in April', 'adding an April goal isn''t planning April: theirs carries on beside it');
select is(pg_temp.today(1, 'plan_month') || ' ' || pg_temp.today(1, 'plan_carried'), '2027-04-01 true', 'Today still offers the plan, and says they carry on');
select is(pg_temp.asked(1, '2027-04-01'), 1, 'the action is there on the 1st');

-- A plan being saved as the job runs: one goal of three is in at 12:04, the rest a minute later.
select is(pg_temp.goals(8, '2027-04-01') || pg_temp.goals(9, '2027-04-01'), 'nonenone', 'setup: 8 has no goals yet, and 9 is away');
select pg_temp.late(8, 'Goal A', '2027-03-31 11:19+00');
select pg_temp.at('2027-03-31 11:20+00'); select pg_temp.job();
select is(pg_temp.goals(8, '2027-04-01'), 'none', 'someone in the middle of saving is left until they finish');
select pg_temp.late(8, 'Goal B', '2027-03-31 11:21+00'); select pg_temp.late(8, 'Goal C', '2027-03-31 11:21+00');
select pg_temp.at('2027-03-31 11:35+00'); select pg_temp.job();
select is(pg_temp.goals(8, '2027-04-01'), 'Goal A, Goal B, Goal C', 'then all three are copied');
select pg_temp.late(8, 'Goal D', '2027-03-31 14:00+00'); select pg_temp.late(8, 'Walk', '2027-03-31 14:00+00'); select pg_temp.late(8, 'walk ', '2027-03-31 14:00+00', '2027-04-01');
select pg_temp.at('2027-03-31 14:20+00'); select pg_temp.job(); select pg_temp.job();
select is(pg_temp.goals(8, '2027-04-01'), 'Goal A, Goal B, Goal C, Goal D, walk ', 'one added at 3pm is copied too, and not one the new month already has');
select is(array_length(string_to_array(pg_temp.told(8, 'month-plan:%'), ' // '), 1), 1, 'and they are told once');
select pg_temp.as_user(8, format('select public.drop_goal(%L)::text', (select id from public.goals where owner_id = pg_temp.u(8) and month = '2027-04-01' and title = 'Goal B')));
select pg_temp.at('2027-03-31 16:05+00'); select pg_temp.job();
select is(pg_temp.goals(8, '2027-04-01'), 'Goal A, Goal C, Goal D, walk ', 'a copy they dropped does not come back');

select pg_temp.at('2027-04-01 08:00+00');
select is(pg_temp.today(1, 'plan_month') || ' ' || pg_temp.today(1, 'has_goals'), '2027-04-01 true', 'on the morning of the 1st the plan is still offered');
select is(jsonb_array_length(pg_temp.today(1, 'tasks')::jsonb), 1, 'and Today shows the action');
select pg_temp.at('2027-04-01 10:00+00');
select pg_temp.decide(4, (select id from g where n = 4), 'drop', '2027-04-01');
select is(pg_temp.goals(4, '2027-04-01') || ', ' || pg_temp.asked(4, '2027-04-01'), 'none, 0', 'dropping one that carried on drops it');
select ok(pg_temp.today(4, 'plan_month') is null, 'and the plan is no longer offered');
select pg_temp.job();
select is(pg_temp.goals(4, '2027-04-01'), 'none', 'and the job does not bring it back');
select pg_temp.decide(4, (select id from g where n = 4), 'keep', '2027-04-01');
select is(pg_temp.goals(4, '2027-04-01') || ', ' || pg_temp.asked(4, '2027-04-01'), 'Four, 1', 'changing their mind before noon brings it back');
select pg_temp.decide(1, (select id from g where n = 1), 'keep', '2027-04-01');
select is(pg_temp.goals(1, '2027-04-01'), 'One', 'keeping one that carried on makes no second copy');
select pg_temp.at('2027-04-01 11:30+00');
select ok(pg_temp.today(5, 'plan_month') is null, 'after noon there is nothing to plan');

-- Brought back on the 2nd, and on the 5th of a later month.
select pg_temp.at('2027-04-02 09:00+00');
select is(pg_temp.goals(9, '2027-04-01'), 'none', 'away over the 1st: nothing was copied');
select pg_temp.as_user(7, format('select public.reactivate_member(%L, %L)::text', pg_temp.s(), pg_temp.u(9)));
select is(pg_temp.goals(9, '2027-04-01') || ': ' || pg_temp.asked(9, '2027-04-02') || ' then ' || pg_temp.asked(9, '2027-04-03'), 'Nine: 0 then 1', 'brought back: their goals too, from the day their days count again');
select pg_temp.at('2027-04-10 09:00+00');
select pg_temp.as_user(7, format('select public.deactivate_member(%L, %L, %L)::text', pg_temp.s(), pg_temp.u(9), 'Asked for a long break.'));
select pg_temp.at('2027-04-12 09:00+00');
select pg_temp.as_user(7, format('select public.reactivate_member(%L, %L)::text', pg_temp.s(), pg_temp.u(9)));
select is((select count(*)::int from public.goals where owner_id = pg_temp.u(9) and month = '2027-04-01'), 1, 'back in the same month: no second copy');
select pg_temp.as_user(7, format('select public.deactivate_member(%L, %L, %L)::text', pg_temp.s(), pg_temp.u(9), 'Asked for a long break.'));
select pg_temp.at('2027-06-05 09:00+00');
select pg_temp.as_user(7, format('select public.reactivate_member(%L, %L)::text', pg_temp.s(), pg_temp.u(9)));
select is(pg_temp.goals(9, '2027-06-01') || ' / ' || pg_temp.goals(9, '2027-05-01') || ' / ' || pg_temp.asked(9, '2027-06-06'), 'Nine / none / 1', 'two months away: the last goals they had');
select is(pg_temp.told(9, 'month-plan:%'), null, 'and no message about planning a month they were away for');
select pg_temp.at('2027-04-01 11:30+00');

-- ---- 430000: two pages count two ----------------------------------------------------------
-- The migration's own statement, run on goals made before it: this month's change, last month's and other units don't.
select pg_temp.goal(6, '2027-04-01', 'Glasses', 'glasses');
update public.tasks t set amount = 2
  from public.goals g
 where g.id = t.goal_id and t.amount = 1 and t.title = 'Read 2 pages of Qur''an' and lower(btrim(g.target_unit)) = 'pages'
   and g.month >= date_trunc('month', private.rules_now() at time zone private.member_time_zone(g.space_id, g.owner_id))::date;
select is((select string_agg(x.title || ' ' || to_char(x.month, 'Mon') || ' ' || t.amount, ', ' order by x.title, x.month) from public.tasks t
            join public.goals x on x.id = t.goal_id where x.owner_id in (pg_temp.u(1), pg_temp.u(6))),
  'Glasses Apr 1, One Mar 1, One Apr 2', 'this month''s pages count 2; last month and other goals stay');

-- ---- 440000: a family, then a buddy ----------------------------------------------------------
insert into public.buddy_families (id, space_id, name) values ('2f200000-0000-4000-8000-0000000000f1', pg_temp.s(), 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
values (pg_temp.s(), '2f200000-0000-4000-8000-0000000000f1', pg_temp.u(3), '2027-04-01');
select is(pg_temp.told(3, 'family-ready:%'), null, 'moved in with no admin signed in: nothing is sent');
select pg_temp.as_user(7, format('select public.add_family_member(%L, %L)::text', '2f200000-0000-4000-8000-0000000000f1', pg_temp.u(1)));
select pg_temp.as_user(7, format('select public.add_family_member(%L, %L)::text', '2f200000-0000-4000-8000-0000000000f1', pg_temp.u(2)));
select is(pg_temp.told(1, 'family-ready:%'), 'You''re in the Sabr family | They''re the people you''ll do WMT with. See who they are and say salam.', 'placed in a family: told');
select pg_temp.as_user(7, format('select public.set_buddy_pair(%L, %L, %L)::text', '2f200000-0000-4000-8000-0000000000f1', pg_temp.u(1), pg_temp.u(2)));
select is(pg_temp.told(1, 'buddy-ready:%'), 'Bilqis is your buddy | You look out for each other: when one of you misses a day, the other sends a voice note.', 'paired: told who');
select is(split_part(pg_temp.told(2, 'buddy-ready:%'), ' |', 1), 'Amina is your buddy', 'and so is the other');

-- ---- 450000: reminders that are true --------------------------------------------------------
select pg_temp.at('2027-04-02 05:00+00');
select pg_temp.job();
select is(pg_temp.told(4, 'morning:2027-04-02'), 'Your day is ready | 1 action today. First up: Read 2 pages of Qur''an.', 'nothing overdue: the usual morning');
insert into public.miss_items (id, space_id, owner_id, member_id, day, kind, due_at, min_seconds, status)
values ('2f200000-0000-4000-8000-0000000000d1', pg_temp.s(), pg_temp.u(1), pg_temp.u(1), '2027-04-02', 'reflection_note', '2027-04-03 08:00+00', 300, 'open'),
       ('2f200000-0000-4000-8000-0000000000d2', pg_temp.s(), pg_temp.u(1), pg_temp.u(2), '2027-04-02', 'buddy_note', '2027-04-03 08:00+00', 120, 'open');
insert into public.miss_items (id, space_id, owner_id, member_id, day, kind, due_at, amount_kobo, status)
values ('2f200000-0000-4000-8000-0000000000d3', pg_temp.s(), pg_temp.u(1), pg_temp.u(1), '2027-04-02', 'donation', '2027-04-04 22:00+00', 500000, 'open');
select pg_temp.at('2027-04-03 19:05+00'); select pg_temp.job();
select is(pg_temp.told(1, 'paused:2027-04-03'), 'Ticking is paused | Your voice note for Fri 2 Apr is overdue. Record it to tick again. 1 more thing is overdue too.', '8pm, something overdue: what it is, not how many are left');
select pg_temp.at('2027-04-03 21:20+00'); select pg_temp.job();
select is(pg_temp.told(1, 'lastcall:%'), null, 'no "One hour to the lock" when they can''t tick');
select isnt(pg_temp.told(4, 'lastcall:%'), null, 'someone who can tick still gets it');
select pg_temp.at('2027-04-04 05:00+00'); select pg_temp.job();
select is(pg_temp.told(1, 'morning:2027-04-04'), 'Ticking is still paused | Your voice note for Fri 2 Apr is overdue. Record it to tick again. 1 more thing is overdue too.', 'the morning says so too');
select pg_temp.at('2027-04-04 16:30+00'); select pg_temp.job();
select is(pg_temp.told(1, 'item:%d3:6h'), 'Donation proof due soon | Upload the proof by 11pm Sun.', 'and the donation notice doesn''t warn of a pause already on');

insert into public.member_plans (id, space_id, name, amount_kobo, currency) values ('2f200000-0000-4000-8000-0000000000c1', pg_temp.s(), 'Monthly', 500000, 'NGN') on conflict do nothing;
delete from public.subscriptions where space_id = pg_temp.s() and user_id = pg_temp.u(6);
insert into public.subscriptions (id, space_id, user_id, plan_id, status, trial_ends_at)
values ('2f200000-0000-4000-8000-0000000000b1', pg_temp.s(), pg_temp.u(6), (select id from public.member_plans where space_id = pg_temp.s() limit 1), 'trialing', '2027-04-14 22:00+00');
select pg_temp.at('2027-04-12 07:10+00'); select private.trial_payments();
select is(pg_temp.told(6, 'trial-pay:%'), null, 'day 8, 8am: not yet');
select pg_temp.at('2027-04-12 08:10+00'); select private.trial_payments();
select is(split_part(pg_temp.told(6, 'trial-pay:%'), ' |', 1), 'Your free days end Wednesday 14 April', '9am: told (the plan here sets no number of days)');
select pg_temp.at('2027-04-14 22:10+00'); select private.trial_payments();
select is(pg_temp.told(6, 'trial-ended:%'), 'Your free days have ended | To stay with us, pay ₦5,000 from Membership by 11pm on Monday 19 April and keep ticking.', 'ended: by when to pay');
select pg_temp.at('2027-04-18 21:10+00'); select private.trial_payments();
select is(pg_temp.told(6, 'grace-last:%'), null, 'the evening before the last day: nothing yet');
select pg_temp.at('2027-04-19 08:10+00'); select private.trial_payments(); select private.trial_payments();
select is(pg_temp.told(6, 'grace-last:%'), 'Last day to pay | Pay ₦5,000 on your Membership page by 11pm today. If not, ticking pauses from tomorrow, and each day until you pay is missed.', 'the last morning: once');
select pg_temp.at('2027-04-20 05:00+00');
select is((select line || ' ' || url from private.paused_line(pg_temp.s(), pg_temp.u(6), private.rules_now())), 'Pay ₦5,000 on your Membership page to tick again. /you/membership', 'paused for the fee: says to pay');

select * from finish();
rollback;
