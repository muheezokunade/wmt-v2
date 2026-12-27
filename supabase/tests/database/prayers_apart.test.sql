-- PRAYERS-APART (20270222997500): the five prayers are compulsory and stand apart from the 80%. Made-up members in Space S
-- (built-in salah, prayers on everyone's list from 1 March); the rule starts on Wed 10 March 2027.
--   u1: five own actions.          u2: five own.                u3: no own actions.
--   u4: a sister, five own, excused 10 to 15 March.             u5: a sister, no own actions, excused 10 to 15 March.
--   u6: five own.                  u7: five own.                u8: five own, prayers added on 10 March (their first day).
--   u9: the owner, an admin.       u1, u2, u3 and u6 are one family.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(47);

select set_config('wmt.test_now', '2027-02-01 08:00+00', true);
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('f9975000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.s() returns uuid language sql immutable as $$ select 'f9975000-0000-4000-8000-0000000000a1'::uuid $$;

insert into auth.users (id, email) select pg_temp.u(n), 'pa-' || n || '@example.test' from generate_series(1, 9) n;
update public.profiles set gender = case when n in (4, 5) then 'sister' else 'brother' end, first_name = 'Member'
  from generate_series(1, 9) n where id = pg_temp.u(n);
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'prayers-apart', 'Prayers apart');
insert into public.space_settings (space_id, salah_built_in, blocked_day_is_missed, miss_reflection_note, miss_buddy_note)
values (pg_temp.s(), true, false, false, false);
insert into public.memberships (space_id, user_id, role)
select pg_temp.s(), pg_temp.u(n), case when n = 9 then 'owner' else 'member' end::public.space_role from generate_series(1, 9) n;

insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('f9975000-0000-4000-8000-0000000000b' || n)::uuid, pg_temp.s(), pg_temp.u(n), date '2027-03-01', 'faith'::public.pillar, 'Goal', 30, 'days'
  from unnest(array[1, 2, 4, 6, 7, 8]) n;
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from)
select g.space_id, g.owner_id, g.id, 'Action ' || k, date '2027-03-01' from public.goals g cross join generate_series(1, 5) k
 where g.space_id = pg_temp.s();
update public.tasks set effective_from = case when owner_id = pg_temp.u(8) then date '2027-03-10' else date '2027-03-01' end
 where builtin is not null and space_id = pg_temp.s();
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u(4), '2027-03-10', '2027-03-15'), (pg_temp.u(5), '2027-03-10', '2027-03-15');

insert into public.buddy_families (id, space_id, name) values ('f9975000-0000-4000-8000-0000000000f1', pg_temp.s(), 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select pg_temp.s(), 'f9975000-0000-4000-8000-0000000000f1', pg_temp.u(n), date '2027-02-01' from unnest(array[1, 2, 3, 6]) n;

-- Tick n of their own actions and m prayers (in order), on that day, before it locks.
create function pg_temp.tick(n int, p_day date, p_own int, p_prayers int) returns void language plpgsql as $$
begin
  perform set_config('wmt.test_now', (p_day + time '12:00')::text || '+00', true);
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select t.space_id, t.id, t.owner_id, p_day, true, now(), gen_random_uuid()
    from (select t.*, row_number() over (partition by t.builtin is null
                                         order by array_position(array['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'], t.builtin), t.title) as k
            from private.tasks_on(pg_temp.s(), pg_temp.u(n), p_day) t) t
   where (t.builtin is null and t.k <= p_own) or (t.builtin is not null and t.k <= p_prayers)
  on conflict do nothing;
end $$;
create function pg_temp.close(n int, p_day date) returns text language plpgsql as $$
begin
  perform set_config('wmt.test_now', '2027-03-20 12:00+00', true);
  return private.close_member_day(pg_temp.s(), pg_temp.u(n), p_day)::text;
end $$;
create function pg_temp.stored(n int, p_day date) returns text language sql as $$
  select status || ' ' || tasks_done || '/' || tasks_total || ' ' || pct || '%' || case when must_missed then ' must' else '' end
    from public.day_results where space_id = pg_temp.s() and user_id = pg_temp.u(n) and day = p_day
$$;
create function pg_temp.prayers(n int, p_day date) returns text language sql as $$
  select coalesce((select due || ' ' || done || ' ' || left_prayers::text || ' ' || compulsory from private.day_prayers
                    where space_id = pg_temp.s() and user_id = pg_temp.u(n) and day = p_day), 'none')
$$;
create function pg_temp.as_user(n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated')::text, true)
$$;

-- The days -----------------------------------------------------------------------------------------------------------
select pg_temp.tick(1, '2027-03-09', 5, 4);
select pg_temp.tick(1, '2027-03-10', 5, 4);
select pg_temp.tick(2, '2027-03-10', 3, 5);
select pg_temp.tick(3, '2027-03-10', 0, 5);
select pg_temp.tick(3, '2027-03-11', 0, 4);
select pg_temp.tick(4, '2027-03-10', 4, 0);
select pg_temp.tick(6, '2027-03-10', 5, 5);
select pg_temp.tick(7, '2027-03-10', 4, 5);
select pg_temp.tick(8, '2027-03-10', 5, 0);

-- 1. With no date set, everything is as before -------------------------------------------------------------------------
select is(pg_temp.close(1, '2027-03-10') || ' / ' || pg_temp.stored(1, '2027-03-10'), 'met / met 9/10 90%',
  'PA-1: no date set: the prayers count in the 80%, as before');
select is(pg_temp.close(3, '2027-03-11') || ' / ' || pg_temp.prayers(3, '2027-03-11'), 'met / none',
  'PA-2: no date set: prayers alone, 4 of 5, counts as before, and nothing is kept apart');
select is(pg_temp.close(5, '2027-03-10'), 'missed', 'PA-3: no date set: an excused sister''s five prayers ("Remember Allaah") count, as before');
select set_config('wmt.test_now', '2027-03-10 12:00+00', true);
select pg_temp.as_user(1);
set local role authenticated;
select ok(public.my_day(pg_temp.s()) -> 'prayers' = 'null'::jsonb, 'PA-4: no date set: Today gets no prayers block');
select is((select (m ->> 'pct')::int from jsonb_array_elements(public.my_day(pg_temp.s()) -> 'family' -> 'members') m
            where m ->> 'user_id' = pg_temp.u(3)::text), 100, 'PA-5: no date set: the family sees prayers in the %, as before');
reset role;

-- 2. The date --------------------------------------------------------------------------------------------------------
select set_config('wmt.test_now', '2027-02-01 08:00+00', true);
update public.space_settings set prayers_apart_from = '2027-03-10' where space_id = pg_temp.s();
select set_config('wmt.test_now', '2027-03-09 11:00+00', true);   -- already 10 March in Kiritimati
select throws_ok($$update public.space_settings set prayers_apart_from = '2027-03-20' where space_id = 'f9975000-0000-4000-8000-0000000000a1'$$,
  'P0001', 'prayers_apart_started', 'PA-6: once the date has come somewhere, it can''t be changed');
select throws_ok($$update public.space_settings set prayers_apart_from = null where space_id = 'f9975000-0000-4000-8000-0000000000a1'$$,
  'P0001', 'prayers_apart_started', 'PA-7: nor cleared');
select set_config('wmt.test_now', '2027-02-01 08:00+00', true);
select throws_ok($$update public.space_settings set prayers_apart_from = '2027-02-01' where space_id = 'f9975000-0000-4000-8000-0000000000a1'$$,
  'P0001', 'prayers_apart_past', 'PA-8: a date that has come can''t be set');

-- 3. The rule --------------------------------------------------------------------------------------------------------
select is(pg_temp.close(1, '2027-03-09') || ' / ' || pg_temp.prayers(1, '2027-03-09'), 'met / none',
  'PA-9: a day before the start, closed again after it: the old rule, for good');
select is(pg_temp.close(1, '2027-03-10') || ' / ' || pg_temp.stored(1, '2027-03-10'), 'missed / missed 5/5 100% must',
  'PA-10: every own action done and Isha left: missed, stored as a compulsory item left');
select is(pg_temp.prayers(1, '2027-03-10'), '5 4 {isha} true', 'PA-11: the prayers apart: 5 due, 4 done, Isha left');
select is(pg_temp.close(2, '2027-03-10') || ' / ' || pg_temp.stored(2, '2027-03-10'), 'missed / missed 3/5 60%',
  'PA-12: all five prayers and 3 of 5 own: missed, under 80% of own actions');
select is(pg_temp.close(3, '2027-03-10') || ' / ' || pg_temp.stored(3, '2027-03-10'), 'perfect / perfect 0/0 100%',
  'PA-13: no own actions: the five prayers decide it, all five is perfect');
select is(pg_temp.close(3, '2027-03-11'), 'missed', 'PA-14: no own actions and one prayer left: missed');
select is(pg_temp.close(4, '2027-03-10') || ' / ' || pg_temp.prayers(4, '2027-03-10'), 'met / 0 0 {} true',
  'PA-15: excused days: no prayer is due, so none can make it missed; 4 of 5 own counts');
select is(pg_temp.close(5, '2027-03-10') || ' / ' || pg_temp.stored(5, '2027-03-10'), 'met / met 0/0 100%',
  'PA-16: excused, nothing of her own: closes like an ordinary day that counted');
select is(pg_temp.close(6, '2027-03-10'), 'perfect', 'PA-17: everything done: perfect');
select is(pg_temp.close(7, '2027-03-10') || ' / ' || pg_temp.stored(7, '2027-03-10'), 'met / met 4/5 80%',
  'PA-18: all five prayers and 80% of own: met, the % is own actions only');
select is(pg_temp.close(8, '2027-03-10') || ' / ' || pg_temp.prayers(8, '2027-03-10'), 'perfect / 5 0 {fajr,dhuhr,asr,maghrib,isha} false',
  'PA-19: the prayers'' first day: unticked prayers can''t make it missed, and every own action done is perfect, as before');
select is((select streak from public.member_stats where space_id = pg_temp.s() and user_id = pg_temp.u(5)), 1,
  'PA-20: the excused day without actions counts like any other: the streak grows');

-- 4. Who sees what ---------------------------------------------------------------------------------------------------
select is(private.missed_reason(r), 'must', 'PA-21: anyone but the member reads a missed prayer as a MUST left undone')
  from public.day_results r where r.space_id = pg_temp.s() and r.user_id = pg_temp.u(1) and r.day = '2027-03-10';
update public.space_settings set non_negotiable_miss_is_missed_day = false where space_id = pg_temp.s();
select is(private.missed_reason(r), 'must', 'PA-22: also where the MUST rule is off')
  from public.day_results r where r.space_id = pg_temp.s() and r.user_id = pg_temp.u(1) and r.day = '2027-03-10';
update public.space_settings set non_negotiable_miss_is_missed_day = true where space_id = pg_temp.s();
select is(private.my_missed_reason(r), 'prayer', 'PA-23: the member''s own reason is the prayer')
  from public.day_results r where r.space_id = pg_temp.s() and r.user_id = pg_temp.u(1) and r.day = '2027-03-10';

select set_config('wmt.test_now', '2027-03-11 12:00+00', true);
select pg_temp.as_user(1);
set local role authenticated;
select throws_ok($$select * from private.day_prayers$$, '42501', null, 'PA-24: the member can''t read the table directly either');
select is((select public.missed_day_page(pg_temp.s(), '2027-03-10') ->> 'reason'), 'prayer', 'PA-25: the missed-day page: the member sees the prayer');
select is((select public.missed_day_page(pg_temp.s(), '2027-03-10') -> 'prayers' -> 'left'), '["isha"]'::jsonb, 'PA-26: and which one');
select is((select (p ->> 'done') || '/' || (p ->> 'total') || ' ' || (p ->> 'pct') from public.missed_day_page(pg_temp.s(), '2027-03-10') p),
  '5/5 100', 'PA-27: and her own actions, counted apart');
select is((select count(*)::int from jsonb_array_elements(public.missed_day_page(pg_temp.s(), '2027-03-10') -> 'tasks') t where t ->> 'builtin' is not null),
  5, 'PA-28: her own page lists the five prayers');
select is((public.my_day(pg_temp.s()) -> 'yesterday' ->> 'status'), 'missed', 'PA-29: Today: yesterday was missed');
select ok((select x ->> 'day' = '2027-03-10' and x ->> 'left' = '["isha"]' from jsonb_array_elements(public.export_my_data() -> 'day_prayers') x limit 1),
  'PA-30: her export has the prayers apart');
select throws_ok($$select public.set_salah_must('f9975000-0000-4000-8000-0000000000a1', 'fajr', true)$$, 'P0001', 'prayers_apart',
  'PA-31: "make this prayer a MUST" refuses once the date is set');
reset role;

select pg_temp.as_user(2);   -- family
set local role authenticated;
select throws_ok($$select * from private.day_prayers$$, '42501', null, 'PA-32: family can''t read the prayers apart');
select ok(not (public.family_space(pg_temp.s())::text ~* 'prayer|isha'), 'PA-33: the family page says nothing about prayers');
reset role;

select pg_temp.as_user(9);   -- the owner
set local role authenticated;
select throws_ok($$select * from private.day_prayers$$, '42501', null, 'PA-34: the owner can''t read the prayers apart');
select is((select public.missed_day_page(pg_temp.s(), '2027-03-10', pg_temp.u(1)) ->> 'reason'), 'must',
  'PA-35: an admin''s missed-day page gives the words for a MUST');
select ok((select not (p ? 'prayers') and not exists (select 1 from jsonb_array_elements(p -> 'tasks') t where t ->> 'builtin' is not null)
             and p ->> 'total' = '5' from public.missed_day_page(pg_temp.s(), '2027-03-10', pg_temp.u(1)) p),
  'PA-36: and no prayer at all, only her five own actions');
select is((select m ->> 'reason' from jsonb_array_elements(public.missed_days_for_admin(pg_temp.s()) -> 'missed') m
            where m -> 'member' ->> 'id' = pg_temp.u(1)::text and m ->> 'day' = '2027-03-10'), 'must',
  'PA-37: the admin list says MUST too');
select ok(not exists (select 1 from jsonb_array_elements(public.missed_days_for_admin(pg_temp.s()) -> 'missed') m
                       where m -> 'member' ->> 'id' = pg_temp.u(5)::text),
  'PA-38: the excused day without actions isn''t among an admin''s missed days: it closed like any day that counted');
reset role;

-- 5. During the day --------------------------------------------------------------------------------------------------
select pg_temp.tick(6, '2027-03-11', 3, 3);
select pg_temp.tick(7, '2027-03-11', 5, 4);
select pg_temp.tick(4, '2027-03-11', 5, 0);
select set_config('wmt.test_now', '2027-03-11 12:00+00', true);
select pg_temp.as_user(6);
set local role authenticated;
select is((select p ->> 'due' || ' ' || (p ->> 'done') || ' ' || (p ->> 'left') || ' ' || (p ->> 'own_done') || '/' || (p ->> 'own_total')
             from (select public.my_day(pg_temp.s()) -> 'prayers' p) x), '5 3 ["maghrib", "isha"] 3/5',
  'PA-39: Today: the prayers apart from her own actions');
reset role;
select pg_temp.as_user(1);
set local role authenticated;
select is((select (m ->> 'pct')::int from jsonb_array_elements(public.my_day(pg_temp.s()) -> 'family' -> 'members') m
            where m ->> 'user_id' = pg_temp.u(6)::text), 60, 'PA-40: the family''s % is her own actions only');
reset role;

select set_config('wmt.test_now', '2027-03-11 21:10+00', true);   -- 10:10pm in Lagos, the last hour
select private.queue_due_notifications();
select is((select body from public.notifications where user_id = pg_temp.u(6) and dedupe_key = 'lastcall:2027-03-11'),
  'Maghrib and Isha still unticked, and 1 more of your own.', 'PA-41: the last call names the prayers, and what''s left of her own');
select is((select body from public.notifications where user_id = pg_temp.u(7) and dedupe_key = 'lastcall:2027-03-11'),
  'Isha still unticked.', 'PA-42: own actions done: only the prayer');
select is((select count(*)::int from public.notifications where user_id = pg_temp.u(4) and dedupe_key = 'lastcall:2027-03-11'), 0,
  'PA-43: excused, own actions done: no last call');

-- 6. Late and offline ticks ------------------------------------------------------------------------------------------
select set_config('wmt.test_now', '2027-03-11 06:00+00', true);
select private.close_member_day(pg_temp.s(), pg_temp.u(1), '2027-03-10');
select pg_temp.as_user(1);
set local role authenticated;
-- Isha ticked at 9pm on the 10th with no signal, reaching us the next morning.
select public.set_task_done((select id from public.tasks where owner_id = pg_temp.u(1) and builtin = 'isha'), '2027-03-10', true,
  gen_random_uuid(), '2027-03-10 20:00+00', '2027-03-11 06:00+00');
reset role;
select is(pg_temp.stored(1, '2027-03-10') || ' / ' || pg_temp.prayers(1, '2027-03-10'), 'perfect 5/5 100% / 5 5 {} true',
  'PA-44: a prayer ticked offline before the lock turns the day round when it arrives');

-- 7. Undo and pardons are as before ----------------------------------------------------------------------------------
insert into public.missed_day_undos (space_id, user_id, day) values (pg_temp.s(), pg_temp.u(2), '2027-03-10');
select is(pg_temp.close(2, '2027-03-10'), 'pardoned', 'PA-45: an undone day missed by the rule is pardoned');

-- 8. The switch ------------------------------------------------------------------------------------------------------
update public.space_settings set prayers_compulsory = false where space_id = pg_temp.s();
select is(pg_temp.close(3, '2027-03-11') || ' / ' || pg_temp.prayers(3, '2027-03-11'), 'met / 5 4 {isha} false',
  'PA-46: with prayers_compulsory off, a prayer left doesn''t miss the day');
update public.space_settings set prayers_compulsory = true where space_id = pg_temp.s();
select is(pg_temp.close(3, '2027-03-11'), 'missed', 'PA-47: and back on, it does');

select * from finish();
rollback;
