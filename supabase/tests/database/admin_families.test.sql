-- ADMIN-FAMILIES: who may read families, their members and their pairs hasn't changed; the rules just look the reader up
-- once instead of once for every row.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(12);

-- Group A: owner 1, family of 2 and 3 (paired), 4 left the family yesterday, 5 has ended the membership, 6 has no family.
-- Group B: owner 7, with a family of 7 and 2.
insert into auth.users (id, email) select ('afa00000-0000-4000-8000-00000000000' || n)::uuid, 'admin-fam-' || n || '@example.test' from generate_series(1, 7) n;
insert into public.spaces (id, slug, name) values ('afa00000-0000-4000-8000-0000000000a1', 'admin-fam-a', 'A'), ('afa00000-0000-4000-8000-0000000000b1', 'admin-fam-b', 'B');
insert into public.memberships (space_id, user_id, role, status)
select 'afa00000-0000-4000-8000-0000000000a1', ('afa00000-0000-4000-8000-00000000000' || n)::uuid,
       (case n when 1 then 'owner' else 'member' end)::public.space_role, case n when 5 then 'left' else 'active' end from generate_series(1, 6) n;
insert into public.memberships (space_id, user_id, role) values
  ('afa00000-0000-4000-8000-0000000000b1', 'afa00000-0000-4000-8000-000000000007', 'owner'),
  ('afa00000-0000-4000-8000-0000000000b1', 'afa00000-0000-4000-8000-000000000002', 'member');
insert into public.buddy_families (id, space_id, name) values
  ('afa00000-0000-4000-8000-0000000000fa', 'afa00000-0000-4000-8000-0000000000a1', 'Family A'),
  ('afa00000-0000-4000-8000-0000000000fb', 'afa00000-0000-4000-8000-0000000000b1', 'Family B');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on, left_on)
select 'afa00000-0000-4000-8000-0000000000a1', 'afa00000-0000-4000-8000-0000000000fa', ('afa00000-0000-4000-8000-00000000000' || n)::uuid, '2026-01-01',
       case n when 4 then private.member_today('afa00000-0000-4000-8000-000000000004') - 1 end from generate_series(2, 5) n;
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select 'afa00000-0000-4000-8000-0000000000b1', 'afa00000-0000-4000-8000-0000000000fb', u::uuid, '2026-01-01'
  from unnest(array['afa00000-0000-4000-8000-000000000007', 'afa00000-0000-4000-8000-000000000002']) u;
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('afa00000-0000-4000-8000-0000000000a1', 'afa00000-0000-4000-8000-0000000000fa', 'afa00000-0000-4000-8000-000000000002', 'afa00000-0000-4000-8000-000000000003', 'buddy', '2026-01-01');

-- "families / members / pairs" that reader n can read.
create function pg_temp.reads(n int, p_aal text default 'aal2') returns text language plpgsql as $$ declare v text; begin
  perform set_config('request.jwt.claims', case when n = 0 then '' else json_build_object('sub', 'afa00000-0000-4000-8000-00000000000' || n, 'role', 'authenticated', 'aal', p_aal)::text end, true);
  set local role authenticated;
  select (select count(*) from public.buddy_families) || ' / ' || (select count(*) from public.buddy_family_members) || ' / ' || (select count(*) from public.buddy_pairs) into v;
  reset role;
  return v;
end $$;

select is(pg_temp.reads(1), '1 / 4 / 1', 'an owner reads every family in their own group, and none in the other');
select is(pg_temp.reads(1, 'aal1'), '0 / 0 / 0', 'an owner who hasn''t entered their second code reads none');
select is(pg_temp.reads(7), '1 / 2 / 0', 'the other group''s owner reads only theirs');
select is(pg_temp.reads(7, 'aal1'), '1 / 2 / 0', 'who is also in that family, so still reads it without the code, as a member');
select is(pg_temp.reads(3), '1 / 4 / 1', 'a member reads their own family');
select is(pg_temp.reads(2), '2 / 6 / 1', 'someone in two groups reads both their families');
select is(pg_temp.reads(4), '0 / 0 / 0', 'someone who left the family yesterday reads none');
select is(pg_temp.reads(5), '0 / 0 / 0', 'nor someone whose membership has ended');
select is(pg_temp.reads(6), '0 / 0 / 0', 'nor a member with no family');
select is(pg_temp.reads(0), '0 / 0 / 0', 'nor anyone signed out');
select ok(not has_function_privilege('anon', 'private.reader_families()', 'execute') and not has_function_privilege('anon', 'private.reader_admin_spaces()', 'execute'),
  'the two lists can''t be asked for without signing in');
select is((select count(*)::int from pg_policy where polrelid in ('public.buddy_families'::regclass, 'public.buddy_family_members'::regclass, 'public.buddy_pairs'::regclass)
            and polcmd = 'r' and pg_get_expr(polqual, polrelid) ~ 'is_family_member|has_role'), 0, 'and the rules no longer run a check for every row');

select * from finish();
rollback;
