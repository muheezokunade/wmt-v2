-- 20270222360000 (MOVED-ACTIONS follow-up, Reviewer, #27, 23 Dec): my_excused_actions() lists a sister's marked
-- actions that run to their goal month's last day or later, as Goals and Edit goal show them, and nothing else:
-- not one replaced or deleted mid-month, not one she didn't mark, not another member's.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(7);

insert into auth.users (id, email) values
  ('7b2e0000-0000-4000-8000-0000000002e1', 'excused-moved-1@example.test'),
  ('7b2e0000-0000-4000-8000-0000000002e2', 'excused-moved-2@example.test');
update public.profiles set gender = 'sister', time_zone = 'Africa/Lagos'
 where id in ('7b2e0000-0000-4000-8000-0000000002e1', '7b2e0000-0000-4000-8000-0000000002e2');
insert into public.spaces (id, slug, name) values ('7b2e0000-0000-4000-8000-0000000002a1', 'excused-moved', 'EXCUSED-MOVED, disposable');
insert into public.memberships (space_id, user_id, created_at) values
  ('7b2e0000-0000-4000-8000-0000000002a1', '7b2e0000-0000-4000-8000-0000000002e1', '2026-12-15 08:00+00'),
  ('7b2e0000-0000-4000-8000-0000000002a1', '7b2e0000-0000-4000-8000-0000000002e2', '2026-12-15 08:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('7b2e0000-0000-4000-8000-0000000002b1', '7b2e0000-0000-4000-8000-0000000002a1', '7b2e0000-0000-4000-8000-0000000002e1',
   '2026-12-01', 'faith', 'Closer to the Quran', 29, 'actions'),
  ('7b2e0000-0000-4000-8000-0000000002b2', '7b2e0000-0000-4000-8000-0000000002a1', '7b2e0000-0000-4000-8000-0000000002e2',
   '2026-12-01', 'faith', 'Her own goal', 29, 'actions');
-- c1 moved, marked; c2 moved, not marked; c3 open (no end date), marked; c4 ended mid-month, marked;
-- c5 another sister's moved action, marked.
insert into public.tasks (id, space_id, owner_id, goal_id, title, schedule, anchor, excused, effective_from, effective_to) values
  ('7b2e0000-0000-4000-8000-0000000002c1', '7b2e0000-0000-4000-8000-0000000002a1', '7b2e0000-0000-4000-8000-0000000002e1',
   '7b2e0000-0000-4000-8000-0000000002b1', 'Recite', 'daily', 'after_fajr', true, '2026-12-15', '2026-12-31'),
  ('7b2e0000-0000-4000-8000-0000000002c2', '7b2e0000-0000-4000-8000-0000000002a1', '7b2e0000-0000-4000-8000-0000000002e1',
   '7b2e0000-0000-4000-8000-0000000002b1', 'Listen', 'daily', 'any_time', false, '2026-12-15', '2026-12-31'),
  ('7b2e0000-0000-4000-8000-0000000002c3', '7b2e0000-0000-4000-8000-0000000002a1', '7b2e0000-0000-4000-8000-0000000002e1',
   '7b2e0000-0000-4000-8000-0000000002b1', 'Dhikr', 'daily', 'evening', true, '2026-12-24', null),
  ('7b2e0000-0000-4000-8000-0000000002c4', '7b2e0000-0000-4000-8000-0000000002a1', '7b2e0000-0000-4000-8000-0000000002e1',
   '7b2e0000-0000-4000-8000-0000000002b1', 'Old Dhikr', 'daily', 'evening', true, '2026-12-15', '2026-12-23'),
  ('7b2e0000-0000-4000-8000-0000000002c5', '7b2e0000-0000-4000-8000-0000000002a1', '7b2e0000-0000-4000-8000-0000000002e2',
   '7b2e0000-0000-4000-8000-0000000002b2', 'Hers', 'daily', 'any_time', true, '2026-12-15', '2026-12-31');

create function pg_temp.act(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create temp table got (id uuid);
grant all on got to authenticated;

select pg_temp.act('7b2e0000-0000-4000-8000-0000000002e1');
insert into got select * from public.my_excused_actions();
reset role;

select ok(exists (select 1 from got where id = '7b2e0000-0000-4000-8000-0000000002c1'),
  'EXC-MOVED-1: a marked action that ends on the month''s last day (moved) is listed');
select ok(exists (select 1 from got where id = '7b2e0000-0000-4000-8000-0000000002c3'),
  'EXC-MOVED-2: a marked action with no end date is listed, as before');
select ok(not exists (select 1 from got where id = '7b2e0000-0000-4000-8000-0000000002c2'),
  'EXC-MOVED-3: an action she didn''t mark isn''t');
select ok(not exists (select 1 from got where id = '7b2e0000-0000-4000-8000-0000000002c4'),
  'EXC-MOVED-4: a marked action replaced mid-month isn''t');
select ok(not exists (select 1 from got where id = '7b2e0000-0000-4000-8000-0000000002c5'),
  'EXC-MOVED-5: another sister''s marked action isn''t');
select is((select count(*)::int from got), 2, 'EXC-MOVED-6: two in all');

-- Signed out: refused, as before.
set local role anon;
select throws_ok($$ select * from public.my_excused_actions() $$, '42501', null, 'EXC-MOVED-7: someone signed out can''t call it');
reset role;

select * from finish();
rollback;
