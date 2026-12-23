-- PAIR-ENDED: when an admin's change of Brother or Sister ends a buddy pair, both are told, once. 1 owner, 2 and 3 a pair, 4 and 5 a pair.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(7);
create function pg_temp.u(n integer) returns uuid language sql as $$ select ('44de0000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
insert into auth.users (id, email) select pg_temp.u(n), 'ended-' || n || '@example.test' from generate_series(1, 5) n;
insert into public.spaces (id, slug, name) values (pg_temp.u(90), 'ended-a', 'A');
insert into public.space_settings (space_id) values (pg_temp.u(90)) on conflict do nothing;
insert into public.memberships (space_id, user_id, role) select pg_temp.u(90), pg_temp.u(n), (case n when 1 then 'owner' when 4 then 'admin' else 'member' end)::public.space_role from generate_series(1, 5) n;
update public.profiles set gender = 'sister' where id in (select pg_temp.u(n) from generate_series(1, 5) n);
insert into public.buddy_families (id, space_id, name) values (pg_temp.u(80), pg_temp.u(90), 'Sabr');
insert into public.buddy_pairs (id, space_id, family_id, member_a, member_b, started_on) values
  (pg_temp.u(70), pg_temp.u(90), pg_temp.u(80), pg_temp.u(2), pg_temp.u(3), current_date - 5),
  (pg_temp.u(71), pg_temp.u(90), pg_temp.u(80), pg_temp.u(4), pg_temp.u(5), current_date - 5);
create function pg_temp.be(n integer) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  set local role authenticated;
end $$;
create function pg_temp.told() returns text language sql security definer as $$
  select coalesce(string_agg(right(user_id::text, 1), ' ' order by user_id), 'nobody') from public.notifications where space_id = pg_temp.u(90) and title = 'Your buddy pair has ended' $$;
grant execute on all functions in schema pg_temp to authenticated;

select pg_temp.be(1);
select is(public.set_member_gender(pg_temp.u(90), pg_temp.u(2), 'sister'), 0, 'no change ends nothing');
select is(pg_temp.told(), 'nobody', 'and tells nobody');
select is(public.set_member_gender(pg_temp.u(90), pg_temp.u(2), 'brother'), 1, 'a change ends the pair');
select is(pg_temp.told(), '2 3', 'and tells both');
reset role;
select is((select distinct body from public.notifications where title = 'Your buddy pair has ended' and space_id = pg_temp.u(90)), 'An admin will pair you again soon, and we''ll tell you when.', 'in Muheez''s words, with no reason given');
select pg_temp.be(1);
select public.set_member_gender(pg_temp.u(90), pg_temp.u(2), 'sister');
select is(pg_temp.told(), '2 3', 'putting it back tells nobody again');
select pg_temp.be(4);
select public.set_member_gender(pg_temp.u(90), pg_temp.u(4), 'brother');
select is(pg_temp.told(), '2 3 5', 'an admin who changed their own already knows');
select * from finish();
rollback;
