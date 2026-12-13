-- A-07 (#336), roles: only the Space's owner changes a member's role, through an audited function.
-- Before: the memberships_update policy and the role column grant let any admin promote a member to
-- admin directly, and an admin pays no fee. Synthetic users only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(13);

insert into auth.users (id, email)
select ('a0710000-0000-4000-8000-0000000000' || x)::uuid, 'a07-' || x || '@example.test'
  from unnest(array['a0', 'a1', 'a2', 'a3', 'b0']) x;
-- a0 owner, a1 admin, a2 member, a3 member; b0 owner of another Space
insert into public.spaces (id, slug, name) values
  ('a0710000-0000-4000-8000-0000000000aa', 'a07-roles', 'A07'),
  ('a0710000-0000-4000-8000-0000000000bb', 'a07-other', 'A07 other');
insert into public.memberships (space_id, user_id, role) values
  ('a0710000-0000-4000-8000-0000000000aa', 'a0710000-0000-4000-8000-0000000000a0', 'owner'),
  ('a0710000-0000-4000-8000-0000000000aa', 'a0710000-0000-4000-8000-0000000000a1', 'admin'),
  ('a0710000-0000-4000-8000-0000000000aa', 'a0710000-0000-4000-8000-0000000000a2', 'member'),
  ('a0710000-0000-4000-8000-0000000000aa', 'a0710000-0000-4000-8000-0000000000a3', 'member'),
  ('a0710000-0000-4000-8000-0000000000bb', 'a0710000-0000-4000-8000-0000000000b0', 'owner');

create function pg_temp.act_as(p_user text, p_aal text) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', 'a0710000-0000-4000-8000-0000000000' || p_user,
    'role', 'authenticated', 'aal', p_aal)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.role_of(p_user text) returns text language sql security definer as $$
  select role::text from public.memberships
   where space_id = 'a0710000-0000-4000-8000-0000000000aa' and user_id = ('a0710000-0000-4000-8000-0000000000' || p_user)::uuid
$$;
grant execute on function pg_temp.role_of(text) to authenticated;

-- An admin (with the second factor) cannot change roles -------------------------------------------
select pg_temp.act_as('a1', 'aal2');
select throws_ok($$ update public.memberships set role = 'admin'
                     where space_id = 'a0710000-0000-4000-8000-0000000000aa'
                       and user_id = 'a0710000-0000-4000-8000-0000000000a2' $$,
  '42501', null, 'A-07: an admin cannot promote a member to admin directly');
select is(pg_temp.role_of('a2'), 'member', 'A-07: so the member is still a member');
select throws_ok($$ update public.memberships set role = 'member'
                     where space_id = 'a0710000-0000-4000-8000-0000000000aa'
                       and user_id = 'a0710000-0000-4000-8000-0000000000a1' $$,
  '42501', null, 'A-07: nor change their own role');
select throws_ok($$ select public.set_member_role('a0710000-0000-4000-8000-0000000000aa',
                     'a0710000-0000-4000-8000-0000000000a2', 'admin') $$,
  '42501', 'not_allowed', 'A-07: nor through the role function');

-- The owner without the second factor cannot either ----------------------------------------------
select pg_temp.act_as('a0', 'aal1');
select throws_ok($$ select public.set_member_role('a0710000-0000-4000-8000-0000000000aa',
                     'a0710000-0000-4000-8000-0000000000a2', 'admin') $$,
  '42501', 'not_allowed', 'A-07: an owner at aal1 cannot change a role');

-- Another Space's owner cannot ---------------------------------------------------------------------
select pg_temp.act_as('b0', 'aal2');
select throws_ok($$ select public.set_member_role('a0710000-0000-4000-8000-0000000000aa',
                     'a0710000-0000-4000-8000-0000000000a2', 'admin') $$,
  '42501', 'not_allowed', 'A-07: an owner of another Space cannot change a role here');

-- The owner with the second factor can, and it is audited -----------------------------------------
select pg_temp.act_as('a0', 'aal2');
select lives_ok($$ select public.set_member_role('a0710000-0000-4000-8000-0000000000aa',
                    'a0710000-0000-4000-8000-0000000000a2', 'admin') $$,
  'A-07: the owner promotes a member to admin');
select is(pg_temp.role_of('a2'), 'admin', 'A-07: and the role is changed');
select throws_ok($$ select public.set_member_role('a0710000-0000-4000-8000-0000000000aa',
                     'a0710000-0000-4000-8000-0000000000a3', 'owner') $$,
  'P0001', 'owner_not_here', 'A-07: the role function never makes an owner');
select throws_ok($$ select public.set_member_role('a0710000-0000-4000-8000-0000000000aa',
                     'a0710000-0000-4000-8000-0000000000a0', 'admin') $$,
  'P0001', 'owner_not_here', 'A-07: nor changes the owner''s own role');
select throws_ok($$ select public.set_member_role('a0710000-0000-4000-8000-0000000000aa',
                     'a0710000-0000-4000-8000-0000000000b0', 'admin') $$,
  'P0001', 'not_a_member', 'A-07: and only changes members of this Space');
reset role;
select is((select count(*)::int from public.audit_log
            where action = 'membership.role_changed'
              and target_id = 'a0710000-0000-4000-8000-0000000000a2'
              and details ->> 'from' = 'member' and details ->> 'to' = 'admin'
              and actor_id = 'a0710000-0000-4000-8000-0000000000a0'), 1,
  'A-07: the change is in the audit log with who made it, from and to');

-- Nobody signed in as a member can update roles at all --------------------------------------------
select ok(not has_column_privilege('authenticated', 'public.memberships', 'role', 'UPDATE'),
  'A-07: the API role has no update right on memberships.role');

select * from finish();
rollback;
