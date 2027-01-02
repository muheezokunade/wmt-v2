-- ADMIN-DAY-WORDS (20270222997632): which reason the owner and admins are shown for a day missed for a compulsory item.
-- Made-up members; the prayers stand apart from Wed 10 March 2027, and are compulsory until the last part.
--   1, 2, 3, 5, 6, 7, 12: an own MUST left (12 under the standard too).   8, 13, 15, 16, 17: under the standard, no own MUST left.
--   4, 14: neither.   9 the owner.   10 an admin.   11 a moderator.
-- 3, 5, 7 and 15 have excused days; 5, 6 and 7 have a MUST that excused days set aside.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(38);

select set_config('wmt.test_now', '2027-02-01 08:00+00', true);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('f9976320-0000-4000-8000-0000000000' || lpad(to_hex(n + 224), 2, '0'))::uuid $$;
create function pg_temp.s() returns uuid language sql immutable as $$ select 'f9976320-0000-4000-8000-0000000000a1'::uuid $$;
insert into auth.users (id, email) select pg_temp.u(n), 'adw-' || n || '@example.test' from generate_series(1, 17) n;
update public.profiles set gender = 'sister', first_name = 'Member', time_zone = 'UTC' where id::text like 'f9976320-%';
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'admin-day-words', 'Admin day words');
insert into public.space_settings (space_id, salah_built_in, blocked_day_is_missed, miss_reflection_note, miss_buddy_note, prayers_compulsory)
values (pg_temp.s(), true, false, false, false, true);
update public.space_settings set prayers_apart_from = '2027-03-10' where space_id = pg_temp.s();
insert into public.memberships (space_id, user_id, role)
select pg_temp.s(), pg_temp.u(n), (case n when 9 then 'owner' when 10 then 'admin' when 11 then 'moderator' else 'member' end)::public.space_role from generate_series(1, 17) n;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select gen_random_uuid(), pg_temp.s(), pg_temp.u(n), date '2027-03-01', 'faith'::public.pillar, 'Goal', 30, 'days' from unnest(array[1, 2, 3, 4, 5, 6, 7, 8, 12, 13, 15, 16, 17]) n;
-- Action 1 is a MUST for everyone; Action 2 too for 2, 5 and 7. Excused days set aside Action 1 of 6, and Action 2 of 5 and 7.
insert into public.tasks (space_id, owner_id, goal_id, title, must, excused, effective_from)
select g.space_id, g.owner_id, g.id, 'Action ' || k,
       (k = 1 and g.owner_id not in (pg_temp.u(16), pg_temp.u(17))) or (k = 2 and g.owner_id in (pg_temp.u(2), pg_temp.u(5), pg_temp.u(7))),
       (k = 1 and g.owner_id = pg_temp.u(6)) or (k = 2 and g.owner_id in (pg_temp.u(5), pg_temp.u(7))), date '2027-03-01'
  from public.goals g cross join generate_series(1, 5) k where g.space_id = pg_temp.s();
update public.tasks set effective_from = '2027-03-01' where space_id = pg_temp.s() and builtin is not null;
insert into public.excused_periods (user_id, starts_on, ends_on) select pg_temp.u(n), '2027-03-11', '2027-03-18' from unnest(array[3, 5, 7, 15]) n;

-- Tick everything but what is named, at noon, and close the day.
create function pg_temp.day(n int, p_left text[], p_day date default '2027-03-11') returns text language plpgsql as $$
begin
  perform set_config('wmt.test_now', (p_day + time '12:00')::text || '+00', true);
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select t.space_id, t.id, t.owner_id, p_day, true, (p_day || ' 12:00+00')::timestamptz, gen_random_uuid()
    from private.tasks_on(pg_temp.s(), pg_temp.u(n), p_day) t where not (coalesce(t.builtin, t.title) = any (p_left));
  perform set_config('wmt.test_now', '2027-03-15 12:00+00', true);
  return private.close_member_day(pg_temp.s(), pg_temp.u(n), p_day)::text;
end $$;
create function pg_temp.own() returns text[] language sql immutable as $$ select array['Action 1', 'Action 2', 'Action 3', 'Action 4', 'Action 5'] $$;
create function pg_temp.five() returns text[] language sql immutable as $$ select array['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] $$;
select is(concat_ws(' ', pg_temp.day(1, array['Action 1']), pg_temp.day(2, pg_temp.five() || array['Action 1', 'Action 2']),
    pg_temp.day(3, pg_temp.five() || 'Action 1'::text), pg_temp.day(4, array['isha']),
    pg_temp.day(5, pg_temp.five() || array['Action 1', 'Action 2']), pg_temp.day(6, array['Action 1']),
    pg_temp.day(7, pg_temp.five() || array['Action 1', 'Action 2']), pg_temp.day(8, array['Action 2', 'Action 3']),
    pg_temp.day(12, array['Action 1', 'Action 2', 'Action 3']), pg_temp.day(1, array['Action 1'], '2027-03-09'),
    pg_temp.day(13, array['Action 2', 'Action 3', 'asr', 'isha']), pg_temp.day(14, array['isha']),
    pg_temp.day(15, pg_temp.five() || array['Action 2', 'Action 3']), pg_temp.day(16, pg_temp.five() || pg_temp.own()), pg_temp.day(17, pg_temp.own())),
  'missed missed missed missed missed missed missed missed missed missed missed missed missed missed missed', 'fifteen missed days');

create function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text, true)
$$;
create function pg_temp.page(n int, p_day date default '2027-03-11') returns jsonb language sql as $$ select public.missed_day_page(pg_temp.s(), p_day, pg_temp.u(n)) $$;
create function pg_temp.keys(j jsonb) returns text language sql immutable as $$ select string_agg(k, ',' order by k) from jsonb_object_keys(j) k $$;
create function pg_temp.says(j jsonb) returns boolean language sql immutable as $$
  select (j - 'reason')::text ~* 'pray|excus|set_aside|builtin|fajr|dhuhr|jumu|asr|maghrib|isha|compulsory|Action 2' $$;

select pg_temp.as_user(9);
set local role authenticated;
select is(pg_temp.page(1) -> 'musts', '["Action 1"]'::jsonb, 'the MUST left, by its name');
select is(pg_temp.keys(pg_temp.page(1)), 'day,first_name,lock_at,musts,overdue,own,reason,standard_pct,status,time_zone', 'and no %, no counts and no list beside it');
select is(pg_temp.page(1) ->> 'reason', 'compulsory', 'the reason key is as it was, for the app before this');
select is(pg_temp.page(2) -> 'musts', '["Action 1", "Action 2"]'::jsonb, 'two MUSTs left: both, by name');
select is(pg_temp.page(12) -> 'musts', '["Action 1"]'::jsonb, 'a MUST left, and under the standard: the MUST');
select is((pg_temp.page(8) ->> 'reason') || ' ' || (pg_temp.page(8) ? 'musts')::text || ' ' || jsonb_array_length(pg_temp.page(8) -> 'tasks'), 'under false 5', 'missed for being under the standard: as it was, with its list');
select is((pg_temp.page(1, '2027-03-09') ->> 'reason') || ' ' || (pg_temp.page(1, '2027-03-09') ? 'musts')::text, 'must false', 'a day before the prayers stood apart: as it was');

-- Neither: the one form.
select is(pg_temp.page(4) ->> 'reason', 'compulsory', 'no own MUST left, and not under the standard: the one form');
select ok(not pg_temp.page(4) ? 'musts' and not pg_temp.says(pg_temp.page(4)), 'with no name');

-- Excused days: the same answer.
select is(pg_temp.page(3) - 'first_name', pg_temp.page(1) - 'first_name', 'excused, a MUST left: the same answer');
select is(pg_temp.page(5) -> 'musts', '["Action 1"]'::jsonb, 'excused, one of two MUSTs set aside: the one that counted');
select is(pg_temp.page(5) - 'first_name', pg_temp.page(1) - 'first_name', 'and the rest is the same answer');
select ok(not pg_temp.says(pg_temp.page(3)) and not pg_temp.says(pg_temp.page(5)), 'with the same keys only');
select is(pg_temp.page(6) -> 'musts', '["Action 1"]'::jsonb, 'on any other day: that MUST by its name');
reset role;
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u(6), '2027-03-11', '2027-03-18');
delete from public.excused_periods where user_id = pg_temp.u(7);
set local role authenticated;
select ok(pg_temp.page(6) ->> 'reason' = 'compulsory' and not pg_temp.page(6) ? 'musts' and not pg_temp.says(pg_temp.page(6)),
  'excused days added after the close: the one form');
select is(pg_temp.page(7) - 'first_name', pg_temp.page(1) - 'first_name', 'excused days removed after the close: the same answer');
-- Under the standard, no own MUST left: "under".
create function pg_temp.listed(n int) returns jsonb language sql as $$
  select m - 'member' - 'own' - 'pardon_open' from jsonb_array_elements(public.missed_days_for_admin(pg_temp.s()) -> 'missed') m
   where m -> 'member' ->> 'id' = pg_temp.u(n)::text and m ->> 'day' = '2027-03-11'
$$;
create function pg_temp.pct(n int) returns smallint language sql as $$ select pct from public.admin_day_pcts(pg_temp.s(), array[pg_temp.u(n)], array[date '2027-03-11']) $$;
select is(pg_temp.page(13) - 'first_name', pg_temp.page(8) - 'first_name', 'under the standard: the page is the same for both');
select is(pg_temp.page(13) ->> 'reason', 'under', 'with the reason "under"');
select is(pg_temp.listed(13), '{"day": "2027-03-11", "pct": 60, "reason": "under", "blocked": false, "must_missed": false}'::jsonb, 'the list: "under" and its %');
select is(pg_temp.listed(13), pg_temp.listed(8), 'the same for both');
select is(array[pg_temp.pct(13), pg_temp.pct(8)], array[60, 60]::smallint[], 'and the same % in the heading');
select is(pg_temp.page(16) - 'first_name', pg_temp.page(17) - 'first_name', 'no own action ticked: the page is the same for both');
select is(pg_temp.listed(16), pg_temp.listed(17), 'and the list');
select is(jsonb_build_array(pg_temp.page(15) - 'first_name', pg_temp.listed(15)), jsonb_build_array(pg_temp.page(8) - 'first_name', pg_temp.listed(8)), 'excused, under the standard: the same answer');
select is(array[pg_temp.pct(1), pg_temp.pct(12), pg_temp.pct(4)], array[null, null, null]::smallint[], 'any other compulsory miss: no %, as before');
select is(pg_temp.listed(12) ->> 'reason', 'compulsory', 'a MUST left, and under the standard: the list has the one form');
select is(pg_temp.page(14) ->> 'reason' || ' ' || (pg_temp.listed(14) ->> 'reason'), 'compulsory compulsory', 'no own actions: the one form');
-- The list gives no name.
select is((select jsonb_agg(distinct m - 'member' - 'own' - 'pardon_open') from jsonb_array_elements(public.missed_days_for_admin(pg_temp.s()) -> 'missed') m
            where m ->> 'day' = '2027-03-11' and m -> 'member' ->> 'id' in (pg_temp.u(1)::text, pg_temp.u(4)::text, pg_temp.u(5)::text)),
  '[{"day": "2027-03-11", "pct": null, "reason": "compulsory", "blocked": false, "must_missed": null}]'::jsonb, 'the list: the one form, with no name');
reset role;
select ok(exists (select 1 from public.audit_log where space_id = pg_temp.s() and action = 'missed_day.opened')
      and not exists (select 1 from public.audit_log where space_id = pg_temp.s() and action = 'missed_day.opened' and details - 'day' <> '{}'::jsonb), 'each look is in the audit log, with the day and never the action');

-- Who can read it.
select pg_temp.as_user(10); set local role authenticated;
select is(pg_temp.page(1) -> 'musts', '["Action 1"]'::jsonb, 'an admin reads it too');
select pg_temp.as_user(11);
select ok(pg_temp.page(1) is null, 'a moderator reads nothing');
select pg_temp.as_user(2);
select ok(pg_temp.page(1) is null, 'nor another member');
select pg_temp.as_user(1);
select ok(not public.missed_day_page(pg_temp.s(), '2027-03-11') ? 'musts' and public.missed_day_page(pg_temp.s(), '2027-03-11') ->> 'reason' = 'must', 'her own page is as it was');
reset role;

-- With the setting off (Muheez, 2 January) the days that close missed for a MUST read the same.
update public.space_settings set prayers_compulsory = false where space_id = pg_temp.s();
select is(pg_temp.day(1, pg_temp.five() || 'Action 1'::text, '2027-03-12'), 'missed', 'the setting off, a MUST left');
select pg_temp.as_user(9); set local role authenticated;
select is(pg_temp.page(1, '2027-03-12') - 'first_name' - 'day' - 'lock_at', pg_temp.page(1) - 'first_name' - 'day' - 'lock_at', 'the MUST by its name, as before');
reset role;
select is(has_function_privilege('authenticated', 'private.admin_miss(public.day_results)', 'execute'), false, 'nobody signed in can call the helper');
select is(has_function_privilege('anon', 'public.missed_day_page(uuid, date, uuid)', 'execute'), false, 'and nobody signed out can ask');
select * from finish();
rollback;
