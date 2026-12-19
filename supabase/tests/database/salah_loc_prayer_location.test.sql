-- SALAH-LOC (Muheez, 18 Dec): prayer times from the phone's location. Done when:
--   only a position rounded to 2 decimals (about 1 km) can be kept, even if a client sends more;
--   it's her own: nobody else, not even someone in her Space, can read, add, change or remove it, and members write
--   only through save_prayer_location and clear_prayer_location (no table-wide write or truncate, F19-R6);
--   anon can't touch it; it's in Download my data; deleting the account deletes it.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(15);

insert into auth.users (id, email) values
  ('5a100000-0000-4000-8000-0000000000a1', 'salah-loc-a@example.test'),
  ('5a100000-0000-4000-8000-0000000000b1', 'salah-loc-b@example.test');
insert into public.spaces (id, slug, name) values ('5a100000-0000-4000-8000-000000000001', 'salah-loc', 'SALAH-LOC');
insert into public.memberships (space_id, user_id) values
  ('5a100000-0000-4000-8000-000000000001', '5a100000-0000-4000-8000-0000000000a1'),
  ('5a100000-0000-4000-8000-000000000001', '5a100000-0000-4000-8000-0000000000b1');

create function pg_temp.act_as(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '5a100000-0000-4000-8000-0000000000' || p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

select ok((select relrowsecurity from pg_class where oid = 'public.prayer_locations'::regclass), 'SALAH-LOC: row level security is on');
select ok(not has_table_privilege('anon', 'public.prayer_locations', 'select, insert, update, delete'), 'SALAH-LOC: anon can''t touch it');
select ok(not has_table_privilege('authenticated', 'public.prayer_locations', 'insert, update, delete, truncate'),
  'SALAH-LOC: members have no table-wide write or truncate grant (F19-R6): writes go through the two functions');

-- A saves where she is. Her client sends more decimals than it should: it's kept at 2.
select pg_temp.act_as('a1');
select public.save_prayer_location(6.524379, 3.379206, 'Africa/Lagos');
select is((select lat::text || ',' || lng::text from public.prayer_locations), '6.52,3.38', 'SALAH-LOC: only 2 decimals are kept (about 1 km)');
select is((select label from public.prayer_locations), 'Near you', 'SALAH-LOC: the label is a plain "Near you", not an address');
select throws_ok($$ insert into public.prayer_locations (user_id, lat, lng) values ('5a100000-0000-4000-8000-0000000000b1', 6.5, 3.4) $$,
  '42501', null, 'SALAH-LOC: she can''t write the table directly');
select throws_ok($$ select public.save_prayer_location(91, 3.4, null) $$, '23514', null, 'SALAH-LOC: a latitude past 90 is refused');
select throws_ok($$ select public.save_prayer_location(6.5, 3.4, 'not a zone; drop table x') $$, '23514', null, 'SALAH-LOC: only a time-zone name is kept as tz');

-- B shares her Space, but her location isn't his to see or change: his own calls only ever touch his own row.
select pg_temp.act_as('b1');
select is((select count(*)::int from public.prayer_locations), 0, 'SALAH-LOC: someone in her Space can''t see it');
select public.save_prayer_location(0, 0, null);
select public.clear_prayer_location();
select throws_ok($$ truncate public.prayer_locations $$, '42501', null, 'SALAH-LOC: nor empty the table');
reset role;
select is((select lat::text from public.prayer_locations where user_id = '5a100000-0000-4000-8000-0000000000a1'), '6.52',
  'SALAH-LOC: nor change or remove hers');

-- A moves: her row is updated. "Stop using my location" (or a typed city) removes it.
select pg_temp.act_as('a1');
select public.save_prayer_location(9.06, 7.49, 'Africa/Lagos');
select is((select count(*)::int || ' ' || lat::text from public.prayer_locations group by lat), '1 9.06', 'SALAH-LOC: saving again updates her one row');
select public.clear_prayer_location();
select is((select count(*)::int from public.prayer_locations), 0, 'SALAH-LOC: and clearing removes it');
select public.save_prayer_location(9.06, 7.49, null);
reset role;

select ok(pg_get_functiondef('public.export_my_data()'::regprocedure) like '%(''prayer_locations'',%user_id = $1%',
  'SALAH-LOC: it''s in Download my data');
delete from auth.users where id = '5a100000-0000-4000-8000-0000000000a1';
select is((select count(*)::int from public.prayer_locations where user_id = '5a100000-0000-4000-8000-0000000000a1'), 0,
  'SALAH-LOC: deleting her account deletes it');

select * from finish();
rollback;
