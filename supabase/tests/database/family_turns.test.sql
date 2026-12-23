-- FAMILY-TURNS: adding, moving and pairing each take the family's turn, so two admins at once are counted one after the
-- other. A race needs two sessions, so it was run by hand (#27, 23 Dec); here, that each call holds the lock. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(7);
create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('fa700000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid $$;
create function pg_temp.turn(p_family uuid) returns boolean language sql as $$
  select exists (select 1 from pg_locks where locktype = 'advisory' and pid = pg_backend_pid() and granted
     and ((classid::bigint << 32) | objid::bigint) = hashtextextended('family-places:' || p_family, 0)) $$;
insert into auth.users (id, email) select pg_temp.u(n::text), 'turns' || n || '@example.test' from generate_series(1, 13) n;
update public.profiles set gender = 'sister', first_name = 'T' where id in (select pg_temp.u(n::text) from generate_series(1, 13) n);
insert into public.spaces (id, slug, name) values (pg_temp.u('a0'), 'turns', 'Turns');
insert into public.memberships (space_id, user_id, role) select pg_temp.u('a0'), pg_temp.u(n::text), (case when n = 1 then 'owner' else 'member' end)::public.space_role from generate_series(1, 13) n;
insert into public.buddy_families (id, space_id, name) values (pg_temp.u('f1'), pg_temp.u('a0'), 'One'), (pg_temp.u('f2'), pg_temp.u('a0'), 'Two'), (pg_temp.u('f3'), pg_temp.u('a0'), 'Three');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) select pg_temp.u('a0'), pg_temp.u('f3'), pg_temp.u(n::text), current_date - 5 from generate_series(4, 5) n;
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('1'), 'role', 'authenticated', 'aal', 'aal2')::text, true);

select lives_ok($$ select public.add_family_member(pg_temp.u('f1'), pg_temp.u('2')) $$, 'TURNS-1: adding a member still works');
select ok(pg_temp.turn(pg_temp.u('f1')), 'TURNS-2: and takes the family''s turn');
select lives_ok($$ select public.move_family_member(pg_temp.u('2'), pg_temp.u('f2'), 'A better fit') $$, 'TURNS-3: moving still works');
select ok(pg_temp.turn(pg_temp.u('f2')), 'TURNS-4: and takes the turn of the family they join');
select lives_ok($$ select public.set_buddy_pair(pg_temp.u('f3'), pg_temp.u('4'), pg_temp.u('5')) $$, 'TURNS-5: pairing still works');
select ok(pg_temp.turn(pg_temp.u('f3')), 'TURNS-6: and takes the family''s turn');
-- Someone who may not do this holds nobody up.
insert into public.buddy_families (id, space_id, name) values (pg_temp.u('f4'), pg_temp.u('a0'), 'Four');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('3'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
do $$ begin perform public.add_family_member(pg_temp.u('f4'), pg_temp.u('6')); exception when others then null; end $$;
select ok(not pg_temp.turn(pg_temp.u('f4')), 'TURNS-7: a member who isn''t an admin never takes it');
select * from finish();
rollback;
