-- M-PROFILES (#27): what the app may know about someone else. e1 owns the Space; e2 and e3 are buddies; e4 is a plain
-- member; e5 left; e6 is only in another Space, which e4 owns.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(13);

insert into auth.users (id, email) select ('af700000-0000-4000-8000-0000000000e' || n)::uuid, 'ppl-' || n || '@example.test' from generate_series(1, 6) n;
update public.profiles set first_name = 'Person ' || right(id::text, 1), gender = 'sister', time_zone = 'Europe/London', prayer_city = 'Leeds'
 where id::text like 'af700000-%';
insert into public.spaces (id, slug, name) values
  ('af700000-0000-4000-8000-0000000000a1', 'people-a', 'People A'), ('af700000-0000-4000-8000-0000000000a2', 'people-b', 'People B');
insert into public.memberships (space_id, user_id, role, status)
select 'af700000-0000-4000-8000-0000000000a1', ('af700000-0000-4000-8000-0000000000e' || n)::uuid,
       (case n when 1 then 'owner' else 'member' end)::public.space_role, (case n when 5 then 'left' else 'active' end)
  from generate_series(1, 5) n;
insert into public.memberships (space_id, user_id, role) values
  ('af700000-0000-4000-8000-0000000000a2', 'af700000-0000-4000-8000-0000000000e4', 'owner'),
  ('af700000-0000-4000-8000-0000000000a2', 'af700000-0000-4000-8000-0000000000e6', 'member');
insert into public.buddy_families (id, space_id, name) values ('af700000-0000-4000-8000-0000000000b1', 'af700000-0000-4000-8000-0000000000a1', 'Family');
insert into public.buddy_pairs (id, space_id, family_id, member_a, member_b, started_on) values
  ('af700000-0000-4000-8000-0000000000c1', 'af700000-0000-4000-8000-0000000000a1', 'af700000-0000-4000-8000-0000000000b1',
   'af700000-0000-4000-8000-0000000000e2', 'af700000-0000-4000-8000-0000000000e3', current_date);

create function pg_temp.act_as(p_n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'af700000-0000-4000-8000-0000000000e' || p_n, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
-- "2:Person 2,sister,Europe/London" for each person asked about that the caller may see.
create function pg_temp.seen(variadic p_ns int[]) returns text language sql as $$
  select string_agg(right(id::text, 1) || ':' || concat_ws(',', first_name, coalesce(gender, '-'), coalesce(time_zone, '-')), ' ' order by id)
    from public.people((select array_agg(('af700000-0000-4000-8000-0000000000e' || n)::uuid) from unnest(p_ns) n)) $$;

select pg_temp.act_as(2);
select is(pg_temp.seen(4), '4:Person 4,-,-', 'M-PROFILES-1: another member is a first name and nothing else');
select is(pg_temp.seen(3), '3:Person 3,sister,-', 'M-PROFILES-2: my buddy is also Brother or Sister');
select is(pg_temp.seen(2), '2:Person 2,sister,Europe/London', 'M-PROFILES-3: I see my own');
select is(pg_temp.seen(5), null, 'M-PROFILES-4: nobody who left the Space');
select is(pg_temp.seen(6), null, 'M-PROFILES-5: nobody I share no Space with');
select pg_temp.act_as(3);
select is(pg_temp.seen(2), '2:Person 2,sister,-', 'M-PROFILES-6: it works from either side of the pair');
select pg_temp.act_as(1);
select is(pg_temp.seen(2, 3, 4, 5, 6), '2:Person 2,sister,Europe/London 3:Person 3,sister,Europe/London 4:Person 4,sister,Europe/London',
  'M-PROFILES-7: the owner sees names, Brother or Sister and time zones, in their own Space only');
select pg_temp.act_as(4);
select is(pg_temp.seen(6), '6:Person 6,sister,Europe/London', 'M-PROFILES-8: a member who owns another Space sees its members so');
select is(pg_temp.seen(2), '2:Person 2,-,-', 'M-PROFILES-9: but owning one Space gives nothing extra in another');
reset role;
update public.buddy_pairs set ended_on = current_date where id = 'af700000-0000-4000-8000-0000000000c1';
select pg_temp.act_as(2);
select is(pg_temp.seen(3), '3:Person 3,-,-', 'M-PROFILES-10: once a pair ends, only the first name is left');
select is((select count(*)::int from public.people('{}')), 0, 'M-PROFILES-11: asking about nobody returns nobody');
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select is(pg_temp.seen(2, 3), null, 'M-PROFILES-12: signed out sees nobody');
reset role;
select ok(not has_function_privilege('anon', 'public.people(uuid[])', 'execute'), 'M-PROFILES-13: anon can''t call it');
select * from finish();
rollback;
