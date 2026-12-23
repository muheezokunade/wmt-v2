-- FAMILY-TURNS: adding, moving and pairing each take the family's turn, so two admins at once are counted one after the
-- other. A race needs two sessions, so it was run by hand (#27, 23 Dec); here, that each call holds the lock. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(15);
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

-- A pair the admin hasn't seen is never ended. The page sends the pairs it showed as ending (p_ends).
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('1'), 'role', 'authenticated', 'aal', 'aal2')::text, true);
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) select pg_temp.u('a0'), pg_temp.u('f3'), pg_temp.u(n::text), current_date - 5 from generate_series(7, 8) n;
create temp table first_pair as select id from public.buddy_pairs where family_id = pg_temp.u('f3') and ended_on is null;
select throws_ok($$ select public.set_buddy_pair(pg_temp.u('f3'), pg_temp.u('4'), pg_temp.u('7'), 'buddy', '{}') $$, 'P0001', 'pair_changed',
  'TURNS-8: a buddy the admin hasn''t seen isn''t replaced');
select throws_ok($$ select public.set_buddy_pair(pg_temp.u('f3'), pg_temp.u('7'), pg_temp.u('5'), 'buddy', array[gen_random_uuid()]) $$, 'P0001', 'pair_changed',
  'TURNS-9: nor when the page showed a different pair, whichever side they are on');
select is((select count(*)::int from public.buddy_pairs p join first_pair f using (id) where p.ended_on is null), 1, 'TURNS-10: so the first pair is still there');
select lives_ok($$ select public.set_buddy_pair(pg_temp.u('f3'), pg_temp.u('7'), pg_temp.u('8'), 'buddy', '{}') $$, 'TURNS-11: two people with no buddy are paired');
select lives_ok($$ select public.set_buddy_pair(pg_temp.u('f3'), pg_temp.u('4'), pg_temp.u('5'), 'support', '{}') $$, 'TURNS-12: a support link ends nothing, so it is never refused');
select lives_ok($$ select public.set_buddy_pair(pg_temp.u('f3'), pg_temp.u('4'), pg_temp.u('7'), 'buddy',
  (select array_agg(id) from public.buddy_pairs where family_id = pg_temp.u('f3') and kind = 'buddy' and ended_on is null)) $$, 'TURNS-13: having seen both pairs, the admin can end them');
select is((select count(*)::int from public.buddy_pairs where family_id = pg_temp.u('f3') and kind = 'buddy' and ended_on is null), 1, 'TURNS-14: and one new pair is left');
select lives_ok($$ select public.set_buddy_pair(pg_temp.u('f3'), pg_temp.u('5'), pg_temp.u('8')) $$, 'TURNS-15: a page from before this, which sends nothing, still works');
select * from finish();
rollback;
