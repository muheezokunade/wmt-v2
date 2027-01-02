-- ADMIN-FORM (20270222997590; the form tests of #989's prayers_apart_reads.test.sql, word for word, without its three
-- "revoke" ones, which stay with 20270222997900): anyone but the member reads a day missed for a compulsory item, from the
-- start date, in one form. Made-up members in Space S, the rule from Wed 10 March 2027.
--   u1: five own, all ticked, Isha left (a prayer).    u2: five own, the MUST left, every prayer ticked.
--   u3: five own, three ticked, every prayer ticked (under 80%).    u4: the MUST left on 9 March, before the start.
--   u9: the owner.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(16);

select set_config('wmt.test_now', '2027-02-01 08:00+00', true);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('f9975900-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.s() returns uuid language sql immutable as $$ select 'f9975900-0000-4000-8000-0000000000a1'::uuid $$;
insert into auth.users (id, email) select pg_temp.u(n), 'af-' || n || '@example.test' from unnest(array[1, 2, 3, 4, 9]) n;
update public.profiles set gender = 'brother', first_name = 'Member' where id::text like 'f9975900-%';
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'admin-form', 'Admin form');
insert into public.space_settings (space_id, salah_built_in, blocked_day_is_missed, miss_reflection_note, miss_buddy_note)
values (pg_temp.s(), true, false, false, false);
update public.space_settings set prayers_apart_from = '2027-03-10' where space_id = pg_temp.s();
insert into public.memberships (space_id, user_id, role)
select pg_temp.s(), pg_temp.u(n), case when n = 9 then 'owner' else 'member' end::public.space_role from unnest(array[1, 2, 3, 4, 9]) n;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('f9975900-0000-4000-8000-0000000000b' || n)::uuid, pg_temp.s(), pg_temp.u(n), date '2027-03-01', 'faith'::public.pillar, 'Goal', 30, 'days'
  from generate_series(1, 4) n;
insert into public.tasks (space_id, owner_id, goal_id, title, must, effective_from)
select g.space_id, g.owner_id, g.id, 'Action ' || k, k = 1, date '2027-03-01' from public.goals g cross join generate_series(1, 5) k
 where g.space_id = pg_temp.s();
update public.tasks set effective_from = '2027-03-01' where space_id = pg_temp.s() and builtin is not null;

-- Tick everything but the actions named, on that day, and close it.
create function pg_temp.day(n int, p_day date, p_left text[]) returns text language plpgsql as $$
begin
  perform set_config('wmt.test_now', (p_day + time '12:00')::text || '+00', true);
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select t.space_id, t.id, t.owner_id, p_day, true, now(), gen_random_uuid()
    from private.tasks_on(pg_temp.s(), pg_temp.u(n), p_day) t where not (coalesce(t.builtin, t.title) = any (p_left));
  perform set_config('wmt.test_now', '2027-03-20 12:00+00', true);
  return private.close_member_day(pg_temp.s(), pg_temp.u(n), p_day)::text;
end $$;
select is(pg_temp.day(1, '2027-03-10', array['isha']) || pg_temp.day(2, '2027-03-10', array['Action 1'])
          || pg_temp.day(3, '2027-03-10', array['Action 2', 'Action 3']) || pg_temp.day(4, '2027-03-09', array['Action 1']),
  'missedmissedmissedmissed', 'PAR-1: four missed days');

create function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true)
$$;
create function pg_temp.listed(n int, p_day date) returns jsonb language sql as $$
  select m - 'member' - 'own' - 'pardon_open' from jsonb_array_elements(public.missed_days_for_admin(pg_temp.s()) -> 'missed') m
   where m -> 'member' ->> 'id' = pg_temp.u(n)::text and m ->> 'day' = p_day::text
$$;

select pg_temp.as_user(9);
set local role authenticated;
select is(pg_temp.listed(1, '2027-03-10'), '{"day": "2027-03-10", "pct": null, "reason": "compulsory", "blocked": false, "must_missed": null}'::jsonb,
  'PAR-2: a prayer left: the admin list and the Undo page show one form, no % and no MUST flag');
select is(pg_temp.listed(2, '2027-03-10'), pg_temp.listed(1, '2027-03-10'),
  'PAR-3: an own MUST left reads exactly the same');
select is(pg_temp.listed(3, '2027-03-10') ->> 'reason' || ' ' || (pg_temp.listed(3, '2027-03-10') ->> 'pct'), 'under 60',
  'PAR-4: under 80% stays as it is, with its %');
select is(pg_temp.listed(4, '2027-03-09') ->> 'reason' || ' ' || (pg_temp.listed(4, '2027-03-09') ->> 'pct'), 'must 90',
  'PAR-5: a day before the start date stays as it was');
select is((select public.missed_day_page(pg_temp.s(), '2027-03-10', pg_temp.u(1)) ->> 'reason'), 'compulsory',
  'PAR-6: an admin''s missed-day page: a compulsory action was left undone');
select ok((select not (p ?| array['prayers', 'pct', 'done', 'total', 'tasks']) from public.missed_day_page(pg_temp.s(), '2027-03-10', pg_temp.u(1)) p),
  'PAR-7: with no %, no counts, no list and no prayer');
select is((select public.missed_day_page(pg_temp.s(), '2027-03-10', pg_temp.u(2)) - 'first_name' - 'time_zone' - 'lock_at' - 'musts'),
          (select public.missed_day_page(pg_temp.s(), '2027-03-10', pg_temp.u(1)) - 'first_name' - 'time_zone' - 'lock_at'),
  'PAR-8: and an own MUST left reads the same, but for its name (ADMIN-DAY-WORDS, 20270222997632)');
select is((select (p ->> 'reason') || ' ' || (p ->> 'pct') || ' ' || jsonb_array_length(p -> 'tasks')
             from public.missed_day_page(pg_temp.s(), '2027-03-10', pg_temp.u(3)) p), 'under 60 5',
  'PAR-9: under 80%: its %, and her own actions, never the prayers');
select is((select pct from public.admin_day_pcts(pg_temp.s(), array[pg_temp.u(1), pg_temp.u(2)], array[date '2027-03-10']) order by pct nulls last limit 1),
  null::smallint, 'PAR-10: no % beside a compulsory miss''s owed items');
reset role;

select pg_temp.as_user(1);
set local role authenticated;
select is((select public.missed_day_page(pg_temp.s(), '2027-03-10') ->> 'reason') || ' ' || (select pct from public.my_day_results(pg_temp.s()) where day = '2027-03-10'),
  'prayer 100', 'PAR-14: and she still sees the prayer and her own %');
reset role;


-- Members' 7-day average (Reviewer, #830 29 Dec 18:18). Rows written straight into day_results, as the close leaves them:
--   u5: six days met at 90%, then a day missed for a prayer (own actions 100%).
--   u6: the same six, then a day missed for an own MUST (own actions 80%).
--   u7: the same six, then a day under the standard (60%).
--   u8: seven days missed for a compulsory item from 10 March; and before the start date, six met and a MUST left on 9 March.
reset role;
insert into auth.users (id, email) select pg_temp.u(n), 'af-' || n || '@example.test' from unnest(array[5, 6, 7, 8]) n;
update public.profiles set gender = 'brother', first_name = 'Member' where id::text like 'f9975900-%' and first_name is null;
insert into public.memberships (space_id, user_id, role) select pg_temp.s(), pg_temp.u(n), 'member' from unnest(array[5, 6, 7, 8]) n;
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
select pg_temp.s(), pg_temp.u(n), d::date, 'met'::public.day_status, 10, 9, 90, false, false
  from unnest(array[5, 6, 7]) n cross join generate_series(date '2027-03-11', date '2027-03-16', interval '1 day') d
union all select pg_temp.s(), pg_temp.u(5), '2027-03-10', 'missed', 3, 3, 100, true, false
union all select pg_temp.s(), pg_temp.u(6), '2027-03-10', 'missed', 5, 4, 80, true, false
union all select pg_temp.s(), pg_temp.u(7), '2027-03-10', 'missed', 5, 3, 60, false, false
union all select pg_temp.s(), pg_temp.u(8), d::date, 'missed', 3, 3, 100, true, false from generate_series(date '2027-03-10', date '2027-03-16', interval '1 day') d
union all select pg_temp.s(), pg_temp.u(8), d::date, 'met'::public.day_status, 10, 9, 90, false, false from generate_series(date '2027-03-03', date '2027-03-08', interval '1 day') d
union all select pg_temp.s(), pg_temp.u(8), '2027-03-09', 'missed', 3, 3, 100, true, false;
create function pg_temp.week(n int) returns text language sql as $$
  select coalesce(m ->> 'avg7', 'null') || ' ' || (m ->> 'missed7') from jsonb_array_elements(public.admin_members(pg_temp.s())) m
   where m ->> 'user_id' = pg_temp.u(n)::text
$$;
select pg_temp.as_user(9);
set local role authenticated;
select set_config('wmt.test_now', '2027-03-17 08:00+00', true);
select is(pg_temp.week(5), pg_temp.week(6), 'AF-1: Members: a prayer left and an own MUST left give the same average and the same missed days');
select is(pg_temp.week(5), '90 1', 'AF-2: the compulsory day is left out of the average and still counted as missed');
select is(pg_temp.week(7), '85 1', 'AF-3: a day under the standard still counts in the average, as before');
select is(pg_temp.week(8), 'null 7', 'AF-4: every day missed for a compulsory item: no average ("—")');
select set_config('wmt.test_now', '2027-03-10 08:00+00', true);
select is(pg_temp.week(8), '91 1', 'AF-5: before the start date a MUST left counts in the average, as before');
reset role;

select * from finish();
rollback;
