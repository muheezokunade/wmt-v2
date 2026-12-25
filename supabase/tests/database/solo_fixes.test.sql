-- 20270222860000 SOLO, the Reviewer's three fixes (#830 08:12), each written to fail first:
--   1. not kept, a pair ends wherever it is: a buddy outside the family, or a solo member put in a family;
--   2. a pair made the day someone leaves takes no family they're leaving;
--   3. a kept pair that ends up in one family gets that family (moved into it, or added to it from Families).
-- Made-up people in a group of their own; the evening is Wed 23 Dec, 9pm in Lagos.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(12);

create function pg_temp.u(k text) returns uuid language sql immutable as $$
  select ('86300000-0000-4000-8000-' || lpad(k, 12, '0'))::uuid $$;
set local session_replication_role = replica;
insert into auth.users (id, email) select pg_temp.u(k::text), 'solo3-' || k || '@example.test' from generate_series(40, 55) k;
insert into public.spaces (id, slug, name) values (pg_temp.u('900'), 'solo-fixes', 'SOLO fixes, disposable');
insert into public.space_settings (space_id) values (pg_temp.u('900'));
insert into public.profiles (id, first_name, gender, time_zone, family_visibility_at)
  select pg_temp.u(k::text), 'Test ' || k, case when k = 40 then 'brother' else 'sister' end, 'Africa/Lagos', now() from generate_series(40, 55) k
  on conflict (id) do update set first_name = excluded.first_name, gender = excluded.gender, time_zone = excluded.time_zone;
insert into public.memberships (space_id, user_id, role, status, created_at, solo_since)
  select pg_temp.u('900'), pg_temp.u(k::text), case when k = 40 then 'owner' else 'member' end::space_role, 'active', '2026-11-01',
         case when k in (45, 47, 49) then date '2026-12-01' end
    from generate_series(40, 55) k;
insert into public.buddy_families (id, space_id, name) values
  (pg_temp.u('901'), pg_temp.u('900'), 'G1'), (pg_temp.u('902'), pg_temp.u('900'), 'G2'), (pg_temp.u('903'), pg_temp.u('900'), 'G3');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
  select pg_temp.u('900'), pg_temp.u(f), pg_temp.u(k), '2026-12-01' from (values
    ('41', '901'), ('43', '901'), ('46', '901'), ('54', '901'), ('42', '902'), ('44', '902'), ('51', '902'), ('52', '902'), ('53', '902'),
    ('48', '903'), ('50', '903'), ('55', '903')) v(k, f);
create function pg_temp.pair(a text, b text, f text) returns void language sql as $$
  insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
  values (pg_temp.u('900'), case when f = '' then null else pg_temp.u(f) end, least(pg_temp.u(a), pg_temp.u(b)), greatest(pg_temp.u(a), pg_temp.u(b)), 'buddy', '2026-12-01') $$;
select pg_temp.pair('41', '42', ''), pg_temp.pair('45', '46', ''), pg_temp.pair('47', '48', ''), pg_temp.pair('49', '50', ''),
       pg_temp.pair('54', '55', ''), pg_temp.pair('51', '53', '902');
set local session_replication_role = origin;

create function pg_temp.act(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.buddy(k text) returns uuid language sql as $$ select private.current_buddy(pg_temp.u('900'), pg_temp.u(k)) $$;
create function pg_temp.fam(a text, b text) returns uuid language sql as $$
  select family_id from public.buddy_pairs where kind = 'buddy' and ended_on is null
     and member_a = least(pg_temp.u(a), pg_temp.u(b)) and member_b = greatest(pg_temp.u(a), pg_temp.u(b)) $$;
create temp table got (what text primary key, v jsonb);
grant all on got to authenticated;

-- 2. Noon: Test 51 is made solo (out of G2 from tomorrow) and paired at once with Test 52, who stays in G2.
select set_config('wmt.test_now', '2026-12-23 11:00+00', true);
select pg_temp.act(pg_temp.u('40'));
select public.set_member_solo(pg_temp.u('900'), pg_temp.u('51'), true);
select public.pair_buddies(pg_temp.u('900'), pg_temp.u('51'), pg_temp.u('52'), array[pg_temp.u('53')]);
reset role;
select is(pg_temp.fam('51', '52'), null, 'FIX-1: paired the day she leaves G2: the pair takes no family');

-- The evening.
select set_config('wmt.test_now', '2026-12-23 20:00+00', true);
select pg_temp.act(pg_temp.u('40'));
select public.move_family_member(pg_temp.u('41'), pg_temp.u('903'), 'Closer time zone');            -- 1: buddy outside, not kept
select public.move_family_member(pg_temp.u('45'), pg_temp.u('902'), 'Wants a family now');          -- 1: solo, not kept
select public.move_family_member(pg_temp.u('47'), pg_temp.u('903'), 'Joins her buddy''s family', true); -- 3: kept, into the buddy's family
select public.add_family_member(pg_temp.u('903'), pg_temp.u('49'));                                  -- 3: Families, no question
select public.remove_family_member(pg_temp.u('901'), pg_temp.u('54'));                               -- 1: buddy outside, not kept
reset role;
select is(pg_temp.fam('47', '48'), pg_temp.u('903'), 'FIX-2: kept and moved into the buddy''s family: the pair is that family''s');
select is(pg_temp.fam('49', '50'), pg_temp.u('903'), 'FIX-3: added from Families to the buddy''s family: kept, and the pair is that family''s');
select is(array[pg_temp.buddy('41'), pg_temp.buddy('45'), pg_temp.buddy('54')], array[pg_temp.u('42'), pg_temp.u('46'), pg_temp.u('55')],
  'FIX-4: the evening before, the pairs that end are still there');

-- The morning after.
select set_config('wmt.test_now', '2026-12-24 07:00+00', true);
select is(pg_temp.buddy('41'), null, 'FIX-5: moved, not kept, with a buddy in another family: the pair ends');
select is(pg_temp.buddy('42'), null, 'FIX-6: and for the buddy too');
select is(pg_temp.buddy('45'), null, 'FIX-7: a solo member put in a family, not kept: the pair ends');
select is(pg_temp.buddy('54'), null, 'FIX-8: taken out, not kept, with a buddy in another family: the pair ends');
select is(pg_temp.buddy('47'), pg_temp.u('48'), 'FIX-9: kept: still buddies');
select is(pg_temp.buddy('51'), pg_temp.u('52'), 'FIX-10: the pair made at noon holds');
select pg_temp.act(pg_temp.u('53'));
insert into got values ('53 sees', (select to_jsonb(count(*)) from public.buddy_pairs where pg_temp.u('51') in (member_a, member_b) and ended_on is null));
reset role;
select is((select v from got where what = '53 sees'), '0'::jsonb, 'FIX-11: the next day, a third member of G2 reads no row of the solo member''s pair');
-- This file's own group only: a database restored from staging can hold older pairs (the dry run of 25 December found one).
select is((select count(*)::int from public.buddy_pairs where space_id = pg_temp.u('900') and kind = 'buddy' and ended_on is null and family_id is not null
             and private.shared_place(pg_temp.u('900'), member_a, member_b) is distinct from family_id), 0,
  'FIX-12: every live pair with a family is that of both its members');
select * from finish();
rollback;
