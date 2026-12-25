-- 20270222860000 SOLO, more (Reviewer, #830 07:57): keep or not, the evening before and the morning after; a solo member's missed
-- day through the day's close; what a family member who isn't the buddy reads; a pair across families when one is paused,
-- deactivated or leaves; and the pairs the move makes. Made-up people in a group of their own. The evening is Wed 23 Dec, 9pm.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(20);

create function pg_temp.u(k text) returns uuid language sql immutable as $$
  select ('86200000-0000-4000-8000-' || lpad(k, 12, '0'))::uuid $$;
set local session_replication_role = replica;
insert into auth.users (id, email) select pg_temp.u(k), 'solo2-' || k || '@example.test'
  from unnest(array['1','11','12','13','14','15','16','17','21','22','23','24','31','32']) k;
insert into public.spaces (id, slug, name) values (pg_temp.u('900'), 'solo-more', 'SOLO more, disposable');
insert into public.space_settings (space_id) values (pg_temp.u('900'));
insert into public.profiles (id, first_name, gender, time_zone, family_visibility_at)
  select pg_temp.u(k), n, g, 'Africa/Lagos', now() from (values
    ('1', 'Owner', 'brother'), ('11', 'Aisha', 'sister'), ('12', 'Amina', 'sister'), ('13', 'Asma', 'sister'), ('14', 'Caleb', 'brother'),
    ('15', 'Chidi', 'brother'), ('16', 'Dami', 'sister'), ('17', 'Doyin', 'sister'), ('21', 'Bisi', 'sister'), ('22', 'Bola', 'sister'),
    ('23', 'Bimpe', 'sister'), ('24', 'Busola', 'sister'), ('31', 'Sade', 'sister'), ('32', 'Seyi', 'sister')) v(k, n, g)
  on conflict (id) do update set first_name = excluded.first_name, gender = excluded.gender, time_zone = excluded.time_zone;
insert into public.memberships (space_id, user_id, role, status, created_at, solo_since)
  select pg_temp.u('900'), pg_temp.u(k), case k when '1' then 'owner' else 'member' end::space_role, 'active', '2026-11-01',
         case when k in ('31', '32') then date '2026-12-01' end
    from unnest(array['1','11','12','13','14','15','16','17','21','22','23','24','31','32']) k on conflict do nothing;
insert into public.buddy_families (id, space_id, name) values (pg_temp.u('901'), pg_temp.u('900'), 'F1'), (pg_temp.u('902'), pg_temp.u('900'), 'F2');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
  select pg_temp.u('900'), pg_temp.u(case when k < '20' then '901' else '902' end), pg_temp.u(k), '2026-12-01'
    from unnest(array['11','12','13','14','15','16','17','21','22','23','24']) k;
create function pg_temp.pair(a text, b text, f text) returns void language sql as $$
  insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
  values (pg_temp.u('900'), case when f = '' then null else pg_temp.u(f) end, least(pg_temp.u(a), pg_temp.u(b)), greatest(pg_temp.u(a), pg_temp.u(b)), 'buddy', '2026-12-01') $$;
select pg_temp.pair('11', '12', '901'), pg_temp.pair('21', '22', '902'), pg_temp.pair('23', '24', '902'), pg_temp.pair('14', '15', '901'),
       pg_temp.pair('13', '32', '');
-- Seyi (solo) has one action and ticks nothing on the 23rd: a missed day.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
  values (pg_temp.u('950'), pg_temp.u('900'), pg_temp.u('32'), '2026-12-01', 'health', 'Walk', 30, 'days');
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, schedule, anchor, amount, effective_from)
  values (pg_temp.u('951'), pg_temp.u('900'), pg_temp.u('32'), pg_temp.u('950'), pg_temp.u('951'), 'Walk', 'daily', 'any_time', 1, '2026-12-01');
set local session_replication_role = origin;
select set_config('wmt.test_now', '2026-12-23 20:00+00', true);   -- 9pm in Lagos

create function pg_temp.act(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.buddy(k text) returns uuid language sql as $$ select private.current_buddy(pg_temp.u('900'), pg_temp.u(k)) $$;
create temp table got (what text primary key, v jsonb);
grant all on got to authenticated;

-- 1. The evening before: moved and taken out, kept or not. Nothing changes tonight.
select pg_temp.act(pg_temp.u('1'));
select public.move_family_member(pg_temp.u('11'), pg_temp.u('902'), 'Closer time zone', true);    -- kept
select public.move_family_member(pg_temp.u('21'), pg_temp.u('901'), 'Closer time zone');          -- not kept
select public.remove_family_member(pg_temp.u('902'), pg_temp.u('23'), true);                      -- kept
select public.remove_family_member(pg_temp.u('901'), pg_temp.u('14'));                            -- not kept
reset role;
select is(array[pg_temp.buddy('11'), pg_temp.buddy('21'), pg_temp.buddy('23'), pg_temp.buddy('14')], array[pg_temp.u('12'), pg_temp.u('22'), pg_temp.u('24'), pg_temp.u('15')],
  'MORE-1: the evening before, every one still has their buddy, kept or not');
select is(array[private.current_family(pg_temp.u('11'), pg_temp.u('900')), private.current_family(pg_temp.u('23'), pg_temp.u('900'))], array[pg_temp.u('901'), pg_temp.u('902')],
  'MORE-2: and is still in their family tonight');

-- 2. The morning after (Thu 24 Dec, 8am in Lagos).
select set_config('wmt.test_now', '2026-12-24 07:00+00', true);
select is(pg_temp.buddy('11'), pg_temp.u('12'), 'MORE-3: moved, kept: still buddies, now in two families');
select is(private.current_family(pg_temp.u('11'), pg_temp.u('900')), pg_temp.u('902'), 'MORE-4: and in the new family');
select is(pg_temp.buddy('21'), null, 'MORE-5: moved, not kept: no buddy, as before');
select is(pg_temp.buddy('23'), pg_temp.u('24'), 'MORE-6: taken out, kept: still buddies, with no family');
select is(pg_temp.buddy('14'), null, 'MORE-7: taken out, not kept: no buddy, as before');

-- 3. A solo member's missed day, closed by the day's close as every night: her buddy (in F1) owes the voice note.
select private.close_member_day(pg_temp.u('900'), pg_temp.u('32'), '2026-12-23');
select ok(exists (select 1 from public.miss_items where member_id = pg_temp.u('32') and day = '2026-12-23' and kind = 'buddy_note'),
  'MORE-8: the close finds the solo member''s buddy in another family and asks for the voice note');
select is((select status from public.day_results where user_id = pg_temp.u('32') and day = '2026-12-23'), 'missed', 'MORE-9: and her day is missed, as anyone''s');

-- 4. A family member who isn't the buddy reads nothing about a solo member. Sade (solo) and Bola (F2) are buddies from now.
select pg_temp.act(pg_temp.u('1'));
select public.pair_buddies(pg_temp.u('900'), pg_temp.u('31'), pg_temp.u('22'));
reset role;
select pg_temp.act(pg_temp.u('24'));   -- Busola, in F2 with Bola, not the buddy
insert into got values ('family', public.family_space(pg_temp.u('900'))), ('day', public.my_day(pg_temp.u('900'))),
  ('start', public.today_start(pg_temp.u('900'), 'solo-more')), ('story', public.my_weekly_story(pg_temp.u('900')));
reset role;
select pg_temp.act(pg_temp.u('22'));   -- Bola, the buddy
insert into got values ('buddy day', public.my_day(pg_temp.u('900')));
reset role;
select ok((select bool_and(coalesce(v::text, '') !~ pg_temp.u('31')::text and coalesce(v::text, '') !~ 'Sade') from got where what in ('family', 'day', 'start', 'story')),
  'MORE-10: the family page, Today, the day''s start and the weekly story have neither her id nor her name');
select is((select v -> 'buddy' ->> 'user_id' from got where what = 'buddy day'), pg_temp.u('31')::text, 'MORE-11: her buddy''s Today has her (the control)');

-- 5. A pair across families when one of them is paused, deactivated or leaves.
insert into public.pauses (space_id, user_id, start_day, end_day) values (pg_temp.u('900'), pg_temp.u('31'), '2026-12-24', '2026-12-26');
select is(pg_temp.buddy('22'), pg_temp.u('31'), 'MORE-12: paused: still buddies');
select pg_temp.act(pg_temp.u('22'));
insert into got values ('paused buddy', public.my_buddy(pg_temp.u('900')));
reset role;
select is((select v -> 'buddy' ->> 'user_id' from got where what = 'paused buddy'), pg_temp.u('31')::text, 'MORE-13: and her buddy still sees her');
select pg_temp.act(pg_temp.u('1'));
select public.deactivate_member(pg_temp.u('900'), pg_temp.u('32'), 'Asked for a break until Ramadan.');
reset role;
select is(pg_temp.buddy('13'), null, 'MORE-14: one is deactivated: the pair across families ends for the other');
select private.left_group(pg_temp.u('900'), pg_temp.u('24'));
select is((select ended_on from public.buddy_pairs where member_a = least(pg_temp.u('23'), pg_temp.u('24')) and member_b = greatest(pg_temp.u('23'), pg_temp.u('24'))),
  '2026-12-25'::date, 'MORE-15: one leaves the group: the pair ends from tomorrow, as in a family');
select ok((select solo_since is null from public.memberships where user_id = pg_temp.u('11')) and (select solo_since is not null from public.memberships where user_id = pg_temp.u('31')),
  'MORE-16: none of this made anyone solo, or not solo');

-- 6. The pairs the move of 27 December makes: one family, buddy or support, with or without an end. All accepted.
select lives_ok($$ insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on, ended_on) values
  (pg_temp.u('900'), pg_temp.u('901'), least(pg_temp.u('16'), pg_temp.u('17')), greatest(pg_temp.u('16'), pg_temp.u('17')), 'buddy', '2026-11-01', null),
  (pg_temp.u('900'), pg_temp.u('901'), least(pg_temp.u('16'), pg_temp.u('17')), greatest(pg_temp.u('16'), pg_temp.u('17')), 'support', '2026-11-01', null),
  (pg_temp.u('900'), pg_temp.u('901'), least(pg_temp.u('12'), pg_temp.u('16')), greatest(pg_temp.u('12'), pg_temp.u('16')), 'buddy', '2026-10-01', '2026-11-01') $$,
  'MORE-17: a buddy pair, a support link and an ended pair, as migration.run_steps inserts them');
select is((select count(*) from public.buddy_pairs where family_id is null and kind = 'support')::int, 0, 'MORE-18: no support link without a family, ever');
select ok((select convalidated from pg_constraint where conname = 'buddy_pairs_family_unless_buddy'), 'MORE-19: the rule is checked on every row already there');
-- 7. Today: a buddy in my own family comes without their day, which my_day already has in 'family' (worked out once).
select pg_temp.act(pg_temp.u('16'));
insert into got values ('in family', public.my_day(pg_temp.u('900')));
reset role;
select ok((select (v -> 'buddy' ->> 'day_in_family')::boolean and v -> 'buddy' -> 'pct' = 'null'::jsonb
              and exists (select 1 from jsonb_array_elements(v -> 'family' -> 'members') m where m ->> 'user_id' = pg_temp.u('17')::text and m ? 'pct')
             from got where what = 'in family'),
  'MORE-20: a buddy in my family: no second copy of their day in ''buddy''; it''s in ''family''');
select * from finish();
rollback;
