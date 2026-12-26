-- D-05c, "I sent it on WhatsApp" (#27, 17 Dec). The same Space as d05_missed_day_gaps; own rows only; rolls back.
-- u1 misses the 10th; her notes are due at 9am on the 11th (08:00 UTC). The lock is 11pm (22:00 UTC).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(43);
-- TICKS-WHILE-CHECKED and PAUSED-DAYS changed two of these rules on 25 Dec. This file keeps to the days before them, which
-- are still judged as they were: a late tick, an undo or a pardon can count an old day again. ticks_and_paused_days has the new rules.
update private.rule_dates set starts_at = 'infinity' where rule in ('ticks_while_checked', 'paused_days_add_nothing');

insert into auth.users (id, email) values
  ('d5c00000-0000-4000-8000-0000000000e1', 'd5c-u1@example.test'),
  ('d5c00000-0000-4000-8000-0000000000e2', 'd5c-u2@example.test'),
  ('d5c00000-0000-4000-8000-0000000000e3', 'd5c-admin@example.test'),
  ('d5c00000-0000-4000-8000-0000000000e4', 'd5c-u4@example.test');
update public.profiles set gender = 'sister'
 where id in ('d5c00000-0000-4000-8000-0000000000e1', 'd5c00000-0000-4000-8000-0000000000e2');

insert into public.spaces (id, slug, name) values
  ('d5c00000-0000-4000-8000-0000000000a1', 'd5c-wmt', 'Missed'),
  ('d5c00000-0000-4000-8000-0000000000a2', 'd5c-gentle', 'Reflection only');
insert into public.space_settings (space_id, miss_pledge_kobo, miss_notes_whatsapp, slept_off) values ('d5c00000-0000-4000-8000-0000000000a1', 500000, true, true);
insert into public.space_settings (space_id, miss_buddy_note, miss_pledge_kobo) values ('d5c00000-0000-4000-8000-0000000000a2', false, null);
insert into public.memberships (space_id, user_id, role, created_at) values
  ('d5c00000-0000-4000-8000-0000000000a1', 'd5c00000-0000-4000-8000-0000000000e1', 'member', '2027-03-10 06:00+00'),
  ('d5c00000-0000-4000-8000-0000000000a1', 'd5c00000-0000-4000-8000-0000000000e2', 'member', '2027-03-10 06:00+00'),
  ('d5c00000-0000-4000-8000-0000000000a1', 'd5c00000-0000-4000-8000-0000000000e3', 'admin', '2027-03-10 06:00+00'),
  ('d5c00000-0000-4000-8000-0000000000a2', 'd5c00000-0000-4000-8000-0000000000e4', 'member', '2027-03-10 06:00+00');
insert into public.buddy_families (id, space_id, name) values
  ('d5c00000-0000-4000-8000-0000000000f1', 'd5c00000-0000-4000-8000-0000000000a1', 'Missed family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('d5c00000-0000-4000-8000-0000000000a1', 'd5c00000-0000-4000-8000-0000000000f1',
   'd5c00000-0000-4000-8000-0000000000e1', 'd5c00000-0000-4000-8000-0000000000e2', 'buddy', '2027-03-01');

insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('d5c00000-0000-4000-8000-0000000000b1', 'd5c00000-0000-4000-8000-0000000000a1', 'd5c00000-0000-4000-8000-0000000000e1', '2027-03-01', 'faith', 'Salah', 150, 'prayers'),
  ('d5c00000-0000-4000-8000-0000000000b4', 'd5c00000-0000-4000-8000-0000000000a2', 'd5c00000-0000-4000-8000-0000000000e4', '2027-03-01', 'health', 'Walk', 30, 'walks');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  ('d5c00000-0000-4000-8000-0000000000c1', 'd5c00000-0000-4000-8000-0000000000a1', 'd5c00000-0000-4000-8000-0000000000e1', 'd5c00000-0000-4000-8000-0000000000b1', 'Fajr', '2027-03-10'),
  ('d5c00000-0000-4000-8000-0000000000c2', 'd5c00000-0000-4000-8000-0000000000a1', 'd5c00000-0000-4000-8000-0000000000e1', 'd5c00000-0000-4000-8000-0000000000b1', 'Quran', '2027-03-10'),
  ('d5c00000-0000-4000-8000-0000000000c4', 'd5c00000-0000-4000-8000-0000000000a2', 'd5c00000-0000-4000-8000-0000000000e4', 'd5c00000-0000-4000-8000-0000000000b4', 'Walk', '2027-03-10');

-- Uploaded files (F-07): a long enough reflection, a short one, a proof, a buddy note.
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds) values
  ('d5c00000-0000-4000-8000-0000000000f1', 'd5c00000-0000-4000-8000-0000000000a1', 'd5c00000-0000-4000-8000-0000000000e1', 'reflection_note', 'audio/webm', 1000, 300),
  ('d5c00000-0000-4000-8000-0000000000f2', 'd5c00000-0000-4000-8000-0000000000a1', 'd5c00000-0000-4000-8000-0000000000e1', 'reflection_note', 'audio/webm', 1000, 100),
  ('d5c00000-0000-4000-8000-0000000000f3', 'd5c00000-0000-4000-8000-0000000000a1', 'd5c00000-0000-4000-8000-0000000000e1', 'donation_proof', 'image/jpeg', 1000, null),
  ('d5c00000-0000-4000-8000-0000000000f4', 'd5c00000-0000-4000-8000-0000000000a1', 'd5c00000-0000-4000-8000-0000000000e1', 'buddy_note', 'audio/webm', 1000, 130);

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.item(p_member text, p_day text, p_kind text) returns public.miss_items language sql as $$
  select * from public.miss_items where member_id = p_member::uuid and day = p_day::date and kind = p_kind::public.miss_item_kind
$$;
create function pg_temp.tick(p_task text, p_day text, p_at text default null) returns jsonb language sql as $$
  select public.set_task_done(p_task::uuid, p_day::date, true, gen_random_uuid(), p_at::timestamptz)
$$;



create function pg_temp.owed(p_user text, p_at text) returns boolean language sql security definer as $$
  select exists (select 1 from private.overdue_items('d5c00000-0000-4000-8000-0000000000a1', p_user::uuid, p_at::timestamptz)) $$;
create function pg_temp.sent(p_item uuid) returns text language sql security definer as $$
  select status || ' ' || coalesce(submitted_via, '-') || ' ' || coalesce(to_char(submitted_at at time zone 'UTC', 'DD HH24:MI'), '-') from public.miss_items where id = p_item $$;
-- Only her own voice note matters here: the donation and her buddy's note are cleared.
create function pg_temp.only_notes(p_day text) returns void language sql security definer as $$
  update public.miss_items set status = 'void', voided_at = now() where member_id = 'd5c00000-0000-4000-8000-0000000000e1' and day = p_day::date and kind = 'donation' $$;

select pg_temp.at('2027-03-10 22:05+00');
select private.close_member_day('d5c00000-0000-4000-8000-0000000000a1', 'd5c00000-0000-4000-8000-0000000000e1', '2027-03-10');
select pg_temp.only_notes('2027-03-10');

-- Who can use it, and on what -------------------------------------------------------------------------
select pg_temp.at('2027-03-11 06:00+00');
select pg_temp.act_as('d5c00000-0000-4000-8000-0000000000e2');
select throws_ok($$ select public.submit_miss_item_whatsapp((select id from public.miss_items where owner_id = 'd5c00000-0000-4000-8000-0000000000e1' and kind = 'reflection_note')) $$, '42501', 'not_allowed', 'D-05c: not someone else''s note');
select pg_temp.act_as('d5c00000-0000-4000-8000-0000000000e3');
select throws_ok($$ select public.submit_miss_item_whatsapp((pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id) $$, '42501', 'not_allowed', 'D-05c: not even an admin, for a member');
reset role;
update public.miss_items set status = 'open', voided_at = null where id = (pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-10', 'donation')).id;
select pg_temp.act_as('d5c00000-0000-4000-8000-0000000000e1');
select throws_ok($$ select public.submit_miss_item_whatsapp((pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-10', 'donation')).id) $$, 'P0001', 'wrong_file', 'D-05c: a donation still needs its proof');
reset role;
select pg_temp.only_notes('2027-03-10');
update public.space_settings set miss_notes_whatsapp = false where space_id = 'd5c00000-0000-4000-8000-0000000000a1';
select pg_temp.act_as('d5c00000-0000-4000-8000-0000000000e1');
select throws_ok($$ select public.submit_miss_item_whatsapp((pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id) $$, 'P0001', 'whatsapp_off', 'D-05c: refused in a Space that has it off');
reset role;
select is(pg_temp.sent((pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id), 'open - -', 'D-05c: nothing changed by the refusals');
update public.space_settings set miss_notes_whatsapp = true where space_id = 'd5c00000-0000-4000-8000-0000000000a1';
select is((select miss_notes_whatsapp from public.space_settings where space_id = 'd5c00000-0000-4000-8000-0000000000a2'), false, 'D-05c: it''s off unless a Space has it on');
select ok(not has_function_privilege('anon', 'public.submit_miss_item_whatsapp(uuid)', 'execute'), 'D-05c: nobody signed out');

-- A tap before the deadline: the deadline is judged by the tap, and it unlocks nothing ----------------
select pg_temp.act_as('d5c00000-0000-4000-8000-0000000000e1');
select lives_ok($$ select public.submit_miss_item_whatsapp((pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id) $$, 'D-05c: she says she sent it on WhatsApp');
select throws_ok($$ select public.submit_miss_item_whatsapp((pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id) $$, 'P0001', 'not_open', 'D-05c: once');
select throws_ok($$ update public.miss_items set submitted_via = 'app' $$, '42501', null, 'D-05c: she can''t change how it was sent');
select lives_ok($$ select pg_temp.tick('d5c00000-0000-4000-8000-0000000000c1', '2027-03-11') $$, 'D-05c: before the deadline she ticks as before');
reset role;
select is(pg_temp.sent((pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id), 'submitted whatsapp 11 06:00', 'D-05c: it waits for an admin, sent at the moment of the tap');
select is((select count(*)::int from public.audit_log where action = 'miss_item.sent_on_whatsapp' and target_id = (pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id), 1, 'D-05c: the tap is in the audit log');
select pg_temp.at('2027-03-11 09:00+00');
select ok(pg_temp.owed('d5c00000-0000-4000-8000-0000000000e1', '2027-03-11 09:00+00'), 'D-05c: past the deadline and not yet checked, it''s still owed');
select pg_temp.act_as('d5c00000-0000-4000-8000-0000000000e1');
select throws_ok($$ select pg_temp.tick('d5c00000-0000-4000-8000-0000000000c2', '2027-03-11') $$, 'P0001', 'ticking_blocked', 'D-05c: so the day stays locked');
reset role;

-- AUD2-03: an admin who confirms before the lock still unlocks the day (tried, then undone for what follows) --------
savepoint before_lock;
select pg_temp.at('2027-03-11 15:00+00');
select pg_temp.act_as('d5c00000-0000-4000-8000-0000000000e3');
select public.review_miss_item((pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id, true);
select pg_temp.act_as('d5c00000-0000-4000-8000-0000000000e1');
select lives_ok($$ select pg_temp.tick('d5c00000-0000-4000-8000-0000000000c2', '2027-03-11') $$, 'AUD2-03: confirmed before the lock, she can tick that day');
reset role;
select pg_temp.at('2027-03-11 22:05+00');
select private.close_member_day('d5c00000-0000-4000-8000-0000000000a1', 'd5c00000-0000-4000-8000-0000000000e1', '2027-03-11');
select is((select blocked from public.day_results where user_id = 'd5c00000-0000-4000-8000-0000000000e1' and day = '2027-03-11'), false,
  'AUD2-03: and the day closes unblocked');
rollback to savepoint before_lock;
select pg_temp.at('2027-03-11 09:00+00');

-- An admin confirms after the day has locked: it counts from the tap ----------------------------------
select pg_temp.at('2027-03-11 22:05+00');
select private.close_member_day('d5c00000-0000-4000-8000-0000000000a1', 'd5c00000-0000-4000-8000-0000000000e1', '2027-03-11');
select is((select status || ' ' || blocked from public.day_results where user_id = 'd5c00000-0000-4000-8000-0000000000e1' and day = '2027-03-11'), 'missed true', 'D-05c: the 11th locked while it waited, so it was blocked');
-- What the 11pm close left: the day, what it owes (its pledge and notes) and her coins and XP.
create function pg_temp.left_by_close() returns text language sql security definer as $$
  select (select status || '/' || blocked || '/' || coalesce(pct::text, '-') from public.day_results where user_id = 'd5c00000-0000-4000-8000-0000000000e1' and day = '2027-03-11')
      || ' items ' || (select count(*) || ':' || string_agg(kind || '=' || status, ',' order by kind) from public.miss_items where member_id = 'd5c00000-0000-4000-8000-0000000000e1' and day = '2027-03-11')
      || ' coins ' || (select coalesce(sum(amount), 0) from public.coin_ledger where user_id = 'd5c00000-0000-4000-8000-0000000000e1')
      || ' xp ' || (select coalesce(sum(amount), 0) from public.xp_ledger where user_id = 'd5c00000-0000-4000-8000-0000000000e1') $$;
create temp table aud2_03 as select pg_temp.left_by_close() as before;
select pg_temp.at('2027-03-12 07:00+00');
select pg_temp.act_as('d5c00000-0000-4000-8000-0000000000e3');
select lives_ok($$ select public.review_miss_item((pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id, true) $$, 'D-05c: an admin finds it in the group and confirms');
reset role;
select is(pg_temp.left_by_close(), (select before from aud2_03), 'AUD2-03: the 11th, its pledge and notes, and her coins and XP are exactly as the close left them');
select pg_temp.act_as('d5c00000-0000-4000-8000-0000000000e3');
reset role;
select is(pg_temp.sent((pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-10', 'reflection_note')).id), 'confirmed whatsapp 11 06:00', 'D-05c: confirmed, and still sent at the tap');
select ok(pg_temp.owed('d5c00000-0000-4000-8000-0000000000e1', '2027-03-11 22:00+00'), 'AUD2-03: at the 11th''s lock it was still owed: it counts from the confirmation, not the tap');
select is((select status || ' ' || blocked || ' ' || (corrected_at is null) from public.day_results where user_id = 'd5c00000-0000-4000-8000-0000000000e1' and day = '2027-03-11'),
  'missed true true', 'AUD2-03: a confirmation after the lock leaves the 11th missed and blocked, as the 11pm close left it');
select pg_temp.only_notes('2027-03-11');
select pg_temp.act_as('d5c00000-0000-4000-8000-0000000000e1');
select lives_ok($$ select pg_temp.tick('d5c00000-0000-4000-8000-0000000000c1', '2027-03-12') $$, 'D-05c: Confirm unlocks ticking');
reset role;

-- A tap after the deadline is late, and Ask again puts it back to owed ---------------------------------
select pg_temp.at('2027-03-12 10:00+00');
select pg_temp.act_as('d5c00000-0000-4000-8000-0000000000e1');
select throws_ok($$ select pg_temp.tick('d5c00000-0000-4000-8000-0000000000c2', '2027-03-12') $$, 'P0001', 'ticking_blocked', 'D-05c: the 11th''s own note is overdue now');
select public.submit_miss_item_whatsapp((pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-11', 'reflection_note')).id);
select throws_ok($$ select pg_temp.tick('d5c00000-0000-4000-8000-0000000000c2', '2027-03-12') $$, 'P0001', 'ticking_blocked', 'D-05c: a late tap doesn''t unlock it either');
-- A tap by mistake: the recording takes its place. Undone after, for what follows.
savepoint mistake;
select lives_ok($$ select public.submit_miss_item((pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-11', 'reflection_note')).id, 'd5c00000-0000-4000-8000-0000000000f1') $$, 'D-05c: while nobody has checked, she can record it in the app instead');
select lives_ok($$ select pg_temp.tick('d5c00000-0000-4000-8000-0000000000c2', '2027-03-12') $$, 'D-05c: and that unlocks at once');
select throws_ok($$ select public.submit_miss_item((pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-11', 'reflection_note')).id, 'd5c00000-0000-4000-8000-0000000000f1') $$, 'P0001', 'not_open', 'D-05c: a recording isn''t replaced');
reset role;
select is((select submitted_via || ' ' || (file_id = 'd5c00000-0000-4000-8000-0000000000f1') from public.miss_items where id = (pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-11', 'reflection_note')).id), 'app true', 'D-05c: it''s the app''s now, with its file');
rollback to savepoint mistake;
select pg_temp.act_as('d5c00000-0000-4000-8000-0000000000e3');
select public.review_miss_item((pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-11', 'reflection_note')).id, false, 'I can''t find it in the group.');
reset role;
select is(pg_temp.sent((pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-11', 'reflection_note')).id), 'open - -', 'D-05c: Ask again puts it back to owed');
select is((select count(*)::int from public.notifications where user_id = 'd5c00000-0000-4000-8000-0000000000e1' and dedupe_key like 'item-again:%' and title = 'Please send it again'), 1, 'D-05c: and she is told');
select ok(pg_temp.owed('d5c00000-0000-4000-8000-0000000000e1', '2027-03-12 10:30+00'), 'D-05c: it still blocks');

-- She records it in the app instead: that unlocks at once, as today -------------------------------------
select pg_temp.act_as('d5c00000-0000-4000-8000-0000000000e1');
select lives_ok($$ select public.submit_miss_item((pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-11', 'reflection_note')).id, 'd5c00000-0000-4000-8000-0000000000f1') $$, 'D-05c: she records it in the app instead');
reset role;
select is((select submitted_via from public.miss_items where id = (pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-11', 'reflection_note')).id), 'app', 'D-05c: marked as the app''s');
select ok(not pg_temp.owed('d5c00000-0000-4000-8000-0000000000e1', now()::text), 'D-05c: a recording unlocks without waiting for an admin');

-- A buddy note works the same way ----------------------------------------------------------------------
select pg_temp.act_as('d5c00000-0000-4000-8000-0000000000e2');
select lives_ok($$ select public.submit_miss_item_whatsapp((pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-11', 'buddy_note')).id) $$, 'D-05c: a buddy note can be sent on WhatsApp too');
select ok((select pg_temp.owed('d5c00000-0000-4000-8000-0000000000e2', '2027-03-13 10:00+00')), 'D-05c: and waits for the admin too');
reset role;

-- D-21b: reopening a day with the voucher leaves a note nobody has checked as it is, and it doesn't block the day
select pg_temp.at('2027-03-12 22:05+00');
update public.miss_items set status = 'confirmed', confirmed_at = '2027-03-11 06:00+00' where owner_id = 'd5c00000-0000-4000-8000-0000000000e1' and day < '2027-03-12';
select private.close_member_day('d5c00000-0000-4000-8000-0000000000a1', 'd5c00000-0000-4000-8000-0000000000e1', '2027-03-12');
select pg_temp.only_notes('2027-03-12');
select pg_temp.at('2027-03-13 07:00+00');
select pg_temp.act_as('d5c00000-0000-4000-8000-0000000000e1');
select public.submit_miss_item_whatsapp((pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-12', 'reflection_note')).id);
select lives_ok($$ select public.use_slept_off('d5c00000-0000-4000-8000-0000000000a1', '2027-03-12') $$, 'D-05c: she uses "I slept off" for the 12th');
reset role;
select is((select status::text from public.miss_items where id = (pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-12', 'reflection_note')).id)
          || ' / ' || (select count(*) from private.overdue_items('d5c00000-0000-4000-8000-0000000000a1', 'd5c00000-0000-4000-8000-0000000000e1', '2027-03-13 07:00+00')),
  'submitted / 0', 'D-21b: the note she said she sent stays submitted, and while the day is open it blocks nothing');

select throws_ok($$ update public.miss_items set submitted_via = 'whatsapp', file_id = 'd5c00000-0000-4000-8000-0000000000f1', submitted_at = now() where id = (pg_temp.item('d5c00000-0000-4000-8000-0000000000e1', '2027-03-12', 'reflection_note')).id $$, '23514', null, 'D-05c: a WhatsApp note never has a file');

-- The Voice notes page (#468) lists notes recorded in the app only: a WhatsApp note has no file to list.
update public.files set visibility = 'space' where space_id = 'd5c00000-0000-4000-8000-0000000000a1' and kind in ('reflection_note', 'buddy_note');
select ok(exists (select 1 from public.miss_items where space_id = 'd5c00000-0000-4000-8000-0000000000a1'
                   and submitted_via = 'whatsapp' and status in ('submitted', 'confirmed')),
  'D-05c: the Space has notes sent on WhatsApp');
select pg_temp.act_as('d5c00000-0000-4000-8000-0000000000e1');
select is((select coalesce(jsonb_agg(n ->> 'id' order by n ->> 'id'), '[]'::jsonb)
             from jsonb_array_elements(public.space_voice_notes('d5c00000-0000-4000-8000-0000000000a1') -> 'notes') n),
          (select coalesce(jsonb_agg(x order by x), '[]'::jsonb) from (
             select distinct i.file_id::text as x from public.miss_items i
              where i.space_id = 'd5c00000-0000-4000-8000-0000000000a1' and i.file_id is not null and i.status in ('submitted', 'confirmed')) s),
  'D-05c: the Voice notes page lists the notes recorded in the app, and nothing for the WhatsApp ones');
reset role;

select * from finish();
rollback;
