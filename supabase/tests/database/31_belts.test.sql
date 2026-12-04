-- G-04: belts by XP. Done when: a member crossing 4,000 XP is promoted to Green at once; nobody
-- loses a belt. Also the celebration until seen, and privacy. Own rows only (F-09).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(9);

insert into auth.users (id, email) values
  ('a4000000-0000-4000-8000-0000000000e1', 'g4-u1@example.test'),
  ('a4000000-0000-4000-8000-0000000000e2', 'g4-u2@example.test');
insert into public.spaces (id, slug, name) values ('a4000000-0000-4000-8000-0000000000a1', 'g4-belts', 'Belts');
insert into public.space_settings (space_id) values ('a4000000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id) values
  ('a4000000-0000-4000-8000-0000000000a1', 'a4000000-0000-4000-8000-0000000000e1'),
  ('a4000000-0000-4000-8000-0000000000a1', 'a4000000-0000-4000-8000-0000000000e2');

create function pg_temp.earn(p_user text, p_xp int, p_key text) returns void language sql as $$
  insert into public.xp_ledger (space_id, user_id, amount, reason, key)
  values ('a4000000-0000-4000-8000-0000000000a1', p_user::uuid, p_xp, 'test', p_key)
$$;
create function pg_temp.belts(p_user text) returns text language sql as $$
  select string_agg(belt, ',' order by rank) from public.member_belts
   where space_id = 'a4000000-0000-4000-8000-0000000000a1' and user_id = p_user::uuid
$$;
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

select pg_temp.earn('a4000000-0000-4000-8000-0000000000e1', 900, 'a');
select is(pg_temp.belts('a4000000-0000-4000-8000-0000000000e1'), 'white', 'under 1,000 XP: White');
select pg_temp.earn('a4000000-0000-4000-8000-0000000000e1', 200, 'b');
select is(pg_temp.belts('a4000000-0000-4000-8000-0000000000e1'), 'white,yellow', 'crossing 1,000: Yellow at once');
select pg_temp.earn('a4000000-0000-4000-8000-0000000000e1', 3000, 'c');
select is(pg_temp.belts('a4000000-0000-4000-8000-0000000000e1'), 'white,yellow,green', 'crossing 4,000: Green at once');

select pg_temp.act_as('a4000000-0000-4000-8000-0000000000e1');
select results_eq($$ select public.my_belt('a4000000-0000-4000-8000-0000000000a1') ->> 'belt',
                            public.my_belt('a4000000-0000-4000-8000-0000000000a1') -> 'unseen' ->> 'belt' $$,
  $$ values ('green', 'green') $$, 'her belt is Green, with the celebration waiting');
select public.mark_belt_seen('a4000000-0000-4000-8000-0000000000a1', 'green');
select is(public.my_belt('a4000000-0000-4000-8000-0000000000a1') ->> 'unseen', null, 'seen once, it doesn''t show again (Yellow too)');
select pg_temp.act_as('a4000000-0000-4000-8000-0000000000e2');
select is((select count(*)::int from public.member_belts where user_id = 'a4000000-0000-4000-8000-0000000000e1'), 0,
  'another member can''t read her belts');
reset role;

-- A corrected day takes XP away (a reversing row): the belt stays.
select pg_temp.earn('a4000000-0000-4000-8000-0000000000e1', -500, 'c:c1');
select is((select xp from public.member_stats where user_id = 'a4000000-0000-4000-8000-0000000000e1'), 3600, 'XP falls below 4,000');
select pg_temp.act_as('a4000000-0000-4000-8000-0000000000e1');
select is(public.my_belt('a4000000-0000-4000-8000-0000000000a1') ->> 'belt', 'green', 'but no demotion: still Green');
reset role;
select is((select count(*)::int from public.member_belts where user_id = 'a4000000-0000-4000-8000-0000000000e1'), 3,
  'and no belt row is removed or added twice');

select * from finish();
rollback;
