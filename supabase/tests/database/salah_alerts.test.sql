-- SALAH-ALERTS: an alert at each salah (Muheez's decisions on #830; Reviewer, 25 Dec 19:26 and 20:26). Made-up members only.
--   e1 has a city (Lagos), notifications on and a phone. e2 has a rounded position and is on an excused day. e3 has no
--   place. e4 has switched salah alerts off. e5 is in two Spaces. e6's place has only older times (Aladhan down).
-- Times are written in, as the Worker would save them: nothing here reaches Aladhan or a push service.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(65);

select set_config('wmt.test_now', '2027-03-10 08:00+00', true);
insert into auth.users (id, email)
select ('5a1a0000-0000-4000-8000-0000000000e' || n)::uuid, 'salah-' || n || '@example.test' from generate_series(1, 6) n;
insert into public.spaces (id, slug, name) values
  ('5a1a0000-0000-4000-8000-0000000000a1', 'salah-a', 'Salah A'),
  ('5a1a0000-0000-4000-8000-0000000000a3', 'salah-b', 'Salah B');
insert into public.space_settings (space_id, salah_built_in) values
  ('5a1a0000-0000-4000-8000-0000000000a1', true), ('5a1a0000-0000-4000-8000-0000000000a3', true);
insert into public.memberships (space_id, user_id, created_at)
select '5a1a0000-0000-4000-8000-0000000000a1', ('5a1a0000-0000-4000-8000-0000000000e' || n)::uuid, '2027-01-01'
  from generate_series(1, 6) n;
insert into public.memberships (space_id, user_id, created_at)
values ('5a1a0000-0000-4000-8000-0000000000a3', '5a1a0000-0000-4000-8000-0000000000e5', '2027-02-01');
update public.profiles set push_enabled = true, time_zone = 'Africa/Lagos', prayer_method = 3
 where id::text like '5a1a0000-%';
update public.profiles set prayer_city = 'Lagos', prayer_country = 'Nigeria'
 where id in ('5a1a0000-0000-4000-8000-0000000000e1', '5a1a0000-0000-4000-8000-0000000000e4', '5a1a0000-0000-4000-8000-0000000000e5');
update public.profiles set prayer_city = 'Abuja', prayer_country = 'Nigeria' where id = '5a1a0000-0000-4000-8000-0000000000e6';
insert into public.prayer_locations (user_id, lat, lng, tz) values ('5a1a0000-0000-4000-8000-0000000000e2', 6.45, 3.39, 'Africa/Lagos');
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
select id, 'https://push.example.test/' || id, 'synthetic-key', 'synthetic-auth' from public.profiles where id::text like '5a1a0000-%';
insert into public.notification_settings (user_id, topic, enabled) values ('5a1a0000-0000-4000-8000-0000000000e4', 'salah', false);

create function pg_temp.u(n int) returns uuid language sql as $$ select ('5a1a0000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.queue(n int, p_space text default 'a1') returns int language sql as $$
  select private.queue_salah_alerts(('5a1a0000-0000-4000-8000-0000000000' || p_space)::uuid, pg_temp.u(n), private.rules_now())
$$;
create function pg_temp.alerts(n int) returns int language sql as $$
  select count(*)::int from public.notifications where user_id = pg_temp.u(n) and kind = 'salah'
$$;
create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.times(p_key text, p_day text, p_tz text default 'Africa/Lagos') returns jsonb language sql as $$
  select jsonb_build_object('place_key', p_key, 'day', p_day, 'tz', p_tz,
                            'fajr', '05:45', 'dhuhr', '12:58', 'asr', '16:10', 'maghrib', '18:50', 'isha', '20:00')
$$;

-- Thursday 11 March 2027, half past midnight in Lagos: the built-in prayers began today.
select set_config('wmt.test_now', '2027-03-10 23:30+00', true);

-- The flag ----------------------------------------------------------------------------------------------------------------
select is(pg_temp.queue(1), 0, 'SA-1: while the salah_alerts flag is off, nothing is queued');
select is((select count(*)::int from private.prayer_wanted), 0, 'SA-2: and no times are asked for');
update public.platform_flags set enabled = true where key = 'salah_alerts';

-- Times: asked for by place, a day ahead, fetched by the Worker --------------------------------------------------------
select is(pg_temp.queue(1), 0, 'SA-3: with no times for the place yet, nothing is queued (nothing is guessed)');
-- ALADHAN-DOWN (Reviewer, #830 28 Dec 06:50): a day with nothing to send says so in the log once, for that place and day.
select results_eq($$ select day::text, missing_logged from private.prayer_wanted where place_key = 'lagos|nigeria|3' order by day $$,
  $$ values ('2027-03-11', true), ('2027-03-12', false) $$, 'SA-3b: no times today or the 3 days before: marked once, so the log says it once for the place');
select results_eq(
  $$ select place_key, day::text, city, country, method from private.prayer_wanted order by day $$,
  $$ values ('lagos|nigeria|3', '2027-03-11', 'Lagos', 'Nigeria', 3::smallint), ('lagos|nigeria|3', '2027-03-12', 'Lagos', 'Nigeria', 3::smallint) $$,
  'SA-4: today''s and tomorrow''s times are asked for, by the app''s place key (city and method), never by person');
select is((select count(*)::int from information_schema.columns where table_schema = 'private' and table_name in ('prayer_wanted', 'prayer_days')
            and column_name ~ 'user|member|owner|name'), 0, 'SA-5: neither place table has a column for a person');
select is((select count(*)::int from public.prayer_days_wanted(4)), 2, 'SA-6: the Worker is told what to fetch');
select is(public.save_prayer_days(jsonb_build_array(pg_temp.times('lagos|nigeria|3', '2027-03-11'),
            jsonb_build_object('place_key', 'lagos|nigeria|3', 'day', '2027-03-12', 'failed', true))), 1,
  'SA-7: what it found is saved');
select ok((select tries = 1 and next_try > private.rules_now() from private.prayer_wanted where day = '2027-03-12'),
  'SA-8: a day Aladhan didn''t answer is tried again later');
select is((select count(*)::int from public.prayer_days_wanted(4)), 0, 'SA-9: and isn''t asked for again until then');
select is(public.save_prayer_days(jsonb_build_array(pg_temp.times('lagos|nigeria|3', '2027-03-12') || '{"fajr":"25:61"}')), 0,
  'SA-10: an answer that isn''t times is never saved');
select is(public.save_prayer_days(jsonb_build_array(pg_temp.times('lagos|nigeria|3', '2027-03-12') || '{"isha":"09:00"}')), 0,
  'SA-10b: times out of order (Isha before Dhuhr) are nonsense, never saved');
select is((select tries from private.prayer_wanted where place_key = 'lagos|nigeria|3' and day = '2027-03-12'), 3::smallint,
  'SA-10c: and the day is tried again later, more slowly');

-- Queueing ------------------------------------------------------------------------------------------------------------
select is(pg_temp.queue(1), 5, 'SA-11: with the times, the five alerts are queued');
select results_eq(
  $$ select title, send_after, url, urgent, topic, dedupe_key from public.notifications where user_id = pg_temp.u(1) order by send_after $$,
  $$ values ('Fajr · 5:45am', '2027-03-11 05:45+01'::timestamptz, '/today', false, 'salah', 'salah:2027-03-11:fajr'),
            ('Dhuhr · 12:58pm', '2027-03-11 12:58+01'::timestamptz, '/today', false, 'salah', 'salah:2027-03-11:dhuhr'),
            ('Asr · 4:10pm', '2027-03-11 16:10+01'::timestamptz, '/today', false, 'salah', 'salah:2027-03-11:asr'),
            ('Maghrib · 6:50pm', '2027-03-11 18:50+01'::timestamptz, '/today', false, 'salah', 'salah:2027-03-11:maghrib'),
            ('Isha · 8:00pm', '2027-03-11 20:00+01'::timestamptz, '/today', false, 'salah', 'salah:2027-03-11:isha') $$,
  'SA-12: each at its prayer''s minute, with the time as Today writes it; Fajr is not moved out of quiet hours');
select is((select distinct body from public.notifications where user_id = pg_temp.u(1)), 'It’s time to pray. Tick it when you’ve prayed.',
  'SA-13: the words Muheez saw, with no reward words or streak');
select is(pg_temp.queue(1), 0, 'SA-14: the next sweep the same day queues nothing more');
delete from private.salah_queued where user_id = pg_temp.u(1);
select pg_temp.queue(1);
select is(pg_temp.alerts(1), 5, 'SA-15: a rerun never queues a prayer twice (the dedupe key holds)');
select ok(pg_get_functiondef('private.queue_due_notifications()'::regprocedure) ~ 'private\.queue_salah_alerts\(m\.space_id, m\.user_id, v_now\)',
  'SA-16: the 15-minute reminders sweep queues them');

insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u(2), '2027-03-09', '2027-03-15');
select is(pg_temp.queue(2), 0, 'SA-17: an excused day queues nothing');
select is((select count(*)::int from private.salah_queued where user_id = pg_temp.u(2)), 0,
  'SA-18: and writes nothing down, so the day is looked at again if it ends early');
select is(pg_temp.queue(3), 0, 'SA-19: no place, no alerts');
select is(pg_temp.queue(4), 0, 'SA-20: switched off, no alerts');
select is(pg_temp.queue(5, 'a3'), 0, 'SA-21: someone in two Spaces gets them from one only');
select is(pg_temp.queue(5), 5, 'SA-22: their older Space');

-- Aladhan down: the last of the 3 days before.
insert into private.prayer_days (place_key, day, tz, fajr, dhuhr, asr, maghrib, isha)
values ('abuja|nigeria|3', '2027-03-09', 'Africa/Lagos', '05:50', '13:05', '16:20', '18:55', '20:05');
select is(pg_temp.queue(6), 5, 'SA-23: with only older times for the place, those are used');
select is((select send_after from public.notifications where user_id = pg_temp.u(6) and dedupe_key like '%:fajr'),
  '2027-03-11 05:54+01'::timestamptz, 'SA-24: on today''s date, 2 minutes later for each day of age, so never early');

-- Friday's words and a member queued late in the day.
select set_config('wmt.test_now', '2027-03-12 12:30+00', true);   -- Friday, 1:30pm in Lagos
select public.save_prayer_days(jsonb_build_array(pg_temp.times('lagos|nigeria|3', '2027-03-12')));
select is(pg_temp.queue(5), 3, 'SA-25: queued after Dhuhr, only Asr, Maghrib and Isha are left');
select set_config('wmt.test_now', '2027-03-12 11:00+00', true);
delete from public.notifications where user_id = pg_temp.u(5);
delete from private.salah_queued where user_id = pg_temp.u(5);
select pg_temp.queue(5);
select is((select title from public.notifications where user_id = pg_temp.u(5) and dedupe_key = 'salah:2027-03-12:dhuhr'),
  'Jumu’ah or Dhuhr · 12:58pm', 'SA-26: on a Friday, "Jumu’ah or Dhuhr"');

-- The claim -------------------------------------------------------------------------------------------------------------
delete from public.notifications where user_id <> pg_temp.u(1);
select set_config('wmt.test_now', '2027-03-11 04:45+00', true);   -- 5:45am in Lagos
insert into public.notifications (space_id, user_id, kind, title, body, dedupe_key, urgent, send_after, push_status, sent_at)
select '5a1a0000-0000-4000-8000-0000000000a1', pg_temp.u(1), 'system', 'Earlier', 'Fixture', 'sa-sent-' || n, false,
       '2027-03-11 01:00+00', 'sent', '2027-03-11 01:00+00' from generate_series(1, 3) n;
create temp table claimed as select * from public.claim_notification_batch(50);
select results_eq($$ select title, kind from claimed $$, $$ values ('Fajr · 5:45am', 'salah') $$,
  'SA-27: Fajr is claimed at its minute, with its kind for the Worker, even after 3 other notifications today');
update public.notifications set push_status = 'sent', sent_at = private.rules_now() where id in (select id from claimed);
insert into public.notifications (space_id, user_id, kind, title, body, dedupe_key, urgent, send_after)
values ('5a1a0000-0000-4000-8000-0000000000a1', pg_temp.u(4), 'system', 'Other', 'Fixture', 'sa-other', false, private.rules_now());
update public.notifications set push_status = 'sent', sent_at = private.rules_now(), kind = 'salah', topic = 'salah',
       dedupe_key = 'salah:2027-03-10:' || right(dedupe_key, 1)
 where dedupe_key like 'sa-sent-%';
update public.notifications set user_id = pg_temp.u(4) where dedupe_key like 'salah:2027-03-10:%';
select is((select count(*)::int from public.claim_notification_batch(50) where title = 'Other'), 1,
  'SA-28: salah alerts don''t count towards the daily limit of other notifications');
update public.notifications set push_status = 'sent', sent_at = private.rules_now() where dedupe_key = 'sa-other';

-- Ticked before Dhuhr: the alert is dropped and leaves no row.
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select space_id, id, owner_id, '2027-03-11', true, '2027-03-11 11:00+00', gen_random_uuid() from public.tasks
 where owner_id = pg_temp.u(1) and builtin = 'dhuhr' and effective_to is null;
select set_config('wmt.test_now', '2027-03-11 11:58+00', true);
select is((select count(*)::int from public.claim_notification_batch(50)), 0, 'SA-29: a prayer already ticked gets no alert');
select is((select count(*)::int from public.notifications where dedupe_key = 'salah:2027-03-11:dhuhr'), 0,
  'SA-30: and nothing is left of it');

-- Excused after it was queued: dropped at Asr, silently.
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.u(1), '2027-03-11', '2027-03-12');
select set_config('wmt.test_now', '2027-03-11 15:10+00', true);
select is((select count(*)::int from public.claim_notification_batch(50)), 0, 'SA-31: an excused day that began after queueing sends nothing');
select is((select count(*)::int from public.notifications where dedupe_key = 'salah:2027-03-11:asr'), 0,
  'SA-32: and leaves no row that anyone could read');
delete from public.excused_periods where user_id = pg_temp.u(1);

-- Reached late: never sent late.
select set_config('wmt.test_now', '2027-03-11 18:11+00', true);   -- 21 minutes after Maghrib
select is((select count(*)::int from public.claim_notification_batch(50)), 0, 'SA-33: an alert reached more than 20 minutes late is not sent');
select is((select push_status from public.notifications where dedupe_key = 'salah:2027-03-11:maghrib'), 'expired', 'SA-34: it is expired');

-- Switched off after queueing.
insert into public.notification_settings (user_id, topic, enabled) values (pg_temp.u(1), 'salah', false);
select set_config('wmt.test_now', '2027-03-11 19:00+00', true);
select is((select count(*)::int from public.claim_notification_batch(50)), 0, 'SA-35: switched off after queueing, Isha doesn''t come');

-- A pause: nothing is queued.
delete from public.notification_settings where user_id = pg_temp.u(1);
delete from private.salah_queued where user_id = pg_temp.u(1);
insert into public.pauses (space_id, user_id, start_day, end_day) values ('5a1a0000-0000-4000-8000-0000000000a1', pg_temp.u(1), '2027-03-11', '2027-03-20');
delete from public.notifications where user_id = pg_temp.u(1);
select set_config('wmt.test_now', '2027-03-10 23:40+00', true);
select is(pg_temp.queue(1), 0, 'SA-36: a paused member gets none');

-- More runs in a prayer's minute: how many queued runs, and the cron's own run keeps the other notices moving.
delete from public.notifications;
delete from private.salah_queue_days;
select set_config('wmt.test_now', '2027-03-12 17:50+00', true);
insert into public.notifications (space_id, user_id, kind, title, body, dedupe_key, send_after, topic)
select '5a1a0000-0000-4000-8000-0000000000a1', pg_temp.u(n), 'salah', 'Maghrib · 6:50pm', 'It’s time to pray. Tick it when you’ve prayed.', 'salah:2027-03-12:maghrib',
       '2027-03-12 17:50+00', 'salah' from generate_series(1, 6) n;
insert into public.notifications (space_id, user_id, kind, title, body, dedupe_key, send_after, topic)
values ('5a1a0000-0000-4000-8000-0000000000a1', pg_temp.u(1), 'salah', 'Isha · 8:00pm', 'It’s time to pray. Tick it when you’ve prayed.', 'salah:2027-03-12:isha', '2027-03-12 17:50+00', 'salah'),
       ('5a1a0000-0000-4000-8000-0000000000a1', pg_temp.u(2), 'system', 'Other', 'Fixture', 'sa-other-2', '2027-03-12 17:49+00', null);
select is(public.salah_fanout(60, 2000), 3, 'SA-42: one queued run for every three devices with a salah alert due (7 devices: 3)');
select is(public.salah_fanout(2, 2000), 2, 'SA-43: never more than asked for');
select is(public.salah_fanout(60, 6), 1, 'SA-44: and never past the day''s cap (5 used of 6)');
select is((select kind from public.claim_notification_batch(5, true) limit 1), 'system',
  'SA-45: the cron''s own run takes the other notices before salah alerts');

-- One run takes up to three phones and never splits a person. People due at Maghrib: e1, e2 and e3 with two phones each, e4, e5 and e6 with one.
delete from public.notifications;
delete from private.salah_queue_days;
delete from public.notification_settings where user_id = pg_temp.u(4);
delete from public.memberships where space_id = '5a1a0000-0000-4000-8000-0000000000a3';
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth)
select pg_temp.u(n), 'https://push.example.test/second-' || n, 'synthetic-key', 'synthetic-auth' from generate_series(1, 3) n;
create temp table ready (user_id uuid, run integer, seconds_left integer, kind text);
create function pg_temp.due(p_at timestamptz) returns void language sql as $$
  delete from public.notifications;
  insert into public.notifications (space_id, user_id, kind, title, body, dedupe_key, send_after, topic)
  select '5a1a0000-0000-4000-8000-0000000000a1', pg_temp.u(n), 'salah', 'Maghrib · 6:50pm', 'Fixture', 'salah:2027-03-12:maghrib', p_at, 'salah'
    from generate_series(1, 6) n;
$$;
-- This part is about the counting: everyone here may be sent to (the checks themselves are SA-29 to SA-36).
delete from public.pauses where user_id::text like '5a1a0000-%';
delete from public.excused_periods where user_id::text like '5a1a0000-%';
select pg_temp.due('2027-03-12 17:50+00');
select is(public.salah_fanout(60, 2000), 4, 'SA-56: three people with two phones and three with one: a run each for the three, and one for the rest');
select is((select count(*)::int from public.notifications n where private.salah_may_send(n.space_id, n.user_id, '2027-03-12', 'maghrib')), 6, 'SA-57: all six may be sent to');
insert into ready select user_id, 1, seconds_left, kind from public.claim_notification_batch(5);
insert into ready select user_id, 2, seconds_left, kind from public.claim_notification_batch(5);
insert into ready select user_id, 3, seconds_left, kind from public.claim_notification_batch(5);
insert into ready select user_id, 4, seconds_left, kind from public.claim_notification_batch(5);
select is((select count(distinct user_id)::int from ready), 6, 'SA-58: and four runs reach all six, whoever shares one');
select is((select count(*)::int from ready), 6, 'SA-59: nobody twice');
select is((select array_agg(distinct seconds_left) from ready), array[1200], 'SA-60: on time, an alert has its whole 20 minutes');
select pg_temp.due('2027-03-12 17:31:30+00');
select is((select array_agg(distinct seconds_left) from public.claim_notification_batch(50)), array[90], 'SA-61: 18 and a half minutes late, it has 90 seconds left');
insert into public.notifications (space_id, user_id, kind, title, body, dedupe_key, send_after)
values ('5a1a0000-0000-4000-8000-0000000000a1', pg_temp.u(4), 'system', 'Other', 'Fixture', 'sa-other-4', '2027-03-12 17:49+00');
select ok((select seconds_left is null from public.claim_notification_batch(50) where title = 'Other'), 'SA-62: an ordinary notice has no such limit');
delete from public.push_subscriptions where endpoint like 'https://push.example.test/second-%';
insert into public.notification_settings (user_id, topic, enabled) values (pg_temp.u(4), 'salah', false);

-- A new place at noon (Reviewer, 27 Dec 12:07): what hasn't gone yet comes from the new place's times.
delete from public.notifications;
delete from private.salah_queued;
select set_config('wmt.test_now', '2027-03-15 00:00+00', true);   -- Monday 15 March, 1am in Lagos
select public.save_prayer_days(jsonb_build_array(pg_temp.times('lagos|nigeria|3', '2027-03-15')));
select is(pg_temp.queue(5), 5, 'SA-46: in Lagos, five alerts from Lagos''s times');
update public.notifications set push_status = 'sent' where user_id = pg_temp.u(5) and dedupe_key = 'salah:2027-03-15:fajr';
select set_config('wmt.test_now', '2027-03-15 11:30+00', true);   -- 12:30pm: they move to Abuja
update public.profiles set prayer_city = 'Abuja' where id = pg_temp.u(5);
select is(pg_temp.queue(5), 0, 'SA-47: with no times for the new place yet, the old alerts stay (nothing is guessed, nothing lost)');
select is((select count(*)::int from public.notifications where user_id = pg_temp.u(5) and push_status = 'queued'), 4, 'SA-48: still four waiting');
insert into private.prayer_days (place_key, day, tz, fajr, dhuhr, asr, maghrib, isha)
values ('abuja|nigeria|3', '2027-03-15', 'Africa/Lagos', '05:55', '13:08', '16:25', '18:58', '20:10');
select is(pg_temp.queue(5), 4, 'SA-49: with Abuja''s times, the rest of the day is queued again: Dhuhr to Isha');
select results_eq(
  $$ select title, push_status from public.notifications where user_id = pg_temp.u(5) order by dedupe_key $$,
  $$ values ('Asr · 4:25pm', 'queued'), ('Dhuhr · 1:08pm', 'queued'), ('Fajr · 5:45am', 'sent'), ('Isha · 8:10pm', 'queued'), ('Maghrib · 6:58pm', 'queued') $$,
  'SA-50: Abuja''s minutes for what was left; the Fajr already sent stays, and nothing comes twice');
select is((select place_key from private.salah_queued where user_id = pg_temp.u(5)), 'abuja|nigeria|3', 'SA-51: the day is marked with the new place');
select is(pg_temp.queue(5), 0, 'SA-52: and the next sweep queues nothing more');

-- Who can see what ------------------------------------------------------------------------------------------------------
select pg_temp.act_as(pg_temp.u(2));
select is((select count(*)::int from public.notification_settings where user_id = pg_temp.u(4)), 0,
  'SA-37: nobody can see someone else''s salah switch');
select throws_ok($$ select * from private.prayer_days $$, '42501', null, 'SA-38: the place cache is not for members');
select throws_ok($$ select public.save_prayer_days('[]') $$, '42501', null, 'SA-39: only the Worker saves times');
reset role;
select pg_temp.act_as(pg_temp.u(4));
select is((public.today_start(null, null) ->> 'unread')::int,
  (select count(*)::int from public.notifications where user_id = pg_temp.u(4) and read_at is null and send_after <= now() and kind <> 'salah'),
  'SA-41: Today''s first count of the bell leaves salah alerts out');
select is((select enabled from public.notification_settings where user_id = pg_temp.u(4) and topic = 'salah'), false,
  'SA-40: the member sees their own');
reset role;

-- The daily limit (Reviewer, #830 27 Dec 17:00, point 5): the five alerts never use up a member's ordinary notices, and the
-- last call still comes. Five alerts and two ordinary notices sent today; the third ordinary one goes, the fourth stops at
-- the limit of 3, and the last call (urgent, as queue_due_notifications sends it) goes all the same.
delete from public.notifications where user_id = pg_temp.u(4);
insert into public.notifications (space_id, user_id, kind, topic, title, body, dedupe_key, urgent, send_after, push_status, sent_at)
select '5a1a0000-0000-4000-8000-0000000000a1', pg_temp.u(4), 'salah', 'salah', p, 'Fixture', 'salah:2027-03-11:' || p, false,
       private.rules_now() - interval '1 hour', 'sent', private.rules_now() - interval '1 hour'
  from unnest(array['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']) p;
insert into public.notifications (space_id, user_id, kind, title, body, dedupe_key, urgent, send_after, push_status, sent_at)
select '5a1a0000-0000-4000-8000-0000000000a1', pg_temp.u(4), 'system', 'Sent ' || n, 'Fixture', 'sa-limit-sent-' || n, false,
       private.rules_now() - interval '2 hours', 'sent', private.rules_now() - interval '2 hours' from generate_series(1, 2) n;
insert into public.notifications (space_id, user_id, kind, title, body, dedupe_key, urgent, send_after)
values ('5a1a0000-0000-4000-8000-0000000000a1', pg_temp.u(4), 'system', 'Third', 'Fixture', 'sa-limit-third', false, private.rules_now());
select is((select count(*)::int from public.claim_notification_batch(50) where title = 'Third'), 1,
  'SA-53: after five alerts and two others today, a third ordinary notice still goes');
update public.notifications set push_status = 'sent', sent_at = private.rules_now() where dedupe_key = 'sa-limit-third';
insert into public.notifications (space_id, user_id, kind, title, body, dedupe_key, urgent, send_after)
values ('5a1a0000-0000-4000-8000-0000000000a1', pg_temp.u(4), 'system', 'Fourth', 'Fixture', 'sa-limit-fourth', false, private.rules_now());
select private.queue_notification('5a1a0000-0000-4000-8000-0000000000a1', pg_temp.u(4), 'last_call', 'One hour to the lock',
  '2 more and today counts.', '/today', 'lastcall:sa-limit', true);
create temp table limited as select * from public.claim_notification_batch(50);
select results_eq($$ select title from limited order by title $$, $$ values ('One hour to the lock') $$,
  'SA-54: the last call goes all the same; the fourth ordinary one doesn''t');
select is((select push_status from public.notifications where dedupe_key = 'sa-limit-fourth'), 'capped',
  'SA-55: the fourth stops at the limit of 3, counting only ordinary notices');

select * from finish();
rollback;
