-- A-02 (#332): Buddy Family visibility stays inside the Space the family belongs to, and family
-- consent belongs to one membership. The audit's case: U1 is a member of Spaces A and B; U2 is only
-- in A, in U1's family there. U2 must not read U1's goal, actions, days or journal in Space B.
-- U3 is in Space B, in U1's family there; U1 gave consent only in Space A, so U3 sees nothing of U1.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(16);

-- Spaces A (…a1) and B (…b1). U1 …01 in both, U2 …02 in A, U3 …03 in B.
insert into auth.users (id, email) values
  ('a0200000-0000-4000-8000-000000000001', 'a02-u1@example.test'),
  ('a0200000-0000-4000-8000-000000000002', 'a02-u2@example.test'),
  ('a0200000-0000-4000-8000-000000000003', 'a02-u3@example.test');
insert into public.spaces (id, slug, name) values
  ('a0200000-0000-4000-8000-0000000000a1', 'a02-a', 'A02 A'),
  ('a0200000-0000-4000-8000-0000000000b1', 'a02-b', 'A02 B');
insert into public.memberships (space_id, user_id) values
  ('a0200000-0000-4000-8000-0000000000a1', 'a0200000-0000-4000-8000-000000000001'),
  ('a0200000-0000-4000-8000-0000000000b1', 'a0200000-0000-4000-8000-000000000001'),
  ('a0200000-0000-4000-8000-0000000000a1', 'a0200000-0000-4000-8000-000000000002'),
  ('a0200000-0000-4000-8000-0000000000b1', 'a0200000-0000-4000-8000-000000000003');
-- Families: U1 and U2 in A; U1 and U3 in B.
insert into public.buddy_families (id, space_id, name) values
  ('a0200000-0000-4000-8000-0000000000fa', 'a0200000-0000-4000-8000-0000000000a1', 'A02 family A'),
  ('a0200000-0000-4000-8000-0000000000fb', 'a0200000-0000-4000-8000-0000000000b1', 'A02 family B');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values
  ('a0200000-0000-4000-8000-0000000000a1', 'a0200000-0000-4000-8000-0000000000fa', 'a0200000-0000-4000-8000-000000000001', '2026-01-01'),
  ('a0200000-0000-4000-8000-0000000000a1', 'a0200000-0000-4000-8000-0000000000fa', 'a0200000-0000-4000-8000-000000000002', '2026-01-01'),
  ('a0200000-0000-4000-8000-0000000000b1', 'a0200000-0000-4000-8000-0000000000fb', 'a0200000-0000-4000-8000-000000000001', '2026-01-01'),
  ('a0200000-0000-4000-8000-0000000000b1', 'a0200000-0000-4000-8000-0000000000fb', 'a0200000-0000-4000-8000-000000000003', '2026-01-01');

-- U1's rows in both Spaces (written as the database owner; triggers skipped, the rows only have to exist).
set local session_replication_role = replica;
insert into public.goals (space_id, owner_id, month, pillar, title, target_value, target_unit)
select s, 'a0200000-0000-4000-8000-000000000001', '2026-12-01', 'faith', 'A02 goal ' || k, 1, 'times'
  from (values ('a0200000-0000-4000-8000-0000000000a1'::uuid, 'A'), ('a0200000-0000-4000-8000-0000000000b1'::uuid, 'B')) v(s, k);
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from, amount)
select g.space_id, g.owner_id, g.id, replace(g.title, 'goal', 'task'), '2026-12-01', 1
  from public.goals g where g.title like 'A02 goal %';
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select t.space_id, t.id, t.owner_id, '2026-12-12', true, now(), gen_random_uuid() from public.tasks t where t.title like 'A02 task %';
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
select s, 'a0200000-0000-4000-8000-000000000001', '2026-12-12', 'perfect', 1, 1, 100
  from unnest(array['a0200000-0000-4000-8000-0000000000a1', 'a0200000-0000-4000-8000-0000000000b1']::uuid[]) s;
insert into public.journal_entries (space_id, user_id, day, client_id, reflection, share_with_family, share_with)
select s, 'a0200000-0000-4000-8000-000000000001', '2026-12-12', gen_random_uuid(), 'A02 journal', true, '{family}'
  from unnest(array['a0200000-0000-4000-8000-0000000000a1', 'a0200000-0000-4000-8000-0000000000b1']::uuid[]) s;
set local session_replication_role = origin;

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

-- U1 consents in Space A only. The profile's old app-wide consent is set too, as the app used to,
-- so this test shows the leak on the old schema instead of stopping at a missing column.
update public.profiles set family_visibility_at = now() where id = 'a0200000-0000-4000-8000-000000000001';
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_schema = 'public' and table_name = 'memberships' and column_name = 'family_visibility_at') then
    execute $q$update public.memberships set family_visibility_at = now()
                where user_id = 'a0200000-0000-4000-8000-000000000001'
                  and space_id = 'a0200000-0000-4000-8000-0000000000a1'$q$;
  end if;
end $$;

-- U2: family in A only.
select pg_temp.act_as('a0200000-0000-4000-8000-000000000002');
select is((select count(*)::int from public.goals where space_id = 'a0200000-0000-4000-8000-0000000000a1'), 1,
  'A-02: a family member in Space A sees the member''s Space A goal');
select is((select count(*)::int from public.day_results where space_id = 'a0200000-0000-4000-8000-0000000000a1'), 1,
  'A-02: and their Space A day');
select is_empty($$ select id from public.goals where space_id = 'a0200000-0000-4000-8000-0000000000b1' $$,
  'A-02: a Space A family member gets no Space B goal of the member');
select is_empty($$ select id from public.tasks where space_id = 'a0200000-0000-4000-8000-0000000000b1' $$,
  'A-02: no Space B action');
select is_empty($$ select task_id from public.task_days where space_id = 'a0200000-0000-4000-8000-0000000000b1' $$,
  'A-02: no Space B ticked day');
select is_empty($$ select day from public.day_results where space_id = 'a0200000-0000-4000-8000-0000000000b1' $$,
  'A-02: no Space B day result');
select is_empty($$ select id from public.journal_entries where space_id = 'a0200000-0000-4000-8000-0000000000b1' $$,
  'A-02: no Space B journal shared with the family');
select is((select count(*)::int from public.journal_entries where space_id = 'a0200000-0000-4000-8000-0000000000a1'), 1,
  'A-02: the Space A journal shared with the family is still seen');
reset role;

-- U3: family in B, where U1 hasn't consented.
select pg_temp.act_as('a0200000-0000-4000-8000-000000000003');
select is_empty($$ select id from public.goals $$,
  'A-02: a Space B family member sees no goal while the member has not consented in Space B');
select is_empty($$ select day from public.day_results $$,
  'A-02: and no day result');
select is((select count(*)::int from public.journal_entries where space_id = 'a0200000-0000-4000-8000-0000000000b1'), 1,
  'A-02: a journal the member shared with their Space B family is seen there (sharing it is the consent)');
reset role;

-- Consent through the app belongs to one Space.
select pg_temp.act_as('a0200000-0000-4000-8000-000000000001');
select throws_ok($$ select public.give_family_consent() $$, 'P0001', 'space_needed',
  'A-02: consent without a Space is refused for a member of two Spaces');
select lives_ok($$ select public.give_family_consent('a0200000-0000-4000-8000-0000000000b1'::uuid) $$,
  'A-02: a member gives family consent for one Space');
reset role;
select is((select count(*)::int from public.memberships m
            where m.user_id = 'a0200000-0000-4000-8000-000000000001'
              and to_jsonb(m) ->> 'family_visibility_at' is not null), 2,
  'A-02: the consent is on the Space B membership as well now');
select pg_temp.act_as('a0200000-0000-4000-8000-000000000003');
select is((select count(*)::int from public.goals where space_id = 'a0200000-0000-4000-8000-0000000000b1'), 1,
  'A-02: once the member consents in Space B, their Space B family sees the goal there');
reset role;

-- No family check without a Space is left for a policy or function to use.
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'private' and p.proname in ('shares_family', 'family_can_see') and p.pronargs = 1), 0,
  'A-02: shares_family and family_can_see always take a Space');

select * from finish();
rollback;
