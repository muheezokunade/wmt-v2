-- FAMILY-PCT (Muheez, #27, 20 Dec): the family always sees each member's day % and quiet days, consent
-- or not; goals and actions stay behind consent (DEC-15). Amina (a) consented; Chinedu (c) didn't, has
-- two actions and ticked one today. Xavier (x) is in another family. Dami (d) left the Space.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(10);

select set_config('wmt.test_now', '2027-03-10 12:00+00', true);
insert into auth.users (id, email)
select ('f9c00000-0000-4000-8000-0000000000e' || n)::uuid, 'fpct-' || n || '@example.test' from generate_series(1, 4) n;
-- e1 Amina, e2 Chinedu, e3 Xavier, e4 Dami
update public.profiles set first_name = 'Amina', gender = 'sister', family_visibility_at = now() where id = 'f9c00000-0000-4000-8000-0000000000e1';
update public.profiles set first_name = 'Chinedu', gender = 'brother' where id = 'f9c00000-0000-4000-8000-0000000000e2';
update public.profiles set first_name = 'Xavier', gender = 'brother' where id = 'f9c00000-0000-4000-8000-0000000000e3';
update public.profiles set first_name = 'Dami', gender = 'brother' where id = 'f9c00000-0000-4000-8000-0000000000e4';
insert into public.spaces (id, slug, name) values ('f9c00000-0000-4000-8000-0000000000a1', 'fpct', 'Family %');
insert into public.space_settings (space_id) values ('f9c00000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id)
select 'f9c00000-0000-4000-8000-0000000000a1', ('f9c00000-0000-4000-8000-0000000000e' || n)::uuid from generate_series(1, 4) n;
update public.memberships set family_visibility_at = now() where user_id = 'f9c00000-0000-4000-8000-0000000000e1';
insert into public.buddy_families (id, space_id, name) values
  ('f9c00000-0000-4000-8000-0000000000f1', 'f9c00000-0000-4000-8000-0000000000a1', 'Ihsan'),
  ('f9c00000-0000-4000-8000-0000000000f2', 'f9c00000-0000-4000-8000-0000000000a1', 'Falah');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values
  ('f9c00000-0000-4000-8000-0000000000a1', 'f9c00000-0000-4000-8000-0000000000f1', 'f9c00000-0000-4000-8000-0000000000e1', '2027-03-01'),
  ('f9c00000-0000-4000-8000-0000000000a1', 'f9c00000-0000-4000-8000-0000000000f1', 'f9c00000-0000-4000-8000-0000000000e2', '2027-03-01'),
  ('f9c00000-0000-4000-8000-0000000000a1', 'f9c00000-0000-4000-8000-0000000000f1', 'f9c00000-0000-4000-8000-0000000000e4', '2027-03-01'),
  ('f9c00000-0000-4000-8000-0000000000a1', 'f9c00000-0000-4000-8000-0000000000f2', 'f9c00000-0000-4000-8000-0000000000e3', '2027-03-01');
-- Chinedu: two actions, one ticked today.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('f9c00000-0000-4000-8000-0000000000b2', 'f9c00000-0000-4000-8000-0000000000a1', 'f9c00000-0000-4000-8000-0000000000e2', '2027-03-01', 'health', 'Walk', 30, 'walks');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  ('f9c00000-0000-4000-8000-0000000000c1', 'f9c00000-0000-4000-8000-0000000000a1', 'f9c00000-0000-4000-8000-0000000000e2',
   'f9c00000-0000-4000-8000-0000000000b2', 'Walk', '2027-03-01'),
  ('f9c00000-0000-4000-8000-0000000000c2', 'f9c00000-0000-4000-8000-0000000000a1', 'f9c00000-0000-4000-8000-0000000000e2',
   'f9c00000-0000-4000-8000-0000000000b2', 'Stretch', '2027-03-01');
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id) values
  ('f9c00000-0000-4000-8000-0000000000a1', 'f9c00000-0000-4000-8000-0000000000c1', 'f9c00000-0000-4000-8000-0000000000e2',
   '2027-03-10', true, '2027-03-10 08:00+00', gen_random_uuid());
-- Dami left the Space.
update public.memberships set status = 'left' where user_id = 'f9c00000-0000-4000-8000-0000000000e4';

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.member(p_doc jsonb, p_user text) returns jsonb language sql as $$
  select m from jsonb_array_elements(p_doc -> 'members') m where m ->> 'user_id' = p_user
$$;

select pg_temp.act_as('f9c00000-0000-4000-8000-0000000000e1');
select is(pg_temp.member(public.my_day('f9c00000-0000-4000-8000-0000000000a1') -> 'family', 'f9c00000-0000-4000-8000-0000000000e2') ->> 'pct', '50',
  'FAMILY-PCT-1: Today shows the % of a family member who hasn''t consented (1 of 2)');
select is(pg_temp.member(public.family_space('f9c00000-0000-4000-8000-0000000000a1'), 'f9c00000-0000-4000-8000-0000000000e2') ->> 'pct', '50',
  'FAMILY-PCT-2: Family space shows the same %');
select isnt(pg_temp.member(public.family_space('f9c00000-0000-4000-8000-0000000000a1'), 'f9c00000-0000-4000-8000-0000000000e2') ->> 'quiet_days', null,
  'FAMILY-PCT-3: and their quiet days, so the family can nudge them');
select is((select count(*)::int from public.tasks where owner_id = 'f9c00000-0000-4000-8000-0000000000e2'), 0,
  'FAMILY-PCT-4: their actions stay private without consent');
select is((select count(*)::int from public.goals where owner_id = 'f9c00000-0000-4000-8000-0000000000e2'), 0,
  'FAMILY-PCT-5: and so do their goals');
select is((select count(*)::int from public.task_days where owner_id = 'f9c00000-0000-4000-8000-0000000000e2'), 0,
  'FAMILY-PCT-6: and their ticks');
select is(public.nudge_family_member('f9c00000-0000-4000-8000-0000000000a1', 'f9c00000-0000-4000-8000-0000000000e2'), 'sent',
  'FAMILY-PCT-7: a member who hasn''t consented can be nudged');
select is(private.family_sees_day('f9c00000-0000-4000-8000-0000000000e4', 'f9c00000-0000-4000-8000-0000000000a1'), false,
  'FAMILY-PCT-8: a member who left the Space isn''t shown');
select pg_temp.act_as('f9c00000-0000-4000-8000-0000000000e3');
select is(pg_temp.member(public.family_space('f9c00000-0000-4000-8000-0000000000a1'), 'f9c00000-0000-4000-8000-0000000000e2'), null,
  'FAMILY-PCT-9: another family sees nothing of them');
select is(private.family_sees_day('f9c00000-0000-4000-8000-0000000000e2', 'f9c00000-0000-4000-8000-0000000000a1'), false,
  'FAMILY-PCT-10: and may not see their day');
reset role;

select * from finish();
rollback;
