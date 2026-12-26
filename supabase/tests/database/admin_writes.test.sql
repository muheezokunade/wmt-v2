-- ADMIN-WRITES: memberships and invites change only through functions. Own rows only (ad5-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(10);

create function pg_temp.u(n int) returns uuid language sql as $$ select ('ad500000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.sp() returns uuid language sql as $$ select 'ad500000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.act_as(n int, aal text default 'aal2') returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', aal)::text, true) $$;
insert into auth.users (id, email) select pg_temp.u(n), 'ad5-' || n || '@example.test' from generate_series(1, 4) n;
update public.profiles set first_name = 'Synth' || right(id::text, 1), adult_confirmed_at = now() where id::text like 'ad500000-%';
insert into public.spaces (id, slug, name, created_by) values (pg_temp.sp(), 'ad5-one', 'Sample Circle', pg_temp.u(1));
insert into public.space_settings (space_id) values (pg_temp.sp());
-- 1 owns it, 2 and 3 are admins, 4 is a member.
insert into public.memberships (space_id, user_id, role) select pg_temp.sp(), pg_temp.u(n), (case n when 1 then 'owner' when 4 then 'member' else 'admin' end)::public.space_role from generate_series(1, 4) n;
insert into public.invites (space_id, code, role) values (pg_temp.sp(), 'ad5-code', 'member');

select is((select string_agg(privilege_type || ' ' || column_name, ', ') from information_schema.column_privileges
            where table_schema = 'public' and table_name in ('memberships', 'invites') and grantee in ('anon', 'authenticated', 'PUBLIC') and privilege_type <> 'SELECT'),
          null, 'nobody signed in, or signed out, may write a column of either');
select is((select string_agg(policyname, ', ') from pg_policies where schemaname = 'public' and tablename in ('memberships', 'invites') and cmd <> 'SELECT'), null, 'and no rule lets them');

select pg_temp.act_as(2);
set local role authenticated;
select throws_ok($$ update public.memberships set status = 'removed' where user_id = pg_temp.u(3) $$, '42501', null, 'an admin can''t put out another admin');
select throws_ok($$ update public.memberships set status = 'left' where user_id = pg_temp.u(4) $$, '42501', null, 'or a member, without a reason');
select throws_ok($$ update public.invites set revoked_at = null $$, '42501', null, 'or bring a stopped invite back');
select throws_ok($$ insert into public.invites (space_id, role) values (pg_temp.sp(), 'member') $$, '42501', null, 'or make an invite of their own');
select is((select count(*)::int from public.memberships where space_id = pg_temp.sp()), 4, 'they still read who is in the group');
select pg_temp.act_as(1);
select throws_ok($$ update public.memberships set status = 'removed' where user_id = pg_temp.u(4) $$, '42501', null, 'nor can the owner, directly');
select lives_ok($$ select public.deactivate_member(pg_temp.sp(), pg_temp.u(4), 'A made-up reason for this') $$, 'the screens'' own way still works');
select lives_ok($$ select public.reactivate_member(pg_temp.sp(), pg_temp.u(4)) $$, 'and back');

select * from finish();
rollback;
