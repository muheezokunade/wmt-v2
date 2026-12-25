-- NOTIF-1/2/3 (18 Dec) and the shared parts: topics, the member's settings, the 3-a-day cap. Own rows only (n123-*);
-- rolls back. The Space is in Lagos with an 11pm lock; quiet hours are 23:30 to 05:00 (the default).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(31);

-- o owner, a admin, m1 and m2 members (a buddy pair, and a family with o), x a member of another Space.
insert into auth.users (id, email) select ('12300000-0000-4000-8000-0000000000e' || n)::uuid, 'n123-' || n || '@example.test' from generate_series(1, 5) n;
update public.profiles set first_name = (array['Owner', 'Admin', 'Aisha', 'Bilqis', 'Other'])[right(id::text, 1)::int], time_zone = 'Africa/Lagos', push_enabled = true
 where id::text like '12300000-%';
insert into public.spaces (id, slug, name) values ('12300000-0000-4000-8000-0000000000a1', 'n123-one', 'N123'), ('12300000-0000-4000-8000-0000000000a2', 'n123-two', 'N123 two');
insert into public.space_settings (space_id, default_time_zone, lock_time, miss_notes_whatsapp) values
  ('12300000-0000-4000-8000-0000000000a1', 'Africa/Lagos', '23:00', true), ('12300000-0000-4000-8000-0000000000a2', 'Africa/Lagos', '23:00', true);
insert into public.memberships (space_id, user_id, role, created_at) values
  ('12300000-0000-4000-8000-0000000000a1', '12300000-0000-4000-8000-0000000000e1', 'owner', '2027-03-01 12:00+00'),
  ('12300000-0000-4000-8000-0000000000a1', '12300000-0000-4000-8000-0000000000e2', 'admin', '2027-03-01 12:00+00'),
  ('12300000-0000-4000-8000-0000000000a1', '12300000-0000-4000-8000-0000000000e3', 'member', '2027-03-01 12:00+00'),
  ('12300000-0000-4000-8000-0000000000a1', '12300000-0000-4000-8000-0000000000e4', 'member', '2027-03-01 12:00+00'),
  ('12300000-0000-4000-8000-0000000000a2', '12300000-0000-4000-8000-0000000000e5', 'member', '2027-03-01 12:00+00');
insert into public.buddy_families (id, space_id, name) values ('12300000-0000-4000-8000-0000000000f1', '12300000-0000-4000-8000-0000000000a1', 'N123 family');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select '12300000-0000-4000-8000-0000000000a1', '12300000-0000-4000-8000-0000000000f1', ('12300000-0000-4000-8000-0000000000e' || n)::uuid, '2027-03-01'
  from generate_series(3, 4) n;
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds) values
  ('12300000-0000-4000-8000-0000000000d1', '12300000-0000-4000-8000-0000000000a1', '12300000-0000-4000-8000-0000000000e4', 'buddy_note', 'audio/webm', 1000, 130);

create function pg_temp.u(n int) returns uuid language sql as $$ select ('12300000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.sp() returns uuid language sql as $$ select '12300000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.at(p text) returns void language sql as $$ select set_config('wmt.test_now', p, true) $$;
create function pg_temp.got(n int, p_topic text) returns text language sql as $$
  select string_agg(title || ' | ' || body, ' / ' order by created_at, title) from public.notifications where user_id = pg_temp.u(n) and topic = p_topic $$;
create function pg_temp.act_as(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform set_config('request.jwt.claim.sub', pg_temp.u(n)::text, true);
  execute 'set local role authenticated';
end $$;

-- The shared parts -----------------------------------------------------------------------------------------------------
select pg_temp.at('2027-03-10 11:00+00');   -- noon in Lagos
select private.queue_notification(pg_temp.sp(), pg_temp.u(3), 'system', 'T', 'B', '/today', 'n123-topic-on', false, 'buddy');
select is((select topic from public.notifications where dedupe_key = 'n123-topic-on'), 'buddy', 'NOTIF: a notification keeps its topic');
insert into public.notification_settings (user_id, topic, enabled) values (pg_temp.u(3), 'buddy', false);
select private.queue_notification(pg_temp.sp(), pg_temp.u(3), 'system', 'T', 'B', '/today', 'n123-topic-off', false, 'buddy');
select is((select count(*)::int from public.notifications where dedupe_key = 'n123-topic-off'), 0, 'NOTIF: a topic she turned off queues nothing');
select private.queue_notification(pg_temp.sp(), pg_temp.u(3), 'system', 'T', 'B', '/today', 'n123-no-topic');
select is((select count(*)::int from public.notifications where dedupe_key = 'n123-no-topic'), 1, 'NOTIF: older reminders with no topic still go');
update public.notification_settings set enabled = true where user_id = pg_temp.u(3);

-- Her own settings only.
select pg_temp.act_as(4);
select lives_ok($$ insert into public.notification_settings (user_id, topic, enabled) values (pg_temp.u(4), 'missed_day', false) $$, 'NOTIF: a member turns a topic off');
select throws_ok($$ insert into public.notification_settings (user_id, topic, enabled) values (pg_temp.u(3), 'missed_day', false) $$, '42501', null, 'NOTIF: but not someone else''s');
select is((select count(*)::int from public.notification_settings), 1, 'NOTIF: and sees only her own');
reset role;
delete from public.notification_settings where user_id = pg_temp.u(4);

-- The cap: 3 non-urgent pushes in 24 hours; urgent ones are never capped.
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (pg_temp.u(4), 'https://push.example.test/n123', 'k', 'a');
insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, urgent, send_after, push_status, sent_at)
select pg_temp.sp(), pg_temp.u(4), 'system', 'Sent', 'B', '/today', 'n123-sent-' || n, false, '2027-03-10 08:00+00', 'sent', '2027-03-10 08:00+00' from generate_series(1, 3) n;
select private.queue_notification(pg_temp.sp(), pg_temp.u(4), 'system', 'Fourth', 'B', '/today', 'n123-fourth', false, 'buddy');
select private.queue_notification(pg_temp.sp(), pg_temp.u(4), 'last_call', 'Urgent', 'B', '/today', 'n123-urgent', true);
-- Only these two in the queue for this claim (a restored copy of staging has its own; this rolls back).
update public.notifications set push_status = 'off' where push_status in ('queued', 'sending') and user_id <> pg_temp.u(4);
select count(*) from public.claim_notification_batch(50);
select is((select push_status from public.notifications where dedupe_key = 'n123-fourth'), 'capped', 'NOTIF: a fourth non-urgent push in 24 hours is held back');
select is((select push_status from public.notifications where dedupe_key = 'n123-urgent'), 'sending', 'NOTIF: the last call still goes');
select ok(pg_get_functiondef('public.claim_notifications(integer)'::regprocedure) like '%>= 3 then%', 'NOTIF: the older claim has the same cap');
delete from public.notifications where user_id = pg_temp.u(4);

-- NOTIF-1: WhatsApp voice notes waiting ------------------------------------------------------------------------------
insert into public.miss_items (id, space_id, owner_id, member_id, day, kind, due_at, min_seconds, status, submitted_at, submitted_via) values
  ('12300000-0000-4000-8000-0000000000c1', pg_temp.sp(), pg_temp.u(3), pg_temp.u(3), '2027-03-09', 'reflection_note', '2027-03-10 22:00+00', 120, 'submitted', '2027-03-10 10:00+00', 'whatsapp'),
  ('12300000-0000-4000-8000-0000000000c2', pg_temp.sp(), pg_temp.u(2), pg_temp.u(2), '2027-03-09', 'reflection_note', '2027-03-10 22:00+00', 120, 'submitted', '2027-03-10 10:00+00', 'whatsapp');
select pg_temp.at('2027-03-10 19:59+00');   -- 20:59 in Lagos
select private.queue_due_notifications();
select is(pg_temp.got(1, 'voice_notes_waiting'), null, 'NOTIF-1: nothing before 9pm in the Space''s time');
select pg_temp.at('2027-03-10 20:05+00');   -- 21:05
select private.queue_due_notifications();
-- ADMIN-WAITING (790000): everything waiting, as Admin home counts it. The two in the family have no buddy yet.
select is(pg_temp.got(1, 'voice_notes_waiting'), '4 things are waiting for you | 2 voice notes and proofs to confirm · 2 members with no buddy.', 'NOTIF-1: at 9pm the owner hears how many');
select is(pg_temp.got(2, 'voice_notes_waiting'), '3 things are waiting for you | 1 voice note or proof to confirm · 2 members with no buddy.', 'NOTIF-1: an admin, never counting her own');
select is((select url from public.notifications where user_id = pg_temp.u(1) and topic = 'voice_notes_waiting'), '/admin', 'NOTIF-1: it opens Admin home, where each one is');
select is(pg_temp.got(3, 'voice_notes_waiting'), null, 'NOTIF-1: members get nothing');
select pg_temp.at('2027-03-10 20:35+00');
select private.queue_due_notifications();
select is((select count(*)::int from public.notifications where user_id = pg_temp.u(1) and topic = 'voice_notes_waiting'), 1, 'NOTIF-1: once a day');
update public.miss_items set status = 'confirmed' where id in ('12300000-0000-4000-8000-0000000000c1', '12300000-0000-4000-8000-0000000000c2');
select pg_temp.at('2027-03-11 20:05+00');   -- the next evening, nothing waiting
savepoint nothing_waiting;
update public.memberships set status = 'left' where user_id in (pg_temp.u(3), pg_temp.u(4));
select private.queue_due_notifications();
select is((select count(*)::int from public.notifications where user_id = pg_temp.u(1) and topic = 'voice_notes_waiting'), 1, 'NOTIF-1: nothing when nothing is waiting');
rollback to savepoint nothing_waiting;

delete from public.notifications where user_id = pg_temp.u(3);
-- NOTIF-2: a buddy voice note, and nudges ---------------------------------------------------------------------------------
select pg_temp.at('2027-03-11 09:00+00');
insert into public.miss_items (id, space_id, owner_id, member_id, day, kind, due_at, min_seconds, status) values
  ('12300000-0000-4000-8000-0000000000c3', pg_temp.sp(), pg_temp.u(4), pg_temp.u(3), '2027-03-10', 'buddy_note', '2027-03-11 22:00+00', 120, 'open'),
  ('12300000-0000-4000-8000-0000000000c4', pg_temp.sp(), pg_temp.u(4), pg_temp.u(3), '2027-03-09', 'buddy_note', '2027-03-11 22:00+00', 120, 'open');
update public.miss_items set status = 'submitted', submitted_at = '2027-03-11 09:00+00', submitted_via = 'app', file_id = '12300000-0000-4000-8000-0000000000d1'
 where id = '12300000-0000-4000-8000-0000000000c3';
select is(pg_temp.got(3, 'buddy'), 'Bilqis sent you a voice note | Listen to it in Community, Voice notes.', 'NOTIF-2: a buddy note sent in the app tells the member it''s for');
select is((select send_after from public.notifications where user_id = pg_temp.u(3) and topic = 'buddy'), '2027-03-11 09:00+00'::timestamptz, 'NOTIF-2: straight away');
update public.miss_items set status = 'submitted', submitted_at = '2027-03-11 09:00+00', submitted_via = 'whatsapp' where id = '12300000-0000-4000-8000-0000000000c4';
select is((select count(*)::int from public.notifications where user_id = pg_temp.u(3) and topic = 'buddy'), 1, 'NOTIF-2: not for one said to be sent on WhatsApp');

delete from public.notifications where user_id = pg_temp.u(3);
select pg_temp.act_as(4);
select is(public.nudge_family_member(pg_temp.sp(), pg_temp.u(3)), 'sent', 'NOTIF-2: a nudge goes');
reset role;
select is(pg_temp.got(3, 'buddy'), 'Your family nudged you | Bilqis is checking on you. Open your day and tick one thing.', 'NOTIF-2: "Your family nudged you"');
select pg_temp.at('2027-03-11 12:00+00');   -- 3 hours later: allowed to nudge again
select pg_temp.act_as(4);
select is(public.nudge_family_member(pg_temp.sp(), pg_temp.u(3)), 'sent', 'NOTIF-2: a second nudge the same day is still recorded');
reset role;
select is((select count(*)::int from public.notifications where user_id = pg_temp.u(3) and topic = 'buddy'), 1, 'NOTIF-2: but notifies once a day from each sender');
select pg_temp.at('2027-03-11 22:40+00');   -- 23:40 in Lagos, in quiet hours, the next day for nobody yet
select pg_temp.act_as(3);
select is(public.nudge_family_member(pg_temp.sp(), pg_temp.u(4)), 'sent', 'NOTIF-2: a nudge late at night');
reset role;
select is((select send_after from public.notifications where user_id = pg_temp.u(4) and topic = 'buddy'), '2027-03-12 04:00+00'::timestamptz,
  'NOTIF-2: waits out quiet hours, until 5am');

-- NOTIF-3: the morning after a missed day ------------------------------------------------------------------------------
delete from public.notifications where user_id in (pg_temp.u(3), pg_temp.u(4));
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct) values
  (pg_temp.sp(), pg_temp.u(3), '2027-03-12', 'missed', 5, 1, 20), (pg_temp.sp(), pg_temp.u(4), '2027-03-12', 'pardoned', 5, 1, 20);
insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds, status) values
  (pg_temp.sp(), pg_temp.u(3), pg_temp.u(3), '2027-03-12', 'reflection_note', '2027-03-13 22:00+00', 300, 'open'),
  (pg_temp.sp(), pg_temp.u(4), pg_temp.u(4), '2027-03-12', 'reflection_note', '2027-03-13 22:00+00', 300, 'open');
select pg_temp.at('2027-03-13 04:00+00');   -- 5am: before her morning window
select private.queue_due_notifications();
select is(pg_temp.got(3, 'missed_day'), null, 'NOTIF-3: not before her morning');
select pg_temp.at('2027-03-13 05:05+00');   -- 6:05am
select private.queue_due_notifications();
select is(pg_temp.got(3, 'missed_day'), 'Yesterday was missed | You owe a 5-minute voice note by 11pm.', 'NOTIF-3: what she owes and by when');
select is(pg_temp.got(4, 'missed_day'), null, 'NOTIF-3: nothing for a pardoned day');
select pg_temp.at('2027-03-13 05:20+00');
select private.queue_due_notifications();
select is((select count(*)::int from public.notifications where user_id = pg_temp.u(3) and topic = 'missed_day'), 1, 'NOTIF-3: once');
-- Nothing owed: the note already sent.
delete from public.notifications where user_id = pg_temp.u(3);
update public.miss_items set status = 'submitted', submitted_at = '2027-03-13 05:00+00', submitted_via = 'whatsapp' where owner_id = pg_temp.u(3) and day = '2027-03-12';
select pg_temp.at('2027-03-13 05:35+00');
select private.queue_due_notifications();
select is(pg_temp.got(3, 'missed_day'), null, 'NOTIF-3: nothing when she owes nothing');

-- Download my data has her settings.
select ok(pg_get_functiondef('public.export_my_data()'::regprocedure) like '%notification_settings%', 'NOTIF: "Download my data" includes her notification settings');

select * from finish();
rollback;
