-- A-02: the admin Members read and moving a member between families. Done when: an admin builds
-- a family of 10 and a panel of 3; a mixed-gender buddy pair is refused; all changes are audited.
-- o owner, d admin, b1 b2 brothers, s1 sister, x has left, m a member; f01..f10 fill a family.
-- Real time (no test clock). Every check looks only at this test's own Space (F-09 restore test).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(22);

insert into auth.users (id, email)
select ('a2000000-0000-4000-8000-0000000000' || lpad(i::text, 2, '0'))::uuid, 'a2-' || i || '@example.test'
  from generate_series(1, 7) i
union all
select ('a2000000-0000-4000-8000-0000000001' || lpad(i::text, 2, '0'))::uuid, 'a2-f' || i || '@example.test'
  from generate_series(1, 10) i;
-- 01 o, 02 d, 03 b1, 04 b2, 05 s1, 06 x, 07 m
update public.profiles set first_name = 'Bilal',  gender = 'brother' where id = 'a2000000-0000-4000-8000-000000000003';
update public.profiles set first_name = 'Umar',   gender = 'brother' where id = 'a2000000-0000-4000-8000-000000000004';
update public.profiles set first_name = 'Safiya', gender = 'sister'  where id = 'a2000000-0000-4000-8000-000000000005';
update public.profiles set first_name = 'Xavier', gender = 'brother' where id = 'a2000000-0000-4000-8000-000000000006';
update public.profiles set gender = 'sister' where id::text like 'a2000000-0000-4000-8000-0000000001%';

insert into public.spaces (id, slug, name) values ('a2000000-0000-4000-8000-0000000000a1', 'a2-members', 'Members');
insert into public.space_settings (space_id) values ('a2000000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id, role, status)
select 'a2000000-0000-4000-8000-0000000000a1'::uuid, ('a2000000-0000-4000-8000-0000000000' || lpad(i::text, 2, '0'))::uuid,
       (case i when 1 then 'owner' when 2 then 'admin' else 'member' end)::public.space_role,
       case i when 6 then 'left' else 'active' end
  from generate_series(1, 7) i
union all
select 'a2000000-0000-4000-8000-0000000000a1'::uuid, ('a2000000-0000-4000-8000-0000000001' || lpad(i::text, 2, '0'))::uuid, 'member'::public.space_role, 'active'
  from generate_series(1, 10) i;
-- Safiya joined a week ago and has never ticked: quiet. She also missed 3 of the last 7 days: at risk wins.
-- Bilal joined a week ago too: quiet.
update public.memberships set created_at = now() - interval '7 days'
 where user_id in ('a2000000-0000-4000-8000-000000000005', 'a2000000-0000-4000-8000-000000000003');
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
select 'a2000000-0000-4000-8000-0000000000a1', 'a2000000-0000-4000-8000-000000000005',
       private.member_date('a2000000-0000-4000-8000-0000000000a1', 'a2000000-0000-4000-8000-000000000005') - n,
       case when n <= 3 then 'missed' else 'met' end::public.day_status, 4, case when n <= 3 then 1 else 4 end,
       case when n <= 3 then 25 else 100 end
  from generate_series(1, 4) n;

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create temp table fam (name text primary key, id uuid);
grant all on fam to authenticated;
create function pg_temp.row_of(p_user text) returns jsonb language sql as $$
  select r from jsonb_array_elements(public.admin_members('a2000000-0000-4000-8000-0000000000a1')) r where r ->> 'user_id' = p_user
$$;

-- The admin builds two families, one of 10, pairs the brothers, and a panel of 3 ------------------
select pg_temp.act_as('a2000000-0000-4000-8000-000000000002');
insert into fam values ('ihsan', public.create_family('a2000000-0000-4000-8000-0000000000a1', 'Ihsan')),
                       ('falah', public.create_family('a2000000-0000-4000-8000-0000000000a1', 'Falah')),
                       ('noor',  public.create_family('a2000000-0000-4000-8000-0000000000a1', 'Noor'));
select public.add_family_member((select id from fam where name = 'ihsan'), u)
  from unnest(array['a2000000-0000-4000-8000-000000000003', 'a2000000-0000-4000-8000-000000000004',
                    'a2000000-0000-4000-8000-000000000005']::uuid[]) u;
select lives_ok($$ select public.add_family_member((select id from fam where name = 'noor'), ('a2000000-0000-4000-8000-0000000001' || lpad(i::text, 2, '0'))::uuid)
                     from generate_series(1, 10) i $$, 'an admin builds a family of 10');
select is((select count(*)::int from public.buddy_family_members where family_id = (select id from fam where name = 'noor') and left_on is null),
  10, 'Noor has 10');
select public.set_buddy_pair((select id from fam where name = 'ihsan'), 'a2000000-0000-4000-8000-000000000003', 'a2000000-0000-4000-8000-000000000004');
select throws_ok($$ select public.set_buddy_pair((select id from fam where name = 'ihsan'), 'a2000000-0000-4000-8000-000000000003', 'a2000000-0000-4000-8000-000000000005') $$,
  'mixed_gender_buddies', 'a brother and a sister can''t be buddies (DEC-25)');
select lives_ok($$ select public.set_pardon_reviewer('a2000000-0000-4000-8000-0000000000a1', u, true)
                     from unnest(array['a2000000-0000-4000-8000-000000000001', 'a2000000-0000-4000-8000-000000000002',
                                       'a2000000-0000-4000-8000-000000000007']::uuid[]) u $$, 'and a pardon panel of 3');

-- The Members read ------------------------------------------------------------------------------
select is(jsonb_array_length(public.admin_members('a2000000-0000-4000-8000-0000000000a1')), 17, 'everyone in the Space, including who left');
select results_eq($$ select r ->> 'family_name', r ->> 'buddy_name', r ->> 'status' from pg_temp.row_of('a2000000-0000-4000-8000-000000000004') r $$,
  $$ values ('Ihsan', 'Bilal', 'on_track') $$, 'a member''s family, buddy and status');
select results_eq($$ select r ->> 'status', (r ->> 'missed7')::int, (r ->> 'avg7')::int from pg_temp.row_of('a2000000-0000-4000-8000-000000000005') r $$,
  $$ values ('at_risk', 3, 43) $$, '3 missed days in 7 is at risk, with the 7-day average');
select results_eq($$ select r ->> 'status', (r ->> 'quiet_days')::int from pg_temp.row_of('a2000000-0000-4000-8000-000000000003') r $$,
  $$ values ('quiet', 7) $$, 'no tick for a week is quiet');
select is(pg_temp.row_of('a2000000-0000-4000-8000-000000000006') ->> 'status', 'inactive', 'who left is inactive');
select is(pg_temp.row_of('a2000000-0000-4000-8000-000000000007') ->> 'pardon_reviewer', 'true', 'the panel shows');
-- OWNER-ONLY (800000): emails are the owner's.
select is(pg_temp.row_of('a2000000-0000-4000-8000-000000000003') ->> 'email', null, 'an admin doesn''t see the email (OWNER-ONLY)');
select pg_temp.act_as('a2000000-0000-4000-8000-000000000001');
select is(pg_temp.row_of('a2000000-0000-4000-8000-000000000003') ->> 'email', 'a2-3@example.test', 'the owner sees the email, to search by it');
select pg_temp.act_as('a2000000-0000-4000-8000-000000000002');

-- Moving a member ---------------------------------------------------------------------------------
select throws_ok($$ select public.move_family_member('a2000000-0000-4000-8000-000000000004', (select id from fam where name = 'falah'), ' ') $$,
  'reason_needed', 'a move needs a reason');
select throws_ok($$ select public.move_family_member('a2000000-0000-4000-8000-000000000004', (select id from fam where name = 'noor'), 'Better fit') $$,
  'family_full', 'not into a full family');
select lives_ok($$ select public.move_family_member('a2000000-0000-4000-8000-000000000004', (select id from fam where name = 'falah'), 'Closer time zone') $$,
  'an admin moves Umar to Falah');
reset role;
select results_eq(
  $$ select f.name, m.joined_on - private.member_today(m.user_id), m.left_on - private.member_today(m.user_id)
       from public.buddy_family_members m join public.buddy_families f on f.id = m.family_id
      where m.user_id = 'a2000000-0000-4000-8000-000000000004' order by m.joined_on $$,
  $$ values ('Ihsan'::text, 0, 1), ('Falah'::text, 1, null::int) $$, 'he stays in Ihsan today and is in Falah from tomorrow');
select is((select ended_on - private.member_today('a2000000-0000-4000-8000-000000000004') from public.buddy_pairs
            where 'a2000000-0000-4000-8000-000000000004' in (member_a, member_b)), 1, 'his buddy pair ends tomorrow');
select results_eq(
  $$ select details ->> 'reason', (details ->> 'from')::uuid = (select id from fam where name = 'ihsan')
       from public.audit_log where action = 'family.move_member' and details ->> 'user_id' = 'a2000000-0000-4000-8000-000000000004' $$,
  $$ values ('Closer time zone', true) $$, 'the move and its reason are in the audit log');

select pg_temp.act_as('a2000000-0000-4000-8000-000000000002');
select lives_ok($$ select public.move_family_member('a2000000-0000-4000-8000-000000000004', (select id from fam where name = 'ihsan'), 'Changed my mind') $$,
  'moving him back the same day');
reset role;
select results_eq(
  $$ select f.name from public.buddy_family_members m join public.buddy_families f on f.id = m.family_id
      where m.user_id = 'a2000000-0000-4000-8000-000000000004' and m.left_on is null $$,
  $$ values ('Ihsan'::text) $$, 'undoes the move that hadn''t started: one current family, Ihsan');

-- Who may -----------------------------------------------------------------------------------------
select pg_temp.act_as('a2000000-0000-4000-8000-000000000007');
select throws_ok($$ select public.admin_members('a2000000-0000-4000-8000-0000000000a1') $$, '42501', 'not_allowed', 'a member can''t read it');
select throws_ok($$ select public.move_family_member('a2000000-0000-4000-8000-000000000003', (select id from fam where name = 'falah'), 'Because') $$,
  '42501', 'not_allowed', 'nor move anyone');

select * from finish();
rollback;
