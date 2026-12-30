-- PRAYERS-APART (20270222997500): the five prayers are compulsory and stand apart from the 80%. Made-up members in Space S
-- (built-in salah, prayers on everyone's list from 1 March); the rule starts on Wed 10 March 2027.
--   u1: five own actions.          u2: five own.                u3: no own actions.
--   u4: a sister, five own, excused 10 to 15 March.             u5: a sister, no own actions, excused 10 to 15 March.
--   u6: five own.                  u7: five own.                u8: five own, prayers added on 10 March (their first day).
--   u9: the owner, an admin.       u1, u2, u3 and u6 are one family.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(84);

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
create function pg_temp.as_user_id(p uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated')::text, true)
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

select set_config('wmt.test_now', '2027-03-10 06:30+00', true);
select private.queue_due_notifications();
select is((select count(*)::int from public.notifications where space_id = pg_temp.s() and dedupe_key like 'prayers-apart-day:%'), 0,
  'PA-5b: no date set: no "stand on their own" notice');

-- 2. The date --------------------------------------------------------------------------------------------------------
select throws_ok($$update public.space_settings set prayers_apart_from = '2027-03-10' where space_id = 'f9975000-0000-4000-8000-0000000000a1'$$,
  'P0001', 'prayers_apart_past', 'PA-6: a date on or before a day already closed in the Space can''t be set');
-- (The days above were closed only to show the rule without a date; they go, as if never closed.)
delete from public.day_results where space_id = pg_temp.s() and day >= '2027-03-10';
update public.space_settings set prayers_apart_from = '2027-03-12' where space_id = pg_temp.s();
update public.space_settings set prayers_apart_from = '2027-03-10' where space_id = pg_temp.s();
select is((select prayers_apart_from from public.space_settings where space_id = pg_temp.s()), date '2027-03-10',
  'PA-7: before any day from it has closed, the date can be set and moved');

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
select is(pg_temp.close(5, '2027-03-10') || ' / ' || pg_temp.stored(5, '2027-03-10'), 'perfect / perfect 0/0 100%',
  'PA-16: excused, nothing of her own: perfect 0/0, as any day with no own action and all five prayers');
select is(pg_temp.close(6, '2027-03-10'), 'perfect', 'PA-17: everything done: perfect');
select is(pg_temp.close(7, '2027-03-10') || ' / ' || pg_temp.stored(7, '2027-03-10'), 'met / met 4/5 80%',
  'PA-18: all five prayers and 80% of own: met, the % is own actions only');
select is(pg_temp.close(8, '2027-03-10') || ' / ' || pg_temp.prayers(8, '2027-03-10'), 'perfect / 5 0 {fajr,dhuhr,asr,maghrib,isha} false',
  'PA-19: the prayers'' first day: unticked prayers can''t make it missed, and every own action done is perfect, as before');
select is((select streak from public.member_stats where space_id = pg_temp.s() and user_id = pg_temp.u(5)), 1,
  'PA-20: the excused day without actions counts like any other: the streak grows');
select is((select to_jsonb(r) - 'user_id' - 'closed_at' - 'corrected_at' from public.day_results r where r.user_id = pg_temp.u(5) and r.day = '2027-03-10'),
          (select to_jsonb(r) - 'user_id' - 'closed_at' - 'corrected_at' from public.day_results r where r.user_id = pg_temp.u(3) and r.day = '2027-03-10'),
  'PA-20b: field by field, her row is the row of a member with no own action who ticked all five');
select is((select jsonb_agg(l.amount order by l.key) from (select amount, split_part(key, ':', 1) as key from public.coin_ledger where user_id = pg_temp.u(5) and day = '2027-03-10'
                                                           union all select amount, 'xp' from public.xp_ledger where user_id = pg_temp.u(5) and day = '2027-03-10') l),
          (select jsonb_agg(l.amount order by l.key) from (select amount, split_part(key, ':', 1) as key from public.coin_ledger where user_id = pg_temp.u(3) and day = '2027-03-10'
                                                           union all select amount, 'xp' from public.xp_ledger where user_id = pg_temp.u(3) and day = '2027-03-10') l),
  'PA-20c: and the same coins and XP');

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
select is((select pct from public.my_day_results(pg_temp.s()) where day = '2027-03-10'), 100::smallint, 'PA-24b: her own % through my_day_results');
select is((select public.missed_day_page(pg_temp.s(), '2027-03-10') ->> 'reason'), 'prayer', 'PA-25: the missed-day page: the member sees the prayer');
select is((select public.missed_day_page(pg_temp.s(), '2027-03-10') -> 'prayers' -> 'left'), '["isha"]'::jsonb, 'PA-26: and which one');
select is((select (p ->> 'done') || '/' || (p ->> 'total') || ' ' || (p ->> 'pct') from public.missed_day_page(pg_temp.s(), '2027-03-10') p),
  '5/5 100', 'PA-27: and her own actions, counted apart');
select is((select count(*)::int from jsonb_array_elements(public.missed_day_page(pg_temp.s(), '2027-03-10') -> 'tasks') t where t ->> 'builtin' is not null),
  5, 'PA-28: her own page lists the five prayers');
select is((select string_agg(t ->> 'title', ',') from jsonb_array_elements(public.missed_day_page(pg_temp.s(), '2027-03-10') -> 'tasks') t where (t ->> 'must')::boolean),
  'Isha', 'PA-28b: for yesterday''s app, the prayer left is a MUST ("“Isha” is a MUST, and it wasn''t ticked")');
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
  'PA-35: an admin''s missed-day page reads it as a MUST left (the one "compulsory" form is 20270222997900)');
select ok((select not (p ? 'prayers') and not exists (select 1 from jsonb_array_elements(p -> 'tasks') t where t ->> 'builtin' is not null)
             and p ->> 'total' = '5' from public.missed_day_page(pg_temp.s(), '2027-03-10', pg_temp.u(1)) p),
  'PA-36: and no prayer at all, only her five own actions');
select is((select m ->> 'reason' from jsonb_array_elements(public.missed_days_for_admin(pg_temp.s()) -> 'missed') m
            where m -> 'member' ->> 'id' = pg_temp.u(1)::text and m ->> 'day' = '2027-03-10'), 'must',
  'PA-37: the admin list says MUST too, as yesterday''s app can show it');
select is((select pct from public.admin_day_pcts(pg_temp.s(), array[pg_temp.u(1), pg_temp.u(2)], array[date '2027-03-10']) order by pct nulls first limit 1), null::smallint,
  'PA-37b: no % beside her owed items');
select is((select pct from public.admin_day_pcts(pg_temp.s(), array[pg_temp.u(2)], array[date '2027-03-10'])), 60::smallint,
  'PA-37c: a day missed for being under 80% keeps its %');
select ok(not exists (select 1 from jsonb_array_elements(public.missed_days_for_admin(pg_temp.s()) -> 'missed') m
                       where m -> 'member' ->> 'id' = pg_temp.u(5)::text),
  'PA-38: the excused day without actions isn''t among an admin''s missed days: it closed like any day that counted');
select is((select jsonb_agg(to_jsonb(x) order by x.day) from (select r.day, r.status from public.day_results r
             where r.space_id = pg_temp.s() and r.user_id in (pg_temp.u(3), pg_temp.u(5)) and r.day = '2027-03-10') x)::text,
          '[{"day": "2027-03-10", "status": "perfect"}, {"day": "2027-03-10", "status": "perfect"}]',
  'PA-38b: what an admin may read of the two rows is the same');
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
select is((select string_agg(t ->> 'builtin', ',' order by t ->> 'builtin') from jsonb_array_elements(public.my_day(pg_temp.s()) -> 'tasks') t
            where (t ->> 'must')::boolean), 'asr,dhuhr,fajr,isha,maghrib',
  'PA-39b: for yesterday''s app, every compulsory prayer is a MUST, so it can''t say she''s on track while one is open');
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

-- 9. A tick's answer counts own actions --------------------------------------------------------------------------
select set_config('wmt.test_now', '2027-03-12 12:00+00', true);
select pg_temp.as_user(7);
set local role authenticated;
select is((select (x ->> 'done') || '/' || (x ->> 'total') || ' ' || (x ->> 'pct') from public.set_task_done(
             (select id from public.tasks where owner_id = pg_temp.u(7) and builtin = 'fajr'), '2027-03-12', true, gen_random_uuid()) x),
  '0/5 0', 'PA-48: a prayer tick answers with her own actions only');
reset role;

-- 10. Fridays and the morning notice ---------------------------------------------------------------------------------
select is(private.last_call_words(array['dhuhr', 'isha'], false, 1, '2027-03-12'), 'Jumu''ah (or Dhuhr) and Isha still unticked.',
  'PA-49: on a Friday the last call says "Jumu''ah (or Dhuhr)"');
select is(private.last_call_words(array['fajr', 'dhuhr', 'isha'], true, 2, '2027-03-11'), 'Fajr, Dhuhr and Isha still unticked, and 2 more of your own.',
  'PA-50: three prayers and own actions short');
-- A new member whose first day is the start date (Reviewer, c702): told only that the prayers start, with the plan.
select set_config('wmt.test_now', '2027-03-09 10:00+00', true);
insert into auth.users (id, email) values ('f9975000-0000-4000-8000-0000000000b9', 'pa-new-3@example.test');
update public.profiles set gender = 'sister', first_name = 'Member' where id = 'f9975000-0000-4000-8000-0000000000b9';
insert into public.memberships (space_id, user_id, role, created_at) values (pg_temp.s(), 'f9975000-0000-4000-8000-0000000000b9', 'member', '2027-03-09 10:00+00');
insert into private.rules_first (space_id, user_id, since, first_day, counts_from) values (pg_temp.s(), 'f9975000-0000-4000-8000-0000000000b9', '2027-03-09', '2027-03-10', '2027-03-10');
-- Reviewer, c707: the longest title (120 characters) first of the day, for the start date (u6), the new member (b9) and,
-- later, the first morning back (c0): the merged notice still fits in 200 and ends properly.
update public.tasks set title = left(repeat('Read one long chapter of the book slowly ', 4), 120), anchor = 'at_time', at_time = '04:00'
 where id = (select id from public.tasks where owner_id = pg_temp.u(6) and builtin is null order by title limit 1);
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
values ('5a5a0000-0000-4000-8000-000000000001', pg_temp.s(), 'f9975000-0000-4000-8000-0000000000b9', '2027-03-01', 'faith', 'Goal', 30, 'days');
insert into public.tasks (space_id, owner_id, goal_id, title, anchor, at_time, effective_from)
values (pg_temp.s(), 'f9975000-0000-4000-8000-0000000000b9', '5a5a0000-0000-4000-8000-000000000001', left(repeat('Read one long chapter of the book slowly ', 4), 120), 'at_time', '04:00', '2027-03-01');
-- The start date is 10 March: the notice that morning, once, and not on the days beside it.
select set_config('wmt.test_now', '2027-03-09 06:30+00', true); select private.queue_due_notifications();
select set_config('wmt.test_now', '2027-03-10 06:30+00', true); select private.queue_due_notifications(); select private.queue_due_notifications();
select set_config('wmt.test_now', '2027-03-11 06:30+00', true); select private.queue_due_notifications();
select is((select string_agg(dedupe_key || ' ' || title, ' | ') from public.notifications where user_id = pg_temp.u(6) and dedupe_key like 'prayers-apart-day:%'),
  'prayers-apart-day:2027-03-10 Your five prayers stand on their own from today', 'PA-51: the morning of the start date, one notice, and not on the days beside it');
-- Reviewer, c702: that notice carries the morning plan and is urgent; with nothing of their own, no 80%; on excused days
-- both stay as they were.
select is((select regexp_replace(body, 'First up: .*$', 'First up: …') || ' urgent ' || urgent from public.notifications where user_id = pg_temp.u(6) and dedupe_key = 'prayers-apart-day:2027-03-10'),
  'Tick all five. Your 80% is your own actions only. 5 prayers and 5 actions today. First up: … urgent true', 'PA-51l: the start date''s notice carries the plan, urgent');
select is((select (length(body) <= 200 and body like '%… slow….' or body ~ '…\.$') from public.notifications where user_id = pg_temp.u(6) and dedupe_key = 'prayers-apart-day:2027-03-10'), true,
  'PA-51r: a 120-character first action: shortened with "…", within 200, the sentence ends');
select is((select regexp_replace(body, 'First up: .*$', 'First up: …') from public.notifications where user_id = pg_temp.u(3) and dedupe_key = 'prayers-apart-day:2027-03-10'),
  'Tick all five. 5 prayers today. First up: …', 'PA-51m: nothing of her own: no 80%, just the prayers');
select is((select body || ' urgent ' || urgent from public.notifications where user_id = pg_temp.u(4) and dedupe_key = 'prayers-apart-day:2027-03-10'),
  'Tick all five. Your 80% is your own actions only. urgent false', 'PA-51n: on excused days, as before: not merged, not urgent');
select is((select string_agg(dedupe_key || ' ' || title || ' / ' || regexp_replace(body, 'First up: .*$', 'First up: …'), ' | ' order by dedupe_key)
             from public.notifications where user_id = 'f9975000-0000-4000-8000-0000000000b9' and dedupe_key in ('prayers-first:2027-03-10', 'prayers-apart-day:2027-03-10', 'morning:2027-03-10')),
  'prayers-first:2027-03-10 Your five daily prayers start today / Tick each one after you pray it. 5 prayers and 1 action today. First up: …',
  'PA-51p: a new member whose first day is the start date: only "start today", carrying the plan; no "stand on their own", no "Your day is ready"');
-- SAYS-OTHERWISE 2 and 3 (Reviewer, c697): the morning plan counts the prayers apart from the start date (as before the day
-- before, and on excused days); the prayers' first day "starts" them.
select is((select body from public.notifications where user_id = pg_temp.u(6) and dedupe_key = 'morning:2027-03-09') like '10 actions today. First up: %', true,
  'PA-51f: the day before the start date, the morning plan as before ("10 actions")');
select is((select regexp_replace(body, 'First up: .*$', 'First up: …') from public.notifications where user_id = pg_temp.u(6) and dedupe_key = 'morning:2027-03-11'),
  '5 prayers and 5 actions today. First up: …', 'PA-51g: from the start date, "5 prayers and 5 actions"');
select is((select regexp_replace(body, 'First up: .*$', 'First up: …') from public.notifications where user_id = pg_temp.u(3) and dedupe_key = 'morning:2027-03-11'),
  '5 prayers today. First up: …', 'PA-51h: none of her own: "5 prayers"');
select is((select body ~ '^[0-9]+ actions? today\. First up: ' from public.notifications where user_id = pg_temp.u(4) and dedupe_key = 'morning:2027-03-11'), true,
  'PA-51i: on excused days exactly as before');
-- Back from a pause (Reviewer, c695): told once, on the first morning they're back, within 90 days; only members from
-- before the start date. u10 paused 8 to 12 March; u11 joined on 11 March; u12 away (deactivated) until June, back after 90
-- days; u6 was told on the 10th and her notices have since been pruned.
insert into auth.users (id, email) select ('f9975000-0000-4000-8000-0000000000c' || n)::uuid, 'pa-back-' || n || '@example.test' from generate_series(0, 2) n;
update public.profiles set gender = 'brother', first_name = 'Member' where id::text like 'f9975000-0000-4000-8000-0000000000c_';
insert into public.memberships (space_id, user_id, role, created_at)
select pg_temp.s(), ('f9975000-0000-4000-8000-0000000000c' || n)::uuid, 'member', case n when 1 then timestamptz '2027-03-11 10:00+00' else timestamptz '2027-02-01 10:00+00' end
  from generate_series(0, 2) n;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('f9975000-0000-4000-8000-0000000000d' || n)::uuid, pg_temp.s(), ('f9975000-0000-4000-8000-0000000000c' || n)::uuid, date '2027-03-01', 'faith'::public.pillar, 'Goal', 30, 'days'
  from generate_series(0, 2) n;
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from)
select pg_temp.s(), ('f9975000-0000-4000-8000-0000000000c' || n)::uuid, ('f9975000-0000-4000-8000-0000000000d' || n)::uuid, 'Action', date '2027-03-01'
  from generate_series(0, 2) n;
insert into public.pauses (space_id, user_id, start_day, end_day) values
  (pg_temp.s(), 'f9975000-0000-4000-8000-0000000000c0', '2027-03-08', '2027-03-12');
update public.memberships set status = 'deactivated' where user_id = 'f9975000-0000-4000-8000-0000000000c2';
delete from public.notifications where user_id = pg_temp.u(6) and dedupe_key like 'prayers-apart-day:%';
update public.tasks set title = left(repeat('Read one long chapter of the book slowly ', 4), 120), anchor = 'at_time', at_time = '04:00' where owner_id = 'f9975000-0000-4000-8000-0000000000c0' and builtin is null;
select set_config('wmt.test_now', '2027-03-12 06:30+00', true); select private.queue_due_notifications();
select set_config('wmt.test_now', '2027-03-13 06:30+00', true); select private.queue_due_notifications(); select private.queue_due_notifications();
select set_config('wmt.test_now', '2027-03-14 06:30+00', true); select private.queue_due_notifications();
update public.memberships set status = 'active' where user_id = 'f9975000-0000-4000-8000-0000000000c2';
select set_config('wmt.test_now', '2027-06-21 06:30+00', true); select private.queue_due_notifications();
select is((select string_agg(dedupe_key || ' ' || title || ' / ' || body, ' | ') from public.notifications
            where user_id = 'f9975000-0000-4000-8000-0000000000c0' and dedupe_key like 'prayers-apart-day:%'),
  'prayers-apart-day:2027-03-13 Your five prayers stand on their own now / Tick all five. Your 80% is your own actions only. 5 prayers and 1 action today. First up: Read one long chapter of the book slowly Read one long chapter of the book slowly Read one long chapter of ….',
  'PA-51b: paused over the start date: told once, on the first morning back, the plan in it');
select is((select count(*)::int from public.notifications where user_id = 'f9975000-0000-4000-8000-0000000000c1' and dedupe_key like 'prayers-apart-day:%'), 0,
  'PA-51c: joined after the start date: not told');
select is((select count(*)::int from public.notifications where user_id = 'f9975000-0000-4000-8000-0000000000c2' and dedupe_key like 'prayers-apart-day:%'), 0,
  'PA-51d: back more than 90 days after the start date: not told');
select is((select string_agg(distinct n.user_id::text, ',') from public.notifications n where n.space_id = pg_temp.s() and n.title = 'Your five prayers stand on their own now'),
  'f9975000-0000-4000-8000-0000000000c0', 'PA-51e: nobody else, not even a member told on the start date whose notice was pruned');
select is((select count(*)::int from public.notifications where user_id = 'f9975000-0000-4000-8000-0000000000c0' and dedupe_key = 'morning:2027-03-13'), 0,
  'PA-51q: and no "Your day is ready" that morning, since the notice carries it');
select is((select length(body) <= 200 and body ~ '…\.$' from public.notifications where user_id = 'f9975000-0000-4000-8000-0000000000b9' and dedupe_key = 'prayers-first:2027-03-10'), true,
  'PA-51s: the new member''s notice with a 120-character first action: within 200, ends with "…."');
select is((select count(*)::int from public.notifications where user_id = 'f9975000-0000-4000-8000-0000000000b9' and dedupe_key like 'prayers-apart-day:%'), 0,
  'PA-51o: the new member isn''t told later either, as if back from a pause');
select is((select string_agg(dedupe_key || ' ' || title, ' | ') from public.notifications where user_id = 'f9975000-0000-4000-8000-0000000000c1' and dedupe_key like 'prayers-first:%'),
  'prayers-first:2027-03-12 Your five daily prayers start today', 'PA-51j: a member''s first prayers day after the start date says they start, once');
select is(private.morning_count_words(pg_temp.s(), 'f9975000-0000-4000-8000-0000000000c1', '2027-03-11', 1), '1 action',
  'PA-51k: no prayers on her list yet (her five begin tomorrow): "1 action", as before, never "0 prayers and 1 action"');

-- 11. Setting the date on the release evening (Thursday 31 December, 23:10 Lagos = 22:10 UTC) --------------------------
create function pg_temp.r() returns uuid language sql immutable as $$ select 'f9975000-0000-4000-8000-0000000000a3'::uuid $$;
insert into auth.users (id, email) select ('f9975000-0000-4000-8000-0000000000d' || n)::uuid, 'pa-tz-' || n || '@example.test' from generate_series(1, 3) n;
update public.profiles set gender = 'brother', first_name = 'Member',
  time_zone = case right(id::text, 1) when '1' then 'Africa/Lagos' when '2' then 'Europe/London' else 'Asia/Kuala_Lumpur' end
 where id::text like 'f9975000-0000-4000-8000-0000000000d_';
insert into public.spaces (id, slug, name) values (pg_temp.r(), 'prayers-apart-tz', 'Three time zones');
insert into public.space_settings (space_id, salah_built_in) values (pg_temp.r(), true);
insert into public.memberships (space_id, user_id) select pg_temp.r(), ('f9975000-0000-4000-8000-0000000000d' || n)::uuid from generate_series(1, 3) n;
update public.tasks set effective_from = '2026-12-01' where space_id = pg_temp.r() and builtin is not null;
select set_config('wmt.test_now', '2026-12-31 22:10+00', true);
select private.close_member_day(pg_temp.r(), ('f9975000-0000-4000-8000-0000000000d' || n)::uuid, '2026-12-31') from generate_series(1, 3) n;
select is((select string_agg(right(user_id::text, 1) || ' ' || day, ', ' order by user_id) from public.day_results where space_id = pg_temp.r()),
  '1 2026-12-31, 3 2026-12-31', 'PA-52: at 23:10 Lagos, Lagos and Kuala Lumpur have closed 31 December, London hasn''t');
-- London has ticked four of the five prayers on 31 December: the old rule counts that day (80%), the new one wouldn't.
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select t.space_id, t.id, t.owner_id, '2026-12-31', true, '2026-12-31 20:00+00', gen_random_uuid()
  from public.tasks t where t.space_id = pg_temp.r() and t.owner_id = 'f9975000-0000-4000-8000-0000000000d2' and t.builtin <> 'isha';
select pg_temp.as_user_id('f9975000-0000-4000-8000-0000000000d2');
set local role authenticated;
create temp table london_before as select public.my_day(pg_temp.r()) - 'now' as d;
reset role;
update public.space_settings set prayers_apart_from = '2027-01-01' where space_id = pg_temp.r();
select is((select prayers_apart_from from public.space_settings where space_id = pg_temp.r()), date '2027-01-01',
  'PA-53: so the date can be set then, for 1 January');
-- Thursday 18:30 to midnight: the date is set but hasn't come. Everything is the old rule.
set local role authenticated;
select is(public.my_day(pg_temp.r()) - 'now', (select d from london_before),
  'PA-53b: with the date set but not come, Today reads exactly as before (prayers in the 80%, no prayers block, no MUSTs added)');
select throws_ok($$select public.set_salah_must('f9975000-0000-4000-8000-0000000000a3', 'fajr', true)$$, 'P0001', 'prayers_apart',
  'PA-53c: the prayer MUST switch is refused from the moment the date is set (today''s app hides it)');
reset role;
select set_config('wmt.test_now', '2026-12-31 23:10+00', true);
select is(private.close_member_day(pg_temp.r(), 'f9975000-0000-4000-8000-0000000000d2', '2026-12-31')::text
          || ' / ' || coalesce((select due::text from private.day_prayers where space_id = pg_temp.r() and day = '2026-12-31'), 'none'),
  'met / none', 'PA-53d: London''s 31 December closes by the old rule: 4 of 5 is met, and nothing is kept apart');
select set_config('wmt.test_now', '2027-01-01 15:10+00', true);   -- Kuala Lumpur's 1 January has closed
select private.close_member_day(pg_temp.r(), 'f9975000-0000-4000-8000-0000000000d3', '2027-01-01');
select throws_ok($$update public.space_settings set prayers_apart_from = '2027-01-02' where space_id = 'f9975000-0000-4000-8000-0000000000a3'$$,
  'P0001', 'prayers_apart_started', 'PA-54: once a day from it has closed anywhere, it can''t be moved');
select throws_ok($$update public.space_settings set prayers_apart_from = null where space_id = 'f9975000-0000-4000-8000-0000000000a3'$$,
  'P0001', 'prayers_apart_started', 'PA-55: or cleared');

select * from finish();
rollback;
