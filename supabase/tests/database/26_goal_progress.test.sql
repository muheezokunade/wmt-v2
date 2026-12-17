-- D-15 follow-up: my_goal_progress(), the Goals tab's rings. Each ticked action counts 1 toward its
-- goal, at once; unticks and other months don't count; an edited action's old version still
-- counts; only the member's own goals; outsiders are refused.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(6);

select set_config('wmt.test_now', '2027-03-10 08:00+00', true);
insert into auth.users (id, email) values
  ('d1500000-0000-4000-8000-0000000000e1', 'd15-u1@example.test'),
  ('d1500000-0000-4000-8000-0000000000e2', 'd15-u2@example.test'),
  ('d1500000-0000-4000-8000-0000000000e3', 'd15-u3@example.test');
insert into public.spaces (id, slug, name) values ('d1500000-0000-4000-8000-0000000000a1', 'd15-goals', 'Goals');
insert into public.space_settings (space_id) values ('d1500000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id) values
  ('d1500000-0000-4000-8000-0000000000a1', 'd1500000-0000-4000-8000-0000000000e1'),
  ('d1500000-0000-4000-8000-0000000000a1', 'd1500000-0000-4000-8000-0000000000e2');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('d1500000-0000-4000-8000-0000000000b1', 'd1500000-0000-4000-8000-0000000000a1', 'd1500000-0000-4000-8000-0000000000e1',
   '2027-03-01', 'health', 'Walk every day', 25, 'days walked'),
  ('d1500000-0000-4000-8000-0000000000b2', 'd1500000-0000-4000-8000-0000000000a1', 'd1500000-0000-4000-8000-0000000000e1',
   '2027-03-01', 'learning', 'Read', 30, 'sessions'),
  ('d1500000-0000-4000-8000-0000000000b3', 'd1500000-0000-4000-8000-0000000000a1', 'd1500000-0000-4000-8000-0000000000e2',
   '2027-03-01', 'health', 'Walk', 20, 'walks');
-- Walk: an old version (to the 5th) and the current one; Read: one action. u2: one action.
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from, effective_to) values
  ('d1500000-0000-4000-8000-0000000000c1', 'd1500000-0000-4000-8000-0000000000a1', 'd1500000-0000-4000-8000-0000000000e1',
   'd1500000-0000-4000-8000-0000000000b1', 'Walk 10 minutes', false, '2027-03-01', '2027-03-05'),
  ('d1500000-0000-4000-8000-0000000000c2', 'd1500000-0000-4000-8000-0000000000a1', 'd1500000-0000-4000-8000-0000000000e1',
   'd1500000-0000-4000-8000-0000000000b1', 'Walk 20 minutes', false, '2027-03-06', null),
  ('d1500000-0000-4000-8000-0000000000c3', 'd1500000-0000-4000-8000-0000000000a1', 'd1500000-0000-4000-8000-0000000000e1',
   'd1500000-0000-4000-8000-0000000000b2', 'Read 10 pages', false, '2027-03-01', null),
  ('d1500000-0000-4000-8000-0000000000c4', 'd1500000-0000-4000-8000-0000000000a1', 'd1500000-0000-4000-8000-0000000000e2',
   'd1500000-0000-4000-8000-0000000000b3', 'Walk', false, '2027-03-01', null);
alter table public.task_days disable trigger task_days_lock;   -- AUD-01: history is seeded, not ticked
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select 'd1500000-0000-4000-8000-0000000000a1', t::uuid, o::uuid, d::date, done, now(), gen_random_uuid()
  from (values
    ('d1500000-0000-4000-8000-0000000000c1', 'd1500000-0000-4000-8000-0000000000e1', '2027-03-02', true),
    ('d1500000-0000-4000-8000-0000000000c1', 'd1500000-0000-4000-8000-0000000000e1', '2027-03-03', true),
    ('d1500000-0000-4000-8000-0000000000c2', 'd1500000-0000-4000-8000-0000000000e1', '2027-03-07', true),
    ('d1500000-0000-4000-8000-0000000000c2', 'd1500000-0000-4000-8000-0000000000e1', '2027-03-08', false),  -- unticked
    ('d1500000-0000-4000-8000-0000000000c2', 'd1500000-0000-4000-8000-0000000000e1', '2027-03-10', true),   -- today, open
    ('d1500000-0000-4000-8000-0000000000c3', 'd1500000-0000-4000-8000-0000000000e1', '2027-02-28', true),   -- another month
    ('d1500000-0000-4000-8000-0000000000c4', 'd1500000-0000-4000-8000-0000000000e2', '2027-03-02', true)
  ) v (t, o, d, done);
alter table public.task_days enable trigger task_days_lock;

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

select pg_temp.act_as('d1500000-0000-4000-8000-0000000000e1');
select is((select ticks from public.my_goal_progress('d1500000-0000-4000-8000-0000000000a1', '2027-03-01')
            where goal_id = 'd1500000-0000-4000-8000-0000000000b1'), 4,
  'every ticked action counts, today''s open tick and the old version included, not the untick');
select is((select ticks from public.my_goal_progress('d1500000-0000-4000-8000-0000000000a1', '2027-03-01')
            where goal_id = 'd1500000-0000-4000-8000-0000000000b2'), 0, 'a tick in another month doesn''t count');
select is((select count(*)::int from public.my_goal_progress('d1500000-0000-4000-8000-0000000000a1', '2027-03-15')), 2,
  'only her own goals, for the month of the date given');

select pg_temp.act_as('d1500000-0000-4000-8000-0000000000e2');
select is((select ticks from public.my_goal_progress('d1500000-0000-4000-8000-0000000000a1', '2027-03-01')), 1, 'another member sees only hers');

select pg_temp.act_as('d1500000-0000-4000-8000-0000000000e3');
select throws_ok($$ select * from public.my_goal_progress('d1500000-0000-4000-8000-0000000000a1', '2027-03-01') $$, '42501', 'not_allowed',
  'someone outside the Space can''t read it');
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok($$ select * from public.my_goal_progress('d1500000-0000-4000-8000-0000000000a1', '2027-03-01') $$, '42501', 'not_signed_in',
  'nor can anyone signed out');

select * from finish();
rollback;
