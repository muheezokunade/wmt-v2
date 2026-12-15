-- F-06: joining a Space by invite link (public.join_space).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(17);

-- Fixtures: Space S (active) and Z (suspended); o owns both.
-- j joins fresh, k uses the used-up and admin invites, r was removed from S, l left S.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a0', 'o@example.test'),
  ('00000000-0000-0000-0000-0000000000a1', 'j@example.test'),
  ('00000000-0000-0000-0000-0000000000a2', 'k@example.test'),
  ('00000000-0000-0000-0000-0000000000a3', 'r@example.test'),
  ('00000000-0000-0000-0000-0000000000a4', 'l@example.test');

insert into public.spaces (id, slug, name, status) values
  ('00000000-0000-0000-0000-00000000005a', 'space-s', 'Space S', 'active'),
  ('00000000-0000-0000-0000-00000000005b', 'space-z', 'Space Z', 'suspended');

insert into public.memberships (space_id, user_id, role, status) values
  ('00000000-0000-0000-0000-00000000005a', '00000000-0000-0000-0000-0000000000a0', 'owner', 'active'),
  ('00000000-0000-0000-0000-00000000005a', '00000000-0000-0000-0000-0000000000a3', 'member', 'removed'),
  ('00000000-0000-0000-0000-00000000005a', '00000000-0000-0000-0000-0000000000a4', 'member', 'left'),
  ('00000000-0000-0000-0000-00000000005b', '00000000-0000-0000-0000-0000000000a0', 'owner', 'active');

insert into public.invites (space_id, code, role, max_uses, use_count, expires_at, revoked_at) values
  ('00000000-0000-0000-0000-00000000005a', 'good',      'member', 5,    0, now() + interval '7 days', null),
  ('00000000-0000-0000-0000-00000000005a', 'expired',   'member', null, 0, now() - interval '1 minute', null),
  ('00000000-0000-0000-0000-00000000005a', 'revoked',   'member', null, 0, null, now()),
  ('00000000-0000-0000-0000-00000000005a', 'used-up',   'member', 1,    1, null, null),
  ('00000000-0000-0000-0000-00000000005a', 'for-admin', 'admin',  1,    0, null, null),
  ('00000000-0000-0000-0000-00000000005b', 'suspended', 'member', null, 0, null, null);
-- F19-R1: a role above member is granted only from an invite the Space's owner made.
update public.invites set created_by = '00000000-0000-0000-0000-0000000000a0' where code = 'for-admin';

create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

-- Not signed in -----------------------------------------------------------------------
set local role anon;
select throws_ok($$ select public.join_space('good') $$, '42501', null, 'anon cannot call join_space');
reset role;

select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.join_space('good') $$, '42501', 'not_signed_in', 'a request with no user is refused');
reset role;

-- j joins with a good link ----------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a1');
select is(public.join_space('good'), '00000000-0000-0000-0000-00000000005a'::uuid, 'a good invite returns the Space');
select is(private.is_member('00000000-0000-0000-0000-00000000005a'), true, 'the new member is in the Space');
select is(
  (select role::text from public.memberships where user_id = '00000000-0000-0000-0000-0000000000a1'),
  'member', 'they join with the invite''s role');
select is(public.join_space('good'), '00000000-0000-0000-0000-00000000005a'::uuid, 'opening the link again is harmless');

select throws_ok($$ select public.join_space('expired') $$, 'P0001', 'invite_expired', 'an expired invite is refused');
select throws_ok($$ select public.join_space('revoked') $$, 'P0001', 'invite_not_found', 'a revoked invite is refused');
select throws_ok($$ select public.join_space('no-such-code') $$, 'P0001', 'invite_not_found', 'an unknown code is refused');
select throws_ok($$ select public.join_space('suspended') $$, 'P0001', 'space_closed', 'a suspended Space cannot be joined');
reset role;

select is((select use_count from public.invites where code = 'good'), 1, 'the second open did not use the invite again');
select ok(
  exists (select 1 from public.audit_log
           where action = 'membership.join'
             and actor_id = '00000000-0000-0000-0000-0000000000a1'
             and space_id = '00000000-0000-0000-0000-00000000005a'),
  'the join is in the audit log');

-- k: limits and roles -------------------------------------------------------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a2');
select throws_ok($$ select public.join_space('used-up') $$, 'P0001', 'invite_used_up', 'an invite at its limit is refused');
select is(public.join_space('for-admin'), '00000000-0000-0000-0000-00000000005a'::uuid, 'an admin invite works once');
select is(
  (select role::text from public.memberships where user_id = '00000000-0000-0000-0000-0000000000a2'),
  'admin', 'and gives the admin role');
reset role;

-- r was removed: the link cannot bring them back; l left and can rejoin ---------------------
select pg_temp.act_as('00000000-0000-0000-0000-0000000000a3');
select throws_ok($$ select public.join_space('good') $$, 'P0001', 'removed', 'a removed member cannot rejoin by link');
reset role;

select pg_temp.act_as('00000000-0000-0000-0000-0000000000a4');
select public.join_space('good');
reset role;
select is(
  (select status from public.memberships where user_id = '00000000-0000-0000-0000-0000000000a4'),
  'active', 'someone who left can rejoin with a new link');

select * from finish();
rollback;
