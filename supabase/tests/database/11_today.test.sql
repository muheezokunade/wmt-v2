-- D-02: my_day(), the Today screen's one read. The member's open day, actions and ticks, lock
-- time, stats, the family's progress (every member's %, FAMILY-PCT) and when a month needs planning.
-- u1 is in Lagos; u2 (her buddy, consented) and u3 (not consented) share her family; u4 is in no
-- Space. Every check looks only at this test's own members (F-09 restore test).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(14);

insert into auth.users (id, email) values
  ('d2000000-0000-4000-8000-0000000000e1', 'd2-u1@example.test'),
  ('d2000000-0000-4000-8000-0000000000e2', 'd2-u2@example.test'),
  ('d2000000-0000-4000-8000-0000000000e3', 'd2-u3@example.test'),
  ('d2000000-0000-4000-8000-0000000000e4', 'd2-u4@example.test');
update public.profiles set gender = 'sister', first_name = 'Amina'   where id = 'd2000000-0000-4000-8000-0000000000e1';
update public.profiles set gender = 'sister', first_name = 'Halimah', family_visibility_at = now()
 where id = 'd2000000-0000-4000-8000-0000000000e2';
update public.profiles set gender = 'brother', first_name = 'Yusuf'  where id = 'd2000000-0000-4000-8000-0000000000e3';

insert into public.spaces (id, slug, name) values ('d2000000-0000-4000-8000-0000000000a1', 'd2-today', 'Today');
insert into public.space_settings (space_id) values ('d2000000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id) values
  ('d2000000-0000-4000-8000-0000000000a1', 'd2000000-0000-4000-8000-0000000000e1'),
  ('d2000000-0000-4000-8000-0000000000a1', 'd2000000-0000-4000-8000-0000000000e2'),
  ('d2000000-0000-4000-8000-0000000000a1', 'd2000000-0000-4000-8000-0000000000e3');
update public.memberships set family_visibility_at = now()   -- A-02: Halimah's consent is per Space
 where user_id = 'd2000000-0000-4000-8000-0000000000e2';
insert into public.buddy_families (id, space_id, name) values
  ('d2000000-0000-4000-8000-0000000000f1', 'd2000000-0000-4000-8000-0000000000a1', 'Ihsan');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select 'd2000000-0000-4000-8000-0000000000a1', 'd2000000-0000-4000-8000-0000000000f1', u, '2027-03-01'
  from unnest(array['d2000000-0000-4000-8000-0000000000e1', 'd2000000-0000-4000-8000-0000000000e2',
                    'd2000000-0000-4000-8000-0000000000e3']::uuid[]) u;
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('d2000000-0000-4000-8000-0000000000a1', 'd2000000-0000-4000-8000-0000000000f1',
   'd2000000-0000-4000-8000-0000000000e1', 'd2000000-0000-4000-8000-0000000000e2', 'buddy', '2027-03-01');

-- u1: three actions; u2 and u3: one each. All from the 10th.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('d2000000-0000-4000-8000-0000000000b' || n)::uuid, 'd2000000-0000-4000-8000-0000000000a1',
       ('d2000000-0000-4000-8000-0000000000e' || n)::uuid, '2027-03-01', 'faith', 'Salah', 150, 'prayers'
  from generate_series(1, 3) n;
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from) values
  ('d2000000-0000-4000-8000-0000000000c1', 'd2000000-0000-4000-8000-0000000000a1', 'd2000000-0000-4000-8000-0000000000e1',
   'd2000000-0000-4000-8000-0000000000b1', 'Pray Fajr on time', true, '2027-03-10'),
  ('d2000000-0000-4000-8000-0000000000c2', 'd2000000-0000-4000-8000-0000000000a1', 'd2000000-0000-4000-8000-0000000000e1',
   'd2000000-0000-4000-8000-0000000000b1', 'Read 2 pages', false, '2027-03-10'),
  ('d2000000-0000-4000-8000-0000000000c3', 'd2000000-0000-4000-8000-0000000000a1', 'd2000000-0000-4000-8000-0000000000e1',
   'd2000000-0000-4000-8000-0000000000b1', 'Walk', false, '2027-03-10'),
  ('d2000000-0000-4000-8000-0000000000d2', 'd2000000-0000-4000-8000-0000000000a1', 'd2000000-0000-4000-8000-0000000000e2',
   'd2000000-0000-4000-8000-0000000000b2', 'Walk', false, '2027-03-10'),
  ('d2000000-0000-4000-8000-0000000000d3', 'd2000000-0000-4000-8000-0000000000a1', 'd2000000-0000-4000-8000-0000000000e3',
   'd2000000-0000-4000-8000-0000000000b3', 'Walk', false, '2027-03-10');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.member(p_day jsonb, p_user text) returns jsonb language sql as $$
  select m from jsonb_array_elements(p_day -> 'family' -> 'members') m where m ->> 'user_id' = p_user
$$;

-- u2 and u3 each tick their one action on the 10th.
select pg_temp.at('2027-03-10 08:00+00');
select pg_temp.act_as('d2000000-0000-4000-8000-0000000000e2');
select public.set_task_done('d2000000-0000-4000-8000-0000000000d2', '2027-03-10', true, gen_random_uuid());
select pg_temp.act_as('d2000000-0000-4000-8000-0000000000e3');
select public.set_task_done('d2000000-0000-4000-8000-0000000000d3', '2027-03-10', true, gen_random_uuid());

-- u1's morning ------------------------------------------------------------------------------------
select pg_temp.act_as('d2000000-0000-4000-8000-0000000000e1');
select is(public.my_day('d2000000-0000-4000-8000-0000000000a1') ->> 'day', '2027-03-10', 'the open day is her own date');
select is((public.my_day('d2000000-0000-4000-8000-0000000000a1') ->> 'lock_at')::timestamptz, '2027-03-10 22:00+00'::timestamptz,
  'it locks at 23:00 her time');
select is(jsonb_array_length(public.my_day('d2000000-0000-4000-8000-0000000000a1') -> 'tasks'), 3, 'with her three actions');
select is((select count(*)::int from jsonb_array_elements(public.my_day('d2000000-0000-4000-8000-0000000000a1') -> 'tasks') t
            where (t ->> 'done')::boolean), 0, 'none done yet');
select public.set_task_done('d2000000-0000-4000-8000-0000000000c1', '2027-03-10', true, gen_random_uuid());
select is((select count(*)::int from jsonb_array_elements(public.my_day('d2000000-0000-4000-8000-0000000000a1') -> 'tasks') t
            where (t ->> 'done')::boolean), 1, 'a tick shows at once');
select is((select t ->> 'must' from jsonb_array_elements(public.my_day('d2000000-0000-4000-8000-0000000000a1') -> 'tasks') t
            where t ->> 'id' = 'd2000000-0000-4000-8000-0000000000c1'), 'true', 'MUST actions are marked');
select is(public.my_day('d2000000-0000-4000-8000-0000000000a1') -> 'family' ->> 'name', 'Ihsan', 'her family');
select is(pg_temp.member(public.my_day('d2000000-0000-4000-8000-0000000000a1'), 'd2000000-0000-4000-8000-0000000000e1') ->> 'pct', '33',
  'her own progress (1 of 3)');
select results_eq(
  $$ select m ->> 'pct', m ->> 'buddy' from pg_temp.member(public.my_day('d2000000-0000-4000-8000-0000000000a1'), 'd2000000-0000-4000-8000-0000000000e2') m $$,
  $$ values ('100', 'true') $$, 'her buddy, who consented: 100%, marked as her buddy');
select is(pg_temp.member(public.my_day('d2000000-0000-4000-8000-0000000000a1'), 'd2000000-0000-4000-8000-0000000000e3') ->> 'pct', '100',
  'FAMILY-PCT: a family member who hasn''t consented still shows their % (Muheez, 20 Dec; was hidden under DEC-15)');
select is(public.my_day('d2000000-0000-4000-8000-0000000000a1') ->> 'plan_month', null, 'mid-month there is nothing to plan');

-- The month-end window: plan April -----------------------------------------------------------
select pg_temp.at('2027-03-31 11:30+00');   -- 12:30 on the 31st in Lagos
select is(public.my_day('d2000000-0000-4000-8000-0000000000a1') ->> 'plan_month', '2027-04-01',
  'from noon on the last day, next month needs planning');

-- Who may read ---------------------------------------------------------------------------------
select pg_temp.act_as('d2000000-0000-4000-8000-0000000000e4');
select throws_ok($$ select public.my_day('d2000000-0000-4000-8000-0000000000a1') $$, '42501', 'not_allowed',
  'someone outside the Space can''t read it');
reset role;
select set_config('request.jwt.claims', '', true);
select throws_ok($$ select public.my_day('d2000000-0000-4000-8000-0000000000a1') $$, '42501', 'not_signed_in',
  'nor can anyone signed out');

select * from finish();
rollback;
