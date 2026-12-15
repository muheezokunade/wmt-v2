-- F19-R6 (F-19 review, #381): signed-in members hold no table-wide write grants on any public table.
-- Writes go through column grants under row-level security, or through functions. Before: membership_exits
-- kept Supabase's default grants, and TRUNCATE (which row-level security doesn't stop) emptied it.
-- Synthetic users only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(3);

select is_empty(
  $$ select table_name::text || ':' || privilege_type::text
       from information_schema.role_table_grants
      where grantee = 'authenticated' and table_schema = 'public'
        and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER') $$,
  'F19-R6: authenticated has no table-wide write, truncate, references or trigger grant on any public table'
);

insert into auth.users (id, email) values ('f19a6000-0000-4000-8000-0000000000a1', 'f19r6-a1@example.test');
select set_config('request.jwt.claims', json_build_object('sub', 'f19a6000-0000-4000-8000-0000000000a1',
  'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select throws_ok($$ truncate public.membership_exits $$, '42501', null, 'F19-R6: a member cannot truncate membership_exits');
select lives_ok($$ select count(*) from public.membership_exits $$, 'F19-R6: a member can still read their exits');

select * from finish();
rollback;
