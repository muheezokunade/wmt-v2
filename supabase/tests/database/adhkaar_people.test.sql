-- ADHKAAR-PEOPLE: who the owner named is shown the adhkaar. Synthetic people: named member 1, member 2, named and gone 3.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(8);
create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('adc00000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid $$;
create function pg_temp.act_as(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
insert into auth.users (id, email) select pg_temp.u('e' || n), 'adc-' || n || '@example.test' from generate_series(1, 3) n;
insert into public.spaces (id, slug, name) values (pg_temp.u('a0'), 'adhkaar-people', 'Adhkaar'), (pg_temp.u('b0'), 'adhkaar-other', 'Other');
insert into public.memberships (space_id, user_id, role) select pg_temp.u('a0'), pg_temp.u('e' || n), 'member' from generate_series(1, 3) n;
insert into public.memberships (space_id, user_id, role) values (pg_temp.u('b0'), pg_temp.u('e1'), 'member');
insert into private.adhkaar_people (space_id, user_id) values (pg_temp.u('a0'), pg_temp.u('e1')), (pg_temp.u('a0'), pg_temp.u('e3'));
update public.memberships set status = 'deactivated' where space_id = pg_temp.u('a0') and user_id = pg_temp.u('e3');

select pg_temp.act_as('e1');
select ok(public.my_adhkaar(pg_temp.u('a0')), 'a member the owner named');
select ok(not public.my_adhkaar(pg_temp.u('b0')), 'not in another group of theirs');
select throws_ok($$ select * from private.adhkaar_people $$, '42501', null, 'nobody reads the list');
select throws_ok($$ insert into private.adhkaar_people (space_id, user_id) values (pg_temp.u('b0'), pg_temp.u('e1')) $$, '42501', null, 'nor adds to it');
select pg_temp.act_as('e2');
select ok(not public.my_adhkaar(pg_temp.u('a0')), 'another member');
select pg_temp.act_as('e3');
select ok(not public.my_adhkaar(pg_temp.u('a0')), 'named, but no longer active');
reset role;
select ok(not has_function_privilege('anon', 'public.my_adhkaar(uuid)', 'execute'), 'signed-out visitors can''t ask');
delete from public.profiles where id = pg_temp.u('e1');
select is((select count(*)::int from private.adhkaar_people where user_id = pg_temp.u('e1')), 0, 'the name goes with the account');
select * from finish();
rollback;
