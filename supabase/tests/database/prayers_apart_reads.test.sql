-- PRAYERS-APART part 2 (20270222997900): pct and must_missed are the member's alone, and anyone else reads a day missed
-- for a compulsory item, from the start date, in one form. Made-up members in Space S, the rule from Wed 10 March 2027.
--   u1: five own, all ticked, Isha left (a prayer).    u2: five own, the MUST left, every prayer ticked.
--   u3: five own, three ticked, every prayer ticked (under 80%).    u4: the MUST left on 9 March, before the start.
--   u9: the owner.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(14);

select set_config('wmt.test_now', '2027-02-01 08:00+00', true);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('f9979000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.s() returns uuid language sql immutable as $$ select 'f9979000-0000-4000-8000-0000000000a1'::uuid $$;
insert into auth.users (id, email) select pg_temp.u(n), 'par-' || n || '@example.test' from unnest(array[1, 2, 3, 4, 9]) n;
update public.profiles set gender = 'brother', first_name = 'Member' where id::text like 'f9979000-%';
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'prayers-apart-reads', 'Prayers apart, reads');
insert into public.space_settings (space_id, salah_built_in, blocked_day_is_missed, miss_reflection_note, miss_buddy_note)
values (pg_temp.s(), true, false, false, false);
update public.space_settings set prayers_apart_from = '2027-03-10' where space_id = pg_temp.s();
insert into public.memberships (space_id, user_id, role)
select pg_temp.s(), pg_temp.u(n), case when n = 9 then 'owner' else 'member' end::public.space_role from unnest(array[1, 2, 3, 4, 9]) n;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('f9979000-0000-4000-8000-0000000000b' || n)::uuid, pg_temp.s(), pg_temp.u(n), date '2027-03-01', 'faith'::public.pillar, 'Goal', 30, 'days'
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
select is((select public.missed_day_page(pg_temp.s(), '2027-03-10', pg_temp.u(2)) - 'first_name' - 'time_zone' - 'lock_at'),
          (select public.missed_day_page(pg_temp.s(), '2027-03-10', pg_temp.u(1)) - 'first_name' - 'time_zone' - 'lock_at'),
  'PAR-8: and an own MUST left reads the same');
select is((select (p ->> 'reason') || ' ' || (p ->> 'pct') || ' ' || jsonb_array_length(p -> 'tasks')
             from public.missed_day_page(pg_temp.s(), '2027-03-10', pg_temp.u(3)) p), 'under 60 5',
  'PAR-9: under 80%: its %, and her own actions, never the prayers');
select is((select pct from public.admin_day_pcts(pg_temp.s(), array[pg_temp.u(1), pg_temp.u(2)], array[date '2027-03-10']) order by pct nulls last limit 1),
  null::smallint, 'PAR-10: no % beside a compulsory miss''s owed items');
select throws_ok($$select pct from public.day_results$$, '42501', null, 'PAR-11: an admin can''t read pct from the table');
select throws_ok($$select must_missed from public.day_results$$, '42501', null, 'PAR-12: nor must_missed');
reset role;

select pg_temp.as_user(1);
set local role authenticated;
select throws_ok($$select pct from public.day_results$$, '42501', null, 'PAR-13: the member reads hers through her functions, not the table');
select is((select public.missed_day_page(pg_temp.s(), '2027-03-10') ->> 'reason') || ' ' || (select pct from public.my_day_results(pg_temp.s()) where day = '2027-03-10'),
  'prayer 100', 'PAR-14: and she still sees the prayer and her own %');
reset role;

select * from finish();
rollback;
