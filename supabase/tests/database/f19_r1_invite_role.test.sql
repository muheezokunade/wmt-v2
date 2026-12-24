-- F19-R1 (F-19 review, #381): only an owner's invite can make someone an admin, mentor or moderator.
-- Before: an admin could insert an invite with role 'admin', and join_space granted it to whoever joined,
-- around A-07's owner-only rule. Synthetic users only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(7);

insert into auth.users (id, email)
select ('f19a1000-0000-4000-8000-0000000000' || x)::uuid, 'f19r1-' || x || '@example.test'
  from unnest(array['a0', 'a1', 'a2', 'c1', 'c2', 'c3']) x;
-- a0 owner, a1 admin, a2 a member who has left; c1, c2 and c3 are new
insert into public.spaces (id, slug, name) values ('f19a1000-0000-4000-8000-0000000000aa', 'f19-r1', 'F19 R1');
insert into public.memberships (space_id, user_id, role, status) values
  ('f19a1000-0000-4000-8000-0000000000aa', 'f19a1000-0000-4000-8000-0000000000a0', 'owner', 'active'),
  ('f19a1000-0000-4000-8000-0000000000aa', 'f19a1000-0000-4000-8000-0000000000a1', 'admin', 'active'),
  ('f19a1000-0000-4000-8000-0000000000aa', 'f19a1000-0000-4000-8000-0000000000a2', 'member', 'left');
-- Invites made before this fix: one by the admin, one by the owner. Inserted directly, as old rows are.
insert into public.invites (space_id, code, role, created_by) values
  ('f19a1000-0000-4000-8000-0000000000aa', 'f19-r1-admin-made', 'admin', 'f19a1000-0000-4000-8000-0000000000a1'),
  ('f19a1000-0000-4000-8000-0000000000aa', 'f19-r1-owner-made', 'admin', 'f19a1000-0000-4000-8000-0000000000a0');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', 'f19a1000-0000-4000-8000-0000000000' || p_user,
    'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.role_of(p_user text) returns text language sql security definer as $$
  select role::text || '/' || status from public.memberships
   where space_id = 'f19a1000-0000-4000-8000-0000000000aa' and user_id = ('f19a1000-0000-4000-8000-0000000000' || p_user)::uuid
$$;
grant execute on function pg_temp.role_of(text) to authenticated;

-- Making invites ------------------------------------------------------------------------------------
select pg_temp.act_as('a1');
select throws_ok($$ insert into public.invites (space_id, role) values ('f19a1000-0000-4000-8000-0000000000aa', 'member') $$,
  '42501', null, 'F19-R1: an admin cannot make an invite directly (the owner''s page uses make_space_invite)');
select throws_ok($$ insert into public.invites (space_id, role) values ('f19a1000-0000-4000-8000-0000000000aa', 'admin') $$,
  '42501', null, 'F19-R1: an admin cannot make an admin invite');
select pg_temp.act_as('a0');
select throws_ok($$ insert into public.invites (space_id, role) values ('f19a1000-0000-4000-8000-0000000000aa', 'mentor') $$,
  '42501', null, 'F19-R1: nor can the owner');

-- Joining -------------------------------------------------------------------------------------------
select pg_temp.act_as('c1');
select public.join_space('f19-r1-admin-made');
select is(pg_temp.role_of('c1'), 'member/active', 'F19-R1: an admin''s old admin invite joins you as a member');
select pg_temp.act_as('a2');
select public.join_space('f19-r1-admin-made');
select is(pg_temp.role_of('a2'), 'member/active', 'F19-R1: a member who left and rejoins with it stays a member');
select pg_temp.act_as('c2');
select public.join_space('f19-r1-owner-made');
select is(pg_temp.role_of('c2'), 'admin/active', 'F19-R1: the owner''s admin invite still makes an admin');

-- The owner's invite stops granting the role once its maker is no longer the owner.
reset role;
update public.memberships set role = 'admin'
 where space_id = 'f19a1000-0000-4000-8000-0000000000aa' and user_id = 'f19a1000-0000-4000-8000-0000000000a0';
select pg_temp.act_as('c3');
select public.join_space('f19-r1-owner-made');
select is(pg_temp.role_of('c3'), 'member/active', 'F19-R1: an invite whose maker is no longer the owner joins you as a member');

select * from finish();
rollback;
