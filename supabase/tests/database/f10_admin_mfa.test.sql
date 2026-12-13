-- F-10 (#263): owners and admins must have passed a second factor (aal2 in their sign-in) before
-- they can act as owner or admin. On main the database never looks at aal: a password-only or
-- code-only sign-in (aal1) can confirm penalties, refund and change rules. Without aal2 an owner or
-- admin still counts as a plain member, so their own day keeps working. Synthetic users only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(10);

insert into auth.users (id, email)
select ('f1000000-0000-4000-8000-0000000000' || x)::uuid, 'f10-' || x || '@example.test'
  from unnest(array['a0', 'a1', 'a2', 'a3']) x;
-- a0 owner, a1 admin, a2 member, a3 moderator
insert into public.spaces (id, slug, name) values ('f1000000-0000-4000-8000-0000000000aa', 'f10-mfa', 'F10');
insert into public.memberships (space_id, user_id, role) values
  ('f1000000-0000-4000-8000-0000000000aa', 'f1000000-0000-4000-8000-0000000000a0', 'owner'),
  ('f1000000-0000-4000-8000-0000000000aa', 'f1000000-0000-4000-8000-0000000000a1', 'admin'),
  ('f1000000-0000-4000-8000-0000000000aa', 'f1000000-0000-4000-8000-0000000000a2', 'member'),
  ('f1000000-0000-4000-8000-0000000000aa', 'f1000000-0000-4000-8000-0000000000a3', 'moderator');

-- Signs in as p_user with the given assurance level, the way Supabase Auth's JWT carries it.
create function pg_temp.act_as(p_user text, p_aal text) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', 'f1000000-0000-4000-8000-0000000000' || p_user,
    'role', 'authenticated', 'aal', p_aal)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.has_role(p_roles text) returns boolean language plpgsql security definer as $$
begin
  return private.has_role('f1000000-0000-4000-8000-0000000000aa', p_roles::public.space_role[]);
end $$;
grant execute on function pg_temp.has_role(text) to authenticated;

-- Admin actions at aal1 are refused ---------------------------------------------------------------
select pg_temp.act_as('a1', 'aal1');
select is(pg_temp.has_role('{owner,admin}'), false, 'an admin signed in with one factor (aal1) does not count as admin');
select throws_ok($$ select public.create_family('f1000000-0000-4000-8000-0000000000aa', 'F10 family') $$,
  '42501', null, 'so an aal1 admin cannot build a Buddy Family');
select pg_temp.act_as('a0', 'aal1');
select is(pg_temp.has_role('{owner}'), false, 'an owner at aal1 does not count as owner');
select is(pg_temp.has_role('{owner,admin,member}'), true, 'but still counts as a member, so their own day keeps working');

-- At aal2 they work as before --------------------------------------------------------------------
select pg_temp.act_as('a1', 'aal2');
select is(pg_temp.has_role('{owner,admin}'), true, 'an admin who passed a second factor (aal2) counts as admin');
select lives_ok($$ select public.create_family('f1000000-0000-4000-8000-0000000000aa', 'F10 family') $$,
  'and can build a Buddy Family');
select pg_temp.act_as('a0', 'aal2');
select is(pg_temp.has_role('{owner}'), true, 'an owner at aal2 counts as owner');

-- Other roles are unchanged ----------------------------------------------------------------------
select pg_temp.act_as('a2', 'aal1');
select is(pg_temp.has_role('{member}'), true, 'a member needs no second factor');
select pg_temp.act_as('a3', 'aal1');
select is(pg_temp.has_role('{owner,admin,moderator}'), true, 'a moderator needs no second factor (F-10 covers owners and admins)');

-- The cross-Space Paystack report is for owners and admins at aal2 only -------------------------
reset role;
insert into public.payment_reconciliations (window_from, window_to, paystack_count, wmt_count, ok)
values (now() - interval '1 day', now(), 0, 0, true);
select pg_temp.act_as('a0', 'aal1');
select is((select count(*)::int from public.payment_reconciliations), 0, 'an owner at aal1 cannot read the Paystack reconciliation report');
reset role;

select * from finish();
rollback;
