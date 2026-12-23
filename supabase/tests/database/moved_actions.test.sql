-- MOVED-ACTIONS (Reviewer, #27, 23 Dec): the move gave a moved member's December actions an end date of 31 December.
-- The app now shows them (src/lib/goals.ts monthActions). This checks that nothing she can do from Goals or Edit goal
-- in December can drop, end or double one of them, and that Plan the month still carries them into January.
-- A made-up sister in Lagos, moved on 15 December with three actions; the first is marked for excused days.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(16);

insert into auth.users (id, email) values ('7b2e0000-0000-4000-8000-0000000001e1', 'moved-actions-1@example.test');
update public.profiles set gender = 'sister', time_zone = 'Africa/Lagos' where id = '7b2e0000-0000-4000-8000-0000000001e1';
insert into public.spaces (id, slug, name) values ('7b2e0000-0000-4000-8000-0000000001a1', 'moved-actions', 'MOVED-ACTIONS, disposable');
insert into public.space_settings (space_id, miss_reflection_note, miss_buddy_note, blocked_day_is_missed)
values ('7b2e0000-0000-4000-8000-0000000001a1', false, false, false);
insert into public.memberships (space_id, user_id, created_at) values
  ('7b2e0000-0000-4000-8000-0000000001a1', '7b2e0000-0000-4000-8000-0000000001e1', '2026-12-15 08:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('7b2e0000-0000-4000-8000-0000000001b1', '7b2e0000-0000-4000-8000-0000000001a1', '7b2e0000-0000-4000-8000-0000000001e1',
   '2026-12-01', 'faith', 'Closer to the Quran', 29, 'actions');
insert into public.tasks (id, space_id, owner_id, goal_id, title, schedule, anchor, must, excused, effective_from, effective_to) values
  ('7b2e0000-0000-4000-8000-0000000001c1', '7b2e0000-0000-4000-8000-0000000001a1', '7b2e0000-0000-4000-8000-0000000001e1',
   '7b2e0000-0000-4000-8000-0000000001b1', 'Recite', 'daily', 'after_fajr', true, true, '2026-12-15', '2026-12-31'),
  ('7b2e0000-0000-4000-8000-0000000001c2', '7b2e0000-0000-4000-8000-0000000001a1', '7b2e0000-0000-4000-8000-0000000001e1',
   '7b2e0000-0000-4000-8000-0000000001b1', 'Listen', 'daily', 'any_time', false, false, '2026-12-15', '2026-12-31'),
  ('7b2e0000-0000-4000-8000-0000000001c3', '7b2e0000-0000-4000-8000-0000000001a1', '7b2e0000-0000-4000-8000-0000000001e1',
   '7b2e0000-0000-4000-8000-0000000001b1', 'Dhikr', 'daily', 'evening', false, false, '2026-12-15', '2026-12-31');

create function pg_temp.act() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"sub":"7b2e0000-0000-4000-8000-0000000001e1","role":"authenticated"}', true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
-- What Goals and Edit goal show for a goal (the same rule as monthActions in src/lib/goals.ts): each series' newest
-- version with no end date, or ending on the month's last day or later.
create function pg_temp.shown(p_goal uuid) returns text language sql as $$
  select string_agg(title, ', ' order by title) from (
    select distinct on (t.series_id) t.title
      from public.tasks t join public.goals g on g.id = t.goal_id
     where t.goal_id = p_goal
       and (t.effective_to is null or t.effective_to >= (g.month + interval '1 month - 1 day')::date)
     order by t.series_id, t.effective_from desc) s $$;
create temp table ids (goal uuid);
grant all on ids to authenticated;

select is(pg_temp.shown('7b2e0000-0000-4000-8000-0000000001b1'), 'Dhikr, Listen, Recite',
  'MOVED-1: Goals and Edit goal show her three moved actions');

-- 23 December, 1 pm in Lagos: outside the month-end window -------------------------------------------------
select pg_temp.at('2026-12-23 12:00+00');
select pg_temp.act();
select throws_ok($$ select public.save_goal(jsonb_build_object('id', '7b2e0000-0000-4000-8000-0000000001b1',
  'space_id', '7b2e0000-0000-4000-8000-0000000001a1', 'month', '2026-12-01', 'pillar', 'faith', 'title', 'Closer to the Quran',
  'target_value', 29, 'target_unit', 'actions', 'actions', jsonb_build_array(jsonb_build_object('title', 'Read a page')))) $$,
  'P0001', 'edit_window_closed', 'MOVED-2: saving the whole goal waits for the window, so Edit goal can''t end an action in December');
select throws_ok($$ select public.add_goal_actions('7b2e0000-0000-4000-8000-0000000001b1', '[{"title":"listen "}]') $$,
  'P0001', 'already_there', 'MOVED-3: adding an action she already has (a moved one) is refused, not doubled');
select lives_ok($$ select public.add_goal_actions('7b2e0000-0000-4000-8000-0000000001b1', '[{"title":"Read a page"}]') $$,
  'MOVED-4: a new action is added');
select lives_ok($$ select public.set_action_target('7b2e0000-0000-4000-8000-0000000001c2', '10 mins') $$,
  'MOVED-5: she sets how much each day on a moved action');
reset role;

select is(pg_temp.shown('7b2e0000-0000-4000-8000-0000000001b1'), 'Dhikr, Listen, Read a page, Recite',
  'MOVED-6: the goal shows the three moved actions and the new one, each once');
select is((select count(*)::int from public.tasks where goal_id = '7b2e0000-0000-4000-8000-0000000001b1'), 4,
  'MOVED-7: no action was doubled');
select is((select array_agg(effective_to order by title) from public.tasks
            where id in ('7b2e0000-0000-4000-8000-0000000001c1', '7b2e0000-0000-4000-8000-0000000001c2', '7b2e0000-0000-4000-8000-0000000001c3')),
  array['2026-12-31', '2026-12-31', '2026-12-31']::date[], 'MOVED-8: the moved actions still end on 31 December');
select is((select target from public.tasks where id = '7b2e0000-0000-4000-8000-0000000001c2'), '10 mins',
  'MOVED-9: the daily amount was saved on the moved action itself');
select is((select effective_from from public.tasks where title = 'Read a page'), '2026-12-24'::date,
  'MOVED-10: the new action starts the next day');
select is((select excused from public.tasks where id = '7b2e0000-0000-4000-8000-0000000001c1'), true,
  'MOVED-11: "Recite" is still marked for excused days');

-- What my_excused_actions() says: since 20270222360000 it lists a marked action that runs to the month's end.
select pg_temp.act();
select is((select array_agg(x) from public.my_excused_actions() x), array['7b2e0000-0000-4000-8000-0000000001c1']::uuid[],
  'MOVED-12: my_excused_actions() lists the moved "Recite", so her goal editor shows its mark');
reset role;

-- 31 December, 1 pm in Lagos: the window for January. Plan the month: Keep ---------------------------------
select pg_temp.at('2026-12-31 12:00+00');
select pg_temp.act();
select lives_ok($$ insert into ids select (public.confirm_month_plan('7b2e0000-0000-4000-8000-0000000001a1', '2027-01-01',
  '[{"goal_id":"7b2e0000-0000-4000-8000-0000000001b1","decision":"keep"}]') ->> '7b2e0000-0000-4000-8000-0000000001b1')::uuid $$,
  'MOVED-13: she keeps the goal for January');
reset role;
select is(pg_temp.shown((select goal from ids)), 'Dhikr, Listen, Read a page, Recite',
  'MOVED-14: January''s goal has all four actions, each once');
select is((select count(*)::int from public.tasks where goal_id = (select goal from ids) and effective_to is null), 4,
  'MOVED-15: with no end date');
select is((select excused from public.tasks where goal_id = (select goal from ids) and title = 'Recite'), true,
  'MOVED-16: and "Recite" keeps its excused-days mark in January');

select * from finish();
rollback;
