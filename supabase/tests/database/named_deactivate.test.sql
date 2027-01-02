-- NAMED-DEACTIVATE: the owner can let one admin deactivate members. Synthetic people: owner 0, named admin 1, admin 2, members 3 to 5.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(19);
create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('ade00000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid $$;
create function pg_temp.act_as(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.off(p text) returns void language sql as $$ select public.deactivate_member(pg_temp.u('a0'), pg_temp.u(p), 'Gone quiet, made up.') $$;
insert into auth.users (id, email) select pg_temp.u('e' || n), 'ade-' || n || '@example.test' from generate_series(0, 6) n;
update public.profiles set time_zone = 'UTC', gender = 'sister', first_name = 'Ade ' || right(id::text, 1) where id::text like 'ade00000-%';
insert into public.spaces (id, slug, name) values (pg_temp.u('a0'), 'named-deactivate', 'Named'), (pg_temp.u('b0'), 'named-other', 'Other');
insert into public.space_settings (space_id) values (pg_temp.u('a0')), (pg_temp.u('b0')) on conflict do nothing;
insert into public.memberships (space_id, user_id, role)
select pg_temp.u('a0'), pg_temp.u('e' || n), (case n when 0 then 'owner' when 1 then 'admin' when 2 then 'admin' else 'member' end)::public.space_role from generate_series(0, 5) n;
insert into public.memberships (space_id, user_id, role) values (pg_temp.u('b0'), pg_temp.u('e6'), 'owner'), (pg_temp.u('b0'), pg_temp.u('e1'), 'admin'), (pg_temp.u('b0'), pg_temp.u('e5'), 'member');
insert into private.deactivate_people (space_id, user_id) values (pg_temp.u('a0'), pg_temp.u('e1')), (pg_temp.u('a0'), pg_temp.u('e4'));   -- e4 is only a member

select pg_temp.act_as('e0');
select ok(public.can_deactivate_members(pg_temp.u('a0')), 'the owner can');
select pg_temp.act_as('e1');
select ok(public.can_deactivate_members(pg_temp.u('a0')), 'the admin the owner named can');
select ok(not public.can_deactivate_members(pg_temp.u('b0')), 'not in another group where they are an admin too');
select lives_ok($$ select pg_temp.off('e3') $$, 'the named admin deactivates a member');
select throws_ok($$ select pg_temp.off('e0') $$, 'P0001', 'owner_not_here', 'never the owner');
select throws_ok($$ select pg_temp.off('e2') $$, '42501', 'owner_only', 'never another admin');
select throws_ok($$ select pg_temp.off('e1') $$, 'P0001', 'yourself', 'never themselves');
select throws_ok($$ select public.deactivate_member(pg_temp.u('b0'), pg_temp.u('e5'), 'Gone quiet, made up.') $$, '42501', 'not_allowed', 'nor anyone in the other group');
select throws_ok($$ select public.reactivate_member(pg_temp.u('a0'), pg_temp.u('e3'), null) $$, '42501', 'not_allowed', 'bringing back stays the owner''s');
select is((select count(*)::int from public.member_deactivations where user_id = pg_temp.u('e3')), 0, 'and so does reading why someone is away');
select throws_ok($$ select * from private.deactivate_people $$, '42501', null, 'nobody reads the list of names');
select pg_temp.act_as('e2');
select ok(not public.can_deactivate_members(pg_temp.u('a0')), 'another admin can''t');
select throws_ok($$ select pg_temp.off('e5') $$, '42501', 'not_allowed', 'and is refused');
select pg_temp.act_as('e4');
select ok(not public.can_deactivate_members(pg_temp.u('a0')), 'a name on the list who isn''t an admin can''t');
select throws_ok($$ select pg_temp.off('e5') $$, '42501', 'not_allowed', 'and is refused');
reset role;
select is((select actor_id from public.audit_log where action = 'membership.deactivated' and target_id = pg_temp.u('e3')), pg_temp.u('e1'), 'the audit log says who did it');
update public.memberships set role = 'member' where space_id = pg_temp.u('a0') and user_id = pg_temp.u('e1');
select pg_temp.act_as('e1');
select throws_ok($$ select pg_temp.off('e5') $$, '42501', 'not_allowed', 'no longer an admin: no longer able to');
select pg_temp.act_as('e0');
select lives_ok($$ select public.reactivate_member(pg_temp.u('a0'), pg_temp.u('e3'), null) $$, 'the owner brings them back');
reset role;
select ok(not has_function_privilege('anon', 'public.can_deactivate_members(uuid)', 'execute'), 'signed-out visitors can''t ask');
select * from finish();
rollback;
