-- F-19 (#272) finding: start_support_plan checked that the caller runs the Space, but not that the
-- member and the mentor belong to it. An owner or admin of Space A could put a Space B member on a
-- support plan in Space A, or make a Space B member its mentor. The support_plans read policy lets the
-- member and the mentor see the plan, so this also gave a Space B person a view into Space A.
-- Found by the API access suite (scripts/security/api-access.mjs). Synthetic users only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(6);

insert into auth.users (id, email)
select ('f1900000-0000-4000-8000-0000000000' || x)::uuid, 'f19-sp-' || x || '@example.test'
  from unnest(array['a1', 'a2', 'a3', 'b1', 'b2']) x;
-- a1 = Space A owner, a2 = Space A member, a3 = Space A member (mentor), b1 = Space B owner, b2 = Space B member
insert into public.spaces (id, slug, name) values
  ('f1900000-0000-4000-8000-0000000000aa', 'f19-sp-a', 'F19 A'),
  ('f1900000-0000-4000-8000-0000000000bb', 'f19-sp-b', 'F19 B');
insert into public.memberships (space_id, user_id, role) values
  ('f1900000-0000-4000-8000-0000000000aa', 'f1900000-0000-4000-8000-0000000000a1', 'owner'),
  ('f1900000-0000-4000-8000-0000000000aa', 'f1900000-0000-4000-8000-0000000000a2', 'member'),
  ('f1900000-0000-4000-8000-0000000000aa', 'f1900000-0000-4000-8000-0000000000a3', 'member'),
  ('f1900000-0000-4000-8000-0000000000bb', 'f1900000-0000-4000-8000-0000000000b1', 'owner'),
  ('f1900000-0000-4000-8000-0000000000bb', 'f1900000-0000-4000-8000-0000000000b2', 'member');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'f1900000-0000-4000-8000-0000000000' || p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

select pg_temp.act_as('a1');
select throws_ok(
  $$ select public.start_support_plan('f1900000-0000-4000-8000-0000000000aa', 'f1900000-0000-4000-8000-0000000000b2', null) $$,
  '42501', null, 'Space A owner cannot put a Space B member on a support plan in Space A');
select throws_ok(
  $$ select public.start_support_plan('f1900000-0000-4000-8000-0000000000aa', 'f1900000-0000-4000-8000-0000000000a2', 'f1900000-0000-4000-8000-0000000000b2') $$,
  '42501', null, 'Space A owner cannot make a Space B member the mentor of a Space A plan');
select throws_ok(
  $$ select public.start_support_plan('f1900000-0000-4000-8000-0000000000bb', 'f1900000-0000-4000-8000-0000000000b2', null) $$,
  '42501', null, 'Space A owner still cannot start a plan in Space B');
select lives_ok(
  $$ select public.start_support_plan('f1900000-0000-4000-8000-0000000000aa', 'f1900000-0000-4000-8000-0000000000a2', 'f1900000-0000-4000-8000-0000000000a3') $$,
  'Space A owner can still start a plan for a Space A member with a Space A mentor');
select lives_ok(
  $$ select public.start_support_plan('f1900000-0000-4000-8000-0000000000aa', 'f1900000-0000-4000-8000-0000000000a3', null) $$,
  'and without a mentor');

reset role;
select is(
  (select count(*)::int from public.support_plans
    where space_id = 'f1900000-0000-4000-8000-0000000000aa'
      and (user_id::text like '%b_' or mentor_id::text like '%b_')),
  0, 'no Space A support plan names a Space B person');

select * from finish();
rollback;
