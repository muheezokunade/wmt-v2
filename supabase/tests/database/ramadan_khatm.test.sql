-- RAMADAN: a family's khatm and the last ten nights (Claude 4's plan, accepted 26 Dec 22:35 with four additions).
-- Made-up people in their own group, in UTC. Ramadan 1448 is 8 February to 8 March 2027 (29 days). Rolls back.
--   The Falah family has 12 (nothing assumes ten): k1 Amina, k2 Bilal, k3 Khadija (a sister), k4 Hamza, k5 Idris,
--   k6 Yusuf, k7 to k12. The Noor family has n1 Maryam. The Sabr family has one: s1 Zainab.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(46);

create function pg_temp.u(p text) returns uuid language sql immutable as $$ select md5('ramadan-khatm:' || p)::uuid $$;
create function pg_temp.act_as(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p date) returns void language sql as $$ select set_config('wmt.test_now', (p::text || ' 12:00+00'), true) is null $$;
create function pg_temp.r(p text) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.act_as(p);
  v := public.my_ramadan(pg_temp.u('a0'));
  reset role;
  return v;
end $$;
create function pg_temp.call(p text, f text, variadic args text[] default '{}') returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.act_as(p);
  execute format('select public.%I(%s)', f, array_to_string(array_prepend(quote_literal(pg_temp.u('a0')), (select coalesce(array_agg(quote_literal(a)), '{}') from unnest(args) a)), ', ')) into v;
  reset role;
  return v;
end $$;
create function pg_temp.khatm(p text) returns text language sql as $$ select pg_temp.r(p) -> 'khatm' ->> 'id' $$;
create function pg_temp.state(p text, j int) returns jsonb language sql as $$ select pg_temp.r(p) -> 'khatm' -> 'juz' -> (j - 1) $$;
create function pg_temp.row(p text, j int) returns public.quran_khatm_juz language sql as $$
  select * from public.quran_khatm_juz where user_id = pg_temp.u(p) and juz = j order by taken_at desc limit 1 $$;
grant execute on all functions in schema pg_temp to authenticated;

insert into auth.users (id, email)
select pg_temp.u(k), 'rk-' || k || '@example.test' from unnest(array['k1','k2','k3','k4','k5','k6','k7','k8','k9','k10','k11','k12','n1','s1']) k;
update public.profiles set first_name = x.name
  from (values ('k1', 'Amina'), ('k2', 'Bilal'), ('k3', 'Khadija'), ('k4', 'Hamza'), ('k5', 'Idris'), ('k6', 'Yusuf'),
               ('n1', 'Maryam'), ('s1', 'Zainab')) x(k, name)
 where id = pg_temp.u(x.k);
update public.profiles set gender = 'sister' where id = pg_temp.u('k3');
insert into public.spaces (id, slug, name) values (pg_temp.u('a0'), 'ramadan-khatm-test', 'Ramadan khatm test');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values (pg_temp.u('a0'), 'UTC', false)
  on conflict (space_id) do update set default_time_zone = 'UTC', use_member_time_zone = false;
insert into public.memberships (space_id, user_id, created_at)
select pg_temp.u('a0'), pg_temp.u(k), '2027-01-01' from unnest(array['k1','k2','k3','k4','k5','k6','k7','k8','k9','k10','k11','k12','n1','s1']) k;
insert into public.buddy_families (id, space_id, name) values
  (pg_temp.u('f1'), pg_temp.u('a0'), 'Falah'), (pg_temp.u('f2'), pg_temp.u('a0'), 'Noor'), (pg_temp.u('f3'), pg_temp.u('a0'), 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select pg_temp.u('a0'), pg_temp.u('f1'), pg_temp.u('k' || i), '2027-01-01'::date from generate_series(1, 12) i
union all select pg_temp.u('a0'), pg_temp.u('f2'), pg_temp.u('n1'), '2027-01-01'
union all select pg_temp.u('a0'), pg_temp.u('f3'), pg_temp.u('s1'), '2027-01-01';

-- Starting ----------------------------------------------------------------------------------------------------------------
select pg_temp.at('2027-01-31');
select throws_ok($$ select pg_temp.call('k1', 'start_family_khatm') $$, 'P0001', 'not_yet', 'RK-1: a khatm can''t start more than 7 days before 1 Ramadan');
select pg_temp.at('2027-02-01');
select ok(pg_temp.call('k1', 'start_family_khatm') -> 'khatm' ->> 'id' is not null, 'RK-2: any member of the family starts it, 7 days before');
select is(pg_temp.call('k2', 'start_family_khatm') -> 'khatm' ->> 'id', pg_temp.khatm('k1'), 'RK-3: a second start gets the first');
select is((select count(*)::int from public.quran_readings where family_id = pg_temp.u('f1') and kind = 'family_khatm'), 1, 'RK-4: one a Ramadan for each family');
select results_eq($$ select (x ->> 'juz')::int, x ->> 'state' from jsonb_array_elements(pg_temp.r('k1') -> 'khatm' -> 'juz') x $$,
  $$ select g, 'open' from generate_series(1, 30) g $$, 'RK-5: thirty juz, 1 to 30, all open');
select is(pg_temp.r('k1') -> 'ramadan', '{"year": 1448, "day_no": null, "ends_on": "2027-03-08", "starts_on": "2027-02-08", "days_to_go": 7, "taking_open": true}'::jsonb,
  'RK-6: the expected dates and the days to go');
select is(pg_temp.r('k1') -> 'nights' -> 0, '{"odd": true, "night": 21, "evening_of": "2027-02-27"}'::jsonb,
  'RK-7: the 21st night begins the evening before the 21st day');
select is(jsonb_array_length(pg_temp.r('k1') -> 'nights'), 9, 'RK-8: a 29-day Ramadan has nine of the last ten nights (21 to 29)');

-- Taking ----------------------------------------------------------------------------------------------------------------
select pg_temp.call('k1', 'take_juz', pg_temp.khatm('k1'), '1');
select is(pg_temp.r('k1') -> 'khatm' -> 'mine', '{"juz": 1, "to": 21, "from": 1, "upto": 0, "freed": false, "can_take_back": false}'::jsonb,
  'RK-9: their juz, with its pages from the Mushaf''s table');
select is(pg_temp.state('k2', 1), '{"juz": 1, "state": "reading"}'::jsonb, 'RK-10: everyone else sees "reading", with no name and no id');
select is(pg_temp.state('k1', 1), '{"juz": 1, "state": "reading"}'::jsonb, 'RK-11: in the 30 rows, even their own juz carries nothing more');
select throws_ok($$ select pg_temp.call('k2', 'take_juz', pg_temp.khatm('k1'), '1') $$, 'P0001', 'juz_taken', 'RK-12: a taken juz can''t be taken');
select throws_ok($$ select pg_temp.call('k1', 'take_juz', pg_temp.khatm('k1'), '2') $$, 'P0001', 'one_at_a_time', 'RK-13: one juz at a time');
select throws_ok($$ select pg_temp.call('k1', 'mark_juz', pg_temp.khatm('k1'), '1', '5') $$, 'P0001', 'not_started', 'RK-14: reading counts from 1 Ramadan');
select ok(not exists (select 1 from jsonb_array_elements(pg_temp.r('k2') -> 'khatm' -> 'juz') x, jsonb_object_keys(x) k where k not in ('juz', 'state', 'name'))
          and pg_temp.r('k2')::text !~ 'taken', 'RK-15: nothing in it says who took a juz, or when');

-- Reading -----------------------------------------------------------------------------------------------------------------
select pg_temp.at('2027-02-08');
select pg_temp.call('k1', 'mark_juz', pg_temp.khatm('k1'), '1', '10');
select is((pg_temp.r('k1') -> 'khatm' -> 'mine' ->> 'upto')::int, 10, 'RK-16: how far they have read');
select is((select other_pages || '|' || pages from public.quran_reading_days where user_id = pg_temp.u('k1') and day = '2027-02-08'), '10|0',
  'RK-17: the juz''s pages count in other_pages, and never as khatm pages');
select pg_temp.call('k1', 'mark_juz', pg_temp.khatm('k1'), '1', '6');
select is((select other_pages from public.quran_reading_days where user_id = pg_temp.u('k1') and day = '2027-02-08'), 10,
  'RK-18: only forward, and a page counts once');
select pg_temp.call('k1', 'mark_juz', pg_temp.khatm('k1'), '1', '21');
select is(pg_temp.state('k2', 1), '{"juz": 1, "name": "Amina", "state": "finished"}'::jsonb, 'RK-19: the last page finishes it, by name');
select is((pg_temp.r('k2') -> 'khatm' ->> 'finished')::int, 1, 'RK-20: the count finished');
select ok(pg_temp.call('k1', 'take_juz', pg_temp.khatm('k1'), '2') -> 'khatm' -> 'mine' ->> 'juz' = '2', 'RK-21: finished, they can take the next');
select pg_temp.call('k1', 'give_back_juz', pg_temp.khatm('k1'));

-- Three counting days ----------------------------------------------------------------------------------------------------
select pg_temp.call('k2', 'take_juz', pg_temp.khatm('k1'), '3');
select pg_temp.call('k2', 'mark_juz', pg_temp.khatm('k1'), '3', '44');           -- juz 3 is pages 42 to 61
select pg_temp.call('k3', 'take_juz', pg_temp.khatm('k1'), '4');
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u('k3'), '2027-02-09', '2027-02-12');
select pg_temp.at('2027-02-11');
select is(private.free_stale_juz(), 0, 'RK-22: two days with nothing read: still theirs');
select pg_temp.at('2027-02-12');
select is(private.free_stale_juz(), 1, 'RK-23: three: the juz opens again');
select is(((pg_temp.row('k2', 3)).freed_why, (pg_temp.row('k2', 3)).upto_page)::text, '(stale,44)', 'RK-24: what was read is kept');
select is(pg_temp.r('k2') -> 'khatm' -> 'mine', '{"juz": 3, "to": 61, "from": 42, "upto": 44, "freed": true, "can_take_back": true}'::jsonb,
  'RK-25: only they see "This juz is open again", and may take it back');
select is(pg_temp.state('k4', 3), '{"juz": 3, "state": "open"}'::jsonb, 'RK-26: the family sees it open, and nothing more');
select is((pg_temp.row('k3', 4)).freed_at, null, 'RK-27: excused days don''t count: the sister''s juz is still hers');
select pg_temp.at('2027-02-14');
select is(private.free_stale_juz(), 1, 'RK-28: the 8th, 12th and 13th count, so it opens on the 14th');
select is(pg_temp.state('k4', 4), '{"juz": 4, "state": "open"}'::jsonb, 'RK-29: and nobody sees that she was excused');

select pg_temp.call('k2', 'take_juz_back', pg_temp.khatm('k1'));
select is((pg_temp.r('k2') -> 'khatm' -> 'mine' ->> 'upto')::int, 44, 'RK-30: taken back, it carries on from where they were');
select pg_temp.call('k2', 'give_back_juz', pg_temp.khatm('k1'));
select is(jsonb_typeof(pg_temp.r('k2') -> 'khatm' -> 'mine'), 'null', 'RK-31: given back, it isn''t shown as "open again"');
select pg_temp.call('k4', 'take_juz', pg_temp.khatm('k1'), '3');
select throws_ok($$ select pg_temp.call('k2', 'take_juz', pg_temp.khatm('k1'), '3') $$, 'P0001', 'juz_taken',
  'RK-32: once someone else has it, it can''t be taken back');

-- Leaving and moving -------------------------------------------------------------------------------------------------------
select pg_temp.call('k5', 'take_juz', pg_temp.khatm('k1'), '5');
select pg_temp.call('k6', 'take_juz', pg_temp.khatm('k1'), '6');
select pg_temp.call('k6', 'mark_juz', pg_temp.khatm('k1'), '6', (select to_page from private.juz_pages(6))::text);
update public.buddy_family_members set left_on = '2027-02-14' where user_id in (pg_temp.u('k5'), pg_temp.u('k6'));
select is(pg_temp.state('k1', 5), '{"juz": 5, "state": "open"}'::jsonb, 'RK-33: leaving the family opens their unfinished juz at once');
select is(pg_temp.state('k1', 6), '{"juz": 6, "name": "Yusuf", "state": "finished"}'::jsonb, 'RK-34: a finished juz stays finished, with the name');
select is(jsonb_typeof(pg_temp.r('k5') -> 'khatm'), 'null', 'RK-35: and they no longer see the reading');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values (pg_temp.u('a0'), pg_temp.u('f2'), pg_temp.u('k5'), '2027-02-14');
select pg_temp.call('n1', 'start_family_khatm');
select is(pg_temp.call('k5', 'take_juz', pg_temp.khatm('n1'), '5') -> 'khatm' -> 'mine' ->> 'juz', '5', 'RK-36: the new family''s khatm is theirs to join');
select is((pg_temp.r('n1') -> 'khatm' ->> 'finished')::int, 0, 'RK-37: another family''s khatm is its own');
select throws_ok($$ select pg_temp.call('n1', 'take_juz', pg_temp.khatm('k1'), '9') $$, '42501', 'not_your_khatm', 'RK-38: nobody acts in another family''s');
update public.memberships set status = 'left' where user_id = pg_temp.u('k4');
select is(pg_temp.state('k1', 3), '{"juz": 3, "state": "open"}'::jsonb, 'RK-39: leaving the Space opens it too');

-- Twelve, and one --------------------------------------------------------------------------------------------------------
select pg_temp.call(k, 'take_juz', pg_temp.khatm('k1'), (20 + n)::text)
  from unnest(array['k1', 'k2', 'k3', 'k7', 'k8', 'k9', 'k10', 'k11', 'k12']) with ordinality x (k, n);
select is((select count(*)::int from jsonb_array_elements(pg_temp.r('k1') -> 'khatm' -> 'juz') x where x ->> 'state' = 'reading'), 9,
  'RK-40: a family of twelve, each with a juz');
select pg_temp.call('s1', 'start_family_khatm');
do $$ begin
  for j in 1 .. 30 loop
    perform pg_temp.call('s1', 'take_juz', pg_temp.khatm('s1'), j::text);
    perform pg_temp.call('s1', 'mark_juz', pg_temp.khatm('s1'), j::text, (select to_page from private.juz_pages(j))::text);
  end loop;
end $$;
select is(pg_temp.r('s1') -> 'khatm' -> 'together', '["Zainab"]'::jsonb, 'RK-41: a family of one finishes the Qur''an together too');
select is((select other_pages from public.quran_reading_days where user_id = pg_temp.u('s1') and day = '2027-02-14'), 604,
  'RK-42: 604 pages, each once');

-- A moved 1 Ramadan --------------------------------------------------------------------------------------------------------
update private.ramadan_periods set starts_on = '2027-02-09', ends_on = '2027-03-09' where hijri_year = 1448;
select is(pg_temp.r('k1') -> 'nights' -> 0 ->> 'evening_of', '2027-02-28', 'RK-43: a moved 1 Ramadan moves the last ten nights');
select is((pg_temp.r('k1') -> 'ramadan' ->> 'day_no')::int, 6, 'RK-44: and the khatm''s days');

-- Who can see what ----------------------------------------------------------------------------------------------------------
select pg_temp.act_as('k2');
select is((select count(*)::int from public.quran_khatm_juz where user_id <> pg_temp.u('k2')), 0, 'RK-45: a member reads only their own juz rows');
reset role;
select ok(pg_get_functiondef('public.export_my_data()'::regprocedure) ~ 'quran_khatm_juz' and pg_get_functiondef('private.a06_nightly(boolean, boolean)'::regprocedure) ~ 'free_stale_juz',
  'RK-46: the data download has them, and the nightly job frees stale juz');

select * from finish();
rollback;
