-- 20270222920000 SOLO (Muheez, 25 Dec; Reviewer, #830): a buddy without the same family. Made-up people in a group of their own.
-- Families F1 (a1, a2, a3 sisters; c1, c2 brothers) and F2 (b1, b2 sisters; d1, d2 brothers); s1 (a sister) and n1 (no family).
-- Now is Wed 23 Dec 2026, noon in Lagos.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(30);

create function pg_temp.u(k text) returns uuid language sql immutable as $$
  select ('86000000-0000-4000-8000-' || lpad(k, 12, '0'))::uuid $$;
set local session_replication_role = replica;
insert into auth.users (id, email) select pg_temp.u(k), 'solo-' || k || '@example.test'
  from unnest(array['1','11','12','13','14','15','21','22','23','24','31','41']) k;
insert into public.spaces (id, slug, name) values (pg_temp.u('900'), 'solo-test', 'SOLO, disposable');
insert into public.space_settings (space_id) values (pg_temp.u('900'));
insert into public.profiles (id, first_name, gender, time_zone, family_visibility_at)
  select pg_temp.u(k), n, g, 'Africa/Lagos', now() from (values
    ('1', 'Owner', 'brother'), ('11', 'Aisha', 'sister'), ('12', 'Amina', 'sister'), ('13', 'Asma', 'sister'), ('14', 'Caleb', 'brother'),
    ('15', 'Chidi', 'brother'), ('21', 'Bisi', 'sister'), ('22', 'Bola', 'sister'), ('23', 'Dayo', 'brother'), ('24', 'Dele', 'brother'),
    ('31', 'Sade', 'sister'), ('41', 'Nike', 'sister')) v(k, n, g)
  on conflict (id) do update set first_name = excluded.first_name, gender = excluded.gender, time_zone = excluded.time_zone;
insert into public.memberships (space_id, user_id, role, status, created_at)
  select pg_temp.u('900'), pg_temp.u(k), case k when '1' then 'owner' else 'member' end::space_role, 'active', '2026-11-01'
    from unnest(array['1','11','12','13','14','15','21','22','23','24','31','41']) k on conflict do nothing;
insert into public.buddy_families (id, space_id, name) values (pg_temp.u('901'), pg_temp.u('900'), 'F1'), (pg_temp.u('902'), pg_temp.u('900'), 'F2');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
  select pg_temp.u('900'), pg_temp.u(case when k < '20' then '901' else '902' end), pg_temp.u(k), '2026-12-01'
    from unnest(array['11','12','13','14','15','21','22','23','24']) k;
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  (pg_temp.u('900'), pg_temp.u('901'), least(pg_temp.u('11'), pg_temp.u('12')), greatest(pg_temp.u('11'), pg_temp.u('12')), 'buddy', '2026-12-01'),
  (pg_temp.u('900'), pg_temp.u('901'), least(pg_temp.u('14'), pg_temp.u('15')), greatest(pg_temp.u('14'), pg_temp.u('15')), 'buddy', '2026-12-01'),
  (pg_temp.u('900'), pg_temp.u('902'), least(pg_temp.u('23'), pg_temp.u('24')), greatest(pg_temp.u('23'), pg_temp.u('24')), 'buddy', '2026-12-01');
-- b1 has an action today, done: her % is 100.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
  values (pg_temp.u('950'), pg_temp.u('900'), pg_temp.u('21'), '2026-12-01', 'health', 'Walk', 30, 'days');
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, schedule, anchor, amount, effective_from)
  values (pg_temp.u('951'), pg_temp.u('900'), pg_temp.u('21'), pg_temp.u('950'), pg_temp.u('951'), 'Walk', 'daily', 'any_time', 1, '2026-12-01');
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  values (pg_temp.u('900'), pg_temp.u('951'), pg_temp.u('21'), '2026-12-23', true, '2026-12-23 08:00+00', gen_random_uuid());
set local session_replication_role = origin;
select set_config('wmt.test_now', '2026-12-23 11:00+00', true);

create function pg_temp.act(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.pair_of(a text, b text) returns public.buddy_pairs language sql as $$
  select * from public.buddy_pairs where member_a = least(pg_temp.u(a), pg_temp.u(b)) and member_b = greatest(pg_temp.u(a), pg_temp.u(b))
   order by started_on desc, created_at desc limit 1 $$;
create temp table got (what text primary key, v jsonb);
grant all on got to authenticated;

-- 1. Made solo: out of the family from tomorrow, the pair kept (without a family). Not waiting for a family.
select pg_temp.act(pg_temp.u('1'));
select public.set_member_solo(pg_temp.u('900'), pg_temp.u('12'), true);
select public.set_member_solo(pg_temp.u('900'), pg_temp.u('31'), true);
reset role;
insert into got values ('waiting', private.admin_waiting(pg_temp.u('900'), pg_temp.u('1')));
select is((select left_on from public.buddy_family_members where user_id = pg_temp.u('12')), '2026-12-24'::date, 'SOLO-1: made solo, out of the family from tomorrow');
select ok((select ended_on is null and family_id is null from pg_temp.pair_of('11', '12')), 'SOLO-2: the pair stays, as a pair without a family');
select is((select solo_since from public.memberships where user_id = pg_temp.u('31')), '2026-12-24'::date, 'SOLO-3: solo from tomorrow');
select is((select v ->> 'no_family' from got where what = 'waiting'), '1', 'SOLO-4: "no family" counts n1 only: never a solo member');
select is((select why from private.no_buddy(pg_temp.u('900')) where user_id = pg_temp.u('31')), 'pair', 'SOLO-5: a solo member with no buddy is waiting for one');
select is((select count(*) from private.no_buddy(pg_temp.u('900')) where user_id = pg_temp.u('41'))::int, 0, 'SOLO-6: n1 (no family, not solo) isn''t a buddy to pair yet');

-- 2. A pair anywhere: across families or with a solo member, family_id null; the same kind; one buddy each, never ended unseen.
select pg_temp.act(pg_temp.u('1'));
select public.pair_buddies(pg_temp.u('900'), pg_temp.u('31'), pg_temp.u('21'));
select throws_ok($$ select public.pair_buddies(pg_temp.u('900'), pg_temp.u('31'), pg_temp.u('14'), array[pg_temp.u('21')]) $$, 'mixed_gender_buddies', 'SOLO-8: sister with sister, brother with brother');
select throws_ok($$ select public.pair_buddies(pg_temp.u('900'), pg_temp.u('11'), pg_temp.u('21')) $$, 'P0001', 'pair_changed', 'SOLO-9: a pair the admin wasn''t shown is never ended');
select throws_ok($$ select public.pair_buddies(pg_temp.u('900'), pg_temp.u('41'), pg_temp.u('22')) $$, 'P0001', 'not_placed', 'SOLO-10: only someone in a family or solo');
reset role;
select ok((select ended_on is null and family_id is null from pg_temp.pair_of('31', '21')), 'SOLO-7: a solo member and a family member: a pair with no family');

-- 3. In one family, the family's pair, and it ends the other's pair wherever it is.
select pg_temp.act(pg_temp.u('1'));
select throws_ok($$ select public.set_buddy_pair(pg_temp.u('902'), pg_temp.u('21'), pg_temp.u('22'), 'buddy', '{}') $$, 'P0001', 'pair_changed',
  'SOLO-11: in a family too, a pair outside it the admin wasn''t shown isn''t ended');
select public.set_buddy_pair(pg_temp.u('902'), pg_temp.u('21'), pg_temp.u('22'), 'buddy', array[(pg_temp.pair_of('31', '21')).id]);
reset role;
select ok((select ended_on = '2026-12-23' from pg_temp.pair_of('31', '21')) and (select family_id = pg_temp.u('902') from pg_temp.pair_of('21', '22')),
  'SOLO-12: one buddy each: the pair outside ends, and the new one keeps its family');
select throws_ok($$ insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
                    values (pg_temp.u('900'), null, pg_temp.u('11'), pg_temp.u('13'), 'support', '2026-12-23') $$, '23514', null,
  'SOLO-13: a support link always has a family');

-- 4. What buddies see of each other, and nobody else.
select pg_temp.act(pg_temp.u('1'));
select public.pair_buddies(pg_temp.u('900'), pg_temp.u('31'), pg_temp.u('22'), array[pg_temp.u('21')]);
reset role;
select pg_temp.act(pg_temp.u('31'));
insert into got values ('s1 buddy', public.my_buddy(pg_temp.u('900'))), ('s1 day', public.my_day(pg_temp.u('900'))),
  ('s1 pairs', (select to_jsonb(count(*)) from public.buddy_pairs where pg_temp.u('31') in (member_a, member_b) and ended_on is null));
select public.nudge_family_member(pg_temp.u('900'), pg_temp.u('22'));
select throws_ok($$ select public.nudge_family_member(pg_temp.u('900'), pg_temp.u('23')) $$, 'P0001', 'not_in_your_family', 'SOLO-19: checking on anyone else outside the family is refused');
reset role;
select pg_temp.act(pg_temp.u('21'));
-- b1 was s1's buddy herself this morning, so that ended pair is hers to read; s1's pair with b2 (also in F2) is not.
insert into got values ('b1 sees', (select to_jsonb(count(*)) from public.buddy_pairs where pg_temp.u('31') in (member_a, member_b) and pg_temp.u('21') not in (member_a, member_b))),
  ('b1 family', public.family_space(pg_temp.u('900')));
reset role;
select is((select v -> 'solo' from got where what = 's1 buddy'), 'true'::jsonb, 'SOLO-14: my_buddy says she''s solo');
select is((select (v -> 'buddy') - 'pct' - 'must_left' from got where what = 's1 buddy'),
  jsonb_build_object('user_id', pg_temp.u('22'), 'first_name', 'Bola', 'same_family', false, 'family_name', null, 'day_in_family', false),
  'SOLO-15: her buddy, with no family name: a solo member sees nothing of the buddy''s family');
select is((select v -> 'buddy' from got where what = 's1 day'), (select v -> 'buddy' from got where what = 's1 buddy'), 'SOLO-16: my_day''s buddy is my_buddy''s, one source');
select is((select v from got where what = 's1 pairs'), '1'::jsonb, 'SOLO-17: the two members read their own pair row');
select is((select v from got where what = 'b1 sees'), '0'::jsonb, 'SOLO-18: the buddy''s family reads nothing of a solo member''s pair, not even that it''s there');
select ok((select not (v::text ~ pg_temp.u('31')::text) and not (v::text ~ 'Sade') from got where what = 'b1 family'), 'SOLO-20: the buddy''s family page never shows the solo member');
select ok((select family_id is null and to_id = pg_temp.u('22') from public.family_nudges where from_id = pg_temp.u('31')), 'SOLO-21: checking on a buddy outside the family is kept without a family');

-- 5. Moving and taking out: ends unless kept. Undoing solo keeps the pair. Joining a family ends solo.
select pg_temp.act(pg_temp.u('1'));
select public.move_family_member(pg_temp.u('14'), pg_temp.u('902'), 'Closer time zone', true);
select public.move_family_member(pg_temp.u('23'), pg_temp.u('901'), 'Closer time zone');
select public.remove_family_member(pg_temp.u('901'), pg_temp.u('11'), true);
select public.set_member_solo(pg_temp.u('900'), pg_temp.u('31'), false);
select public.add_family_member(pg_temp.u('902'), pg_temp.u('41'));
reset role;
select ok((select ended_on is null and family_id is null from pg_temp.pair_of('14', '15')), 'SOLO-22: moved, kept as buddies: the pair stays');
select ok((select ended_on = '2026-12-24' from pg_temp.pair_of('23', '24')), 'SOLO-23: moved, not kept: the pair ends, as before');
select ok((select ended_on is null and family_id is null from pg_temp.pair_of('11', '12')), 'SOLO-24: taken out, kept: the pair stays');
select ok((select solo_since is null from public.memberships where user_id = pg_temp.u('31')) and (select ended_on is null from pg_temp.pair_of('31', '22')),
  'SOLO-25: no longer solo: waiting for a family, and still buddies');
select public.set_member_solo(pg_temp.u('900'), pg_temp.u('41'), false);
select is((select solo_since from public.memberships where user_id = pg_temp.u('12')), '2026-12-24'::date, 'SOLO-26: the solo member a2 stays solo through the others'' changes');

-- 6. What runs by itself: a solo member's missed day owes her buddy a voice note, as in a family.
select private.sync_miss_items(pg_temp.u('900'), pg_temp.u('31'), '2026-12-22', true, private.current_buddy(pg_temp.u('900'), pg_temp.u('31')));
select ok(exists (select 1 from public.miss_items where member_id = pg_temp.u('31') and day = '2026-12-22' and kind = 'buddy_note'),
  'SOLO-27: a missed day owes the buddy a voice note, without a family');

-- 7. Only admins, and only members read.
select pg_temp.act(pg_temp.u('13'));
select throws_ok($$ select public.set_member_solo(pg_temp.u('900'), pg_temp.u('13'), true) $$, '42501', null, 'SOLO-28: only an admin sets solo');
select throws_ok($$ select public.pair_buddies(pg_temp.u('900'), pg_temp.u('13'), pg_temp.u('22')) $$, '42501', null, 'SOLO-29: only an admin pairs');
reset role;
select ok(not has_function_privilege('anon', 'public.my_buddy(uuid)', 'execute')
      and not has_function_privilege('authenticated', 'private.buddy_card(uuid,uuid,boolean)', 'execute'), 'SOLO-30: nobody signed out, and nobody the inner function');
select * from finish();
rollback;
