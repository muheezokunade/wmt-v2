-- D-07 done when: an admin can build families of 10 (same-gender buddies, DEC-25), and family
-- members see each other. Family visibility of goals and days waits for consent (DEC-15).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(22);

-- Space S: o owner, d admin; brothers b1..b6, sisters s1..s5, n (no gender set yet).
-- t is in Space S but will be in the second family. x is in another Space.
insert into auth.users (id, email)
select ('00000000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0'))::uuid, 'fam' || i || '@example.test'
from generate_series(1, 16) i;
insert into public.spaces (id, slug, name) values
  ('00000000-0000-0000-0000-00000000f5a1', 'families', 'Families'),
  ('00000000-0000-0000-0000-00000000f5a2', 'elsewhere', 'Elsewhere');

-- 01 o, 02 d, 03-08 b1..b6, 09-13 s1..s5, 14 n, 15 t, 16 x
update public.profiles set gender = 'brother' where id::text ~ '0000000001(03|04|05|06|07|08|15)$';
update public.profiles set gender = 'sister'  where id::text ~ '0000000001(09|10|11|12|13)$';
insert into public.memberships (space_id, user_id, role)
select '00000000-0000-0000-0000-00000000f5a1', ('00000000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0'))::uuid,
       (case i when 1 then 'owner' when 2 then 'admin' else 'member' end)::public.space_role
from generate_series(1, 15) i;
insert into public.memberships (space_id, user_id) values ('00000000-0000-0000-0000-00000000f5a2', '00000000-0000-0000-0000-000000000116');

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create temp table fam (name text primary key, id uuid);
grant all on fam to authenticated;

-- Building --------------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000103');
select throws_ok($$ select public.create_family('00000000-0000-0000-0000-00000000f5a1', 'Sabr') $$,
  '42501', 'not_allowed', 'a member cannot create a family');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-000000000102');
select lives_ok($$ insert into fam values ('ihsan', public.create_family('00000000-0000-0000-0000-00000000f5a1', 'Ihsan')) $$,
  'an admin creates a family');
select lives_ok($$
  select public.add_family_member((select id from fam where name = 'ihsan'), ('00000000-0000-0000-0000-0000000001' || lpad(i::text, 2, '0'))::uuid)
    from generate_series(3, 12) i $$,
  'and adds ten members, brothers and sisters together (DEC-25)');
select throws_ok($$ select public.add_family_member((select id from fam where name = 'ihsan'), '00000000-0000-0000-0000-000000000113') $$,
  'P0001', 'family_full', 'an eleventh member is refused');
select throws_ok($$ select public.add_family_member((select id from fam where name = 'ihsan'), '00000000-0000-0000-0000-000000000116') $$,
  'P0001', 'not_a_member', 'someone from another Space is refused');

insert into fam values ('noor', null);
update fam set id = public.create_family('00000000-0000-0000-0000-00000000f5a1', 'Noor') where name = 'noor';
select throws_ok($$ select public.add_family_member((select id from fam where name = 'noor'), '00000000-0000-0000-0000-000000000103') $$,
  'P0001', 'already_in_a_family', 'a member is in one family at a time');
select public.add_family_member((select id from fam where name = 'noor'), '00000000-0000-0000-0000-000000000114');
select public.add_family_member((select id from fam where name = 'noor'), '00000000-0000-0000-0000-000000000115');

-- Buddies -----------------------------------------------------------------------------------
select lives_ok($$ select public.set_buddy_pair((select id from fam where name = 'ihsan'),
  '00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-000000000104') $$,
  'two brothers become buddies');
select throws_ok($$ select public.set_buddy_pair((select id from fam where name = 'ihsan'),
  '00000000-0000-0000-0000-000000000105', '00000000-0000-0000-0000-000000000109') $$,
  'P0001', 'mixed_gender_buddies', 'a brother and a sister cannot be buddies (DEC-25)');
select lives_ok($$ select public.set_buddy_pair((select id from fam where name = 'ihsan'),
  '00000000-0000-0000-0000-000000000105', '00000000-0000-0000-0000-000000000109', 'support') $$,
  'a support link can cross (DEC-16: support buddies never owe a voice note)');
select throws_ok($$ select public.set_buddy_pair((select id from fam where name = 'noor'),
  '00000000-0000-0000-0000-000000000114', '00000000-0000-0000-0000-000000000115') $$,
  'P0001', 'gender_unknown', 'a buddy pair needs both genders known');
select throws_ok($$ select public.set_buddy_pair((select id from fam where name = 'ihsan'),
  '00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-000000000115') $$,
  'P0001', 'not_in_family', 'buddies must be in the same family');
-- b1 gets a new buddy: the old pair ends, so each member has one buddy.
select public.set_buddy_pair((select id from fam where name = 'ihsan'),
  '00000000-0000-0000-0000-000000000103', '00000000-0000-0000-0000-000000000106');
reset role;

select is(
  (select count(*) from public.buddy_pairs where kind = 'buddy' and ended_on is null
     and '00000000-0000-0000-0000-000000000103' in (member_a, member_b)), 1::bigint,
  'a member has one buddy: the earlier pair ended');

-- Who sees what -----------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000104');
select is((select count(*) from public.buddy_family_members), 10::bigint, 'a member sees all ten in their family');
select results_eq($$ select name from public.buddy_families $$, $$ values ('Ihsan'::text) $$,
  'and only their own family');
select is(private.shares_family('00000000-0000-0000-0000-000000000109', '00000000-0000-0000-0000-00000000f5a1'), true, 'a brother and a sister in one family share it');
select is(private.shares_family('00000000-0000-0000-0000-000000000115', '00000000-0000-0000-0000-00000000f5a1'), false, 'other families are not shared');
select is(private.family_can_see('00000000-0000-0000-0000-000000000109', '00000000-0000-0000-0000-00000000f5a1'), false,
  'goals and days stay hidden until the member consents (DEC-15)');
reset role;
update public.profiles set family_visibility_at = now() where id = '00000000-0000-0000-0000-000000000109';
update public.memberships set family_visibility_at = now()   -- A-02: the consent is per Space
 where user_id = '00000000-0000-0000-0000-000000000109' and space_id = '00000000-0000-0000-0000-00000000f5a1';
select pg_temp.act_as('00000000-0000-0000-0000-000000000104');
select is(private.family_can_see('00000000-0000-0000-0000-000000000109', '00000000-0000-0000-0000-00000000f5a1'), true, 'and are shared once they consent');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-000000000114');
select is((select count(*) from public.buddy_family_members), 2::bigint, 'the other family sees only its own two');
reset role;

-- Leaving -------------------------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-000000000101');
select public.remove_family_member((select id from fam where name = 'ihsan'), '00000000-0000-0000-0000-000000000103');
reset role;
select ok(
  (select left_on = (now() at time zone 'Africa/Lagos')::date + 1 from public.buddy_family_members
    where user_id = '00000000-0000-0000-0000-000000000103'),
  'a member who leaves stays in the family today; it loses access tomorrow (C8)');
select is(
  (select count(*) from public.buddy_pairs where ended_on is null and '00000000-0000-0000-0000-000000000103' in (member_a, member_b)),
  0::bigint, 'and their buddy pairs end');

select ok(
  (select count(*) >= 14 from public.audit_log where action like 'family.%'),
  'every family change is in the audit log');

select * from finish();
rollback;
