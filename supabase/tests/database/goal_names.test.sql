-- GOAL-NAMES (Muheez, 22 Dec): "(moved from old app)" is in no goal name from the move on, and a goal kept from before
-- loses it. 34_migration_run checks the move itself. Made-up member; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(5);

insert into auth.users (id, email) values ('7b2f0000-0000-4000-8000-0000000000e1', 'goal-names-1@example.test');
update public.profiles set time_zone = 'Africa/Lagos' where id = '7b2f0000-0000-4000-8000-0000000000e1';
insert into public.spaces (id, slug, name) values ('7b2f0000-0000-4000-8000-0000000000a1', 'goal-names', 'GOAL-NAMES, disposable');
insert into public.space_settings (space_id) values ('7b2f0000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id, created_at) values
  ('7b2f0000-0000-4000-8000-0000000000a1', '7b2f0000-0000-4000-8000-0000000000e1', '2026-12-01 12:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('7b2f0000-0000-4000-8000-0000000000b1', '7b2f0000-0000-4000-8000-0000000000a1', '7b2f0000-0000-4000-8000-0000000000e1',
   '2026-12-01', 'faith', 'Faith (moved from old app)', 31, 'actions'),
  ('7b2f0000-0000-4000-8000-0000000000b2', '7b2f0000-0000-4000-8000-0000000000a1', '7b2f0000-0000-4000-8000-0000000000e1',
   '2026-12-01', 'health', 'My notes (moved from old app)', 31, 'pages');
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from) values
  ('7b2f0000-0000-4000-8000-0000000000a1', '7b2f0000-0000-4000-8000-0000000000e1', '7b2f0000-0000-4000-8000-0000000000b1', 'Read 2 pages', '2026-12-01');

-- 31 December, 1 pm in Lagos: next month's plan is open.
select set_config('wmt.test_now', '2026-12-31 12:00+00', true);
select set_config('request.jwt.claims', '{"sub":"7b2f0000-0000-4000-8000-0000000000e1","role":"authenticated"}', true);
set local role authenticated;
select lives_ok($$ select public.confirm_month_plan('7b2f0000-0000-4000-8000-0000000000a1', '2027-01-01',
  '[{"goal_id":"7b2f0000-0000-4000-8000-0000000000b1","decision":"keep"},{"goal_id":"7b2f0000-0000-4000-8000-0000000000b2","decision":"change"}]') $$,
  'GOAL-NAMES: both goals go into January');
reset role;
select is((select title from public.goals where kept_from = '7b2f0000-0000-4000-8000-0000000000b1'), 'Faith',
  'GOAL-NAMES: January''s goal is named "Faith"');
select is((select count(*)::int from public.tasks t join public.goals g on g.id = t.goal_id
            where g.kept_from = '7b2f0000-0000-4000-8000-0000000000b1' and t.title = 'Read 2 pages'), 1, 'GOAL-NAMES: with its action');
select is((select title from public.goals where kept_from = '7b2f0000-0000-4000-8000-0000000000b2'), 'My notes (moved from old app)',
  'GOAL-NAMES: a name the member wrote is left as they wrote it');
select is((select title from public.goals where id = '7b2f0000-0000-4000-8000-0000000000b1'), 'Faith (moved from old app)',
  'GOAL-NAMES: December''s goal isn''t touched');
select * from finish();
rollback;
