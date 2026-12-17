-- A-07 (#336), gender: the audit's claim that a member can change their own gender through the API
-- (the gender column grant on profiles) does not reproduce. Signed in as the member, through the same
-- role and claims PostgREST uses: they set it once from empty (DEC-33's Welcome step), and after that
-- the profiles_gender_guard trigger refuses any change or clearing. The only bypass is the
-- wmt.gender_change setting, which no function a member can call turns on except set_member_gender,
-- and that one refuses a plain member. Synthetic users only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(7);

insert into auth.users (id, email)
select ('a0720000-0000-4000-8000-0000000000' || x)::uuid, 'a07g-' || x || '@example.test'
  from unnest(array['a0', 'a1']) x;
insert into public.spaces (id, slug, name) values ('a0720000-0000-4000-8000-0000000000aa', 'a07-gender', 'A07 gender');
insert into public.memberships (space_id, user_id, role) values
  ('a0720000-0000-4000-8000-0000000000aa', 'a0720000-0000-4000-8000-0000000000a0', 'owner'),
  ('a0720000-0000-4000-8000-0000000000aa', 'a0720000-0000-4000-8000-0000000000a1', 'member');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', 'a0720000-0000-4000-8000-0000000000' || p_user,
    'role', 'authenticated', 'aal', 'aal1')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.gender_of(p_user text) returns text language sql security definer as $$
  select gender from public.profiles where id = ('a0720000-0000-4000-8000-0000000000' || p_user)::uuid
$$;
grant execute on function pg_temp.gender_of(text) to authenticated;

select pg_temp.act_as('a1');
select lives_ok($$ update public.profiles set gender = 'sister' where id = 'a0720000-0000-4000-8000-0000000000a1' $$,
  'A-07: a member sets their own gender once, from empty (DEC-33)');
select throws_ok($$ update public.profiles set gender = 'brother' where id = 'a0720000-0000-4000-8000-0000000000a1' $$,
  '42501', 'gender_set_by_admin', 'A-07: a member cannot change their own gender once set');
select throws_ok($$ update public.profiles set gender = null where id = 'a0720000-0000-4000-8000-0000000000a1' $$,
  '42501', 'gender_set_by_admin', 'A-07: nor clear it to set it again');
select is(pg_temp.gender_of('a1'), 'sister', 'A-07: so it is still what they first chose');
select throws_ok($$ select public.set_member_gender('a0720000-0000-4000-8000-0000000000aa', 'a0720000-0000-4000-8000-0000000000a1', 'brother') $$,
  '42501', 'not_allowed', 'A-07: a plain member cannot use the admin function on themselves');
select is(pg_temp.gender_of('a1'), 'sister', 'A-07: and their gender is unchanged after that too');

reset role;
-- Every function a signed-in member can execute that turns the bypass on: only set_member_gender.
select is(
  (select array_agg(p.proname::text order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'graphql_public') and p.prosrc like '%wmt.gender_change%'
      and has_function_privilege('authenticated', p.oid, 'EXECUTE')),
  array['set_member_gender'],
  'A-07: the only bypass a member could reach is set_member_gender, which checks owner or admin');

select * from finish();
rollback;
