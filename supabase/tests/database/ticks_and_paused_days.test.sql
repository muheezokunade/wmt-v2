-- TICKS-WHILE-CHECKED and PAUSED-DAYS (Muheez, 23 Dec). Everyone in UTC: the day locks at 11pm, notes are due at 9am, the
-- donation 72 hours after the lock. Every member has one action a day. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(72);

create function pg_temp.s() returns uuid language sql immutable as $$ select '52530000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('52530000-0000-4000-8000-0000000000e' || n)::uuid $$;
create function pg_temp.at(p text) returns void language sql as $$ select set_config('wmt.test_now', p, true) $$;
create function pg_temp.rule(p text, p_at text) returns void language sql as $$ update private.rule_dates set starts_at = p_at::timestamptz where rule = p $$;

-- 1 to 8 are members in pairs (1+2, 3+4, 5+6, 7+8), 9 is the admin.
insert into auth.users (id, email) select pg_temp.u(n), 'tpd-' || n || '@example.test' from generate_series(1, 9) n;
update public.profiles p set first_name = 'Tpd' || n, gender = 'sister', time_zone = 'UTC' from generate_series(1, 9) n where p.id = pg_temp.u(n);
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'tpd', 'Paused days');
insert into public.space_settings (space_id, miss_pledge_kobo, miss_notes_whatsapp, salah_built_in, lock_time) values (pg_temp.s(), 500000, true, false, '23:00');
insert into public.memberships (space_id, user_id, role, created_at)
select pg_temp.s(), pg_temp.u(n), case when n = 9 then 'admin' else 'member' end::public.space_role, '2027-04-01 00:00+00' from generate_series(1, 9) n;
insert into public.buddy_families (id, space_id, name) values ('52530000-0000-4000-8000-0000000000f1', pg_temp.s(), 'Sabr');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
select pg_temp.s(), '52530000-0000-4000-8000-0000000000f1', pg_temp.u(n), pg_temp.u(n + 1), 'buddy', '2027-04-01' from unnest(array[1, 3, 5, 7]) n;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('52530000-0000-4000-8000-0000000000b' || n)::uuid, pg_temp.s(), pg_temp.u(n), '2027-04-01', 'faith', 'Goal', 30, 'days' from generate_series(1, 8) n;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
select ('52530000-0000-4000-8000-0000000000c' || n)::uuid, pg_temp.s(), pg_temp.u(n), ('52530000-0000-4000-8000-0000000000b' || n)::uuid, 'Do it', '2027-04-01' from generate_series(1, 8) n;

create function pg_temp.act_as(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(n), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
-- A tick as the app sends it: 'ok', or what refused it.
create function pg_temp.tick(n int, p_day date) returns text language plpgsql as $$
begin
  perform pg_temp.act_as(n);
  perform public.set_task_done(('52530000-0000-4000-8000-0000000000c' || n)::uuid, p_day, true, gen_random_uuid());
  reset role;
  return 'ok';
exception when others then reset role; return sqlerrm;
end $$;
create function pg_temp.item(n int, p_day date, p_kind text) returns uuid language sql security definer as $$
  select id from public.miss_items where space_id = pg_temp.s() and member_id = pg_temp.u(n) and day = p_day and kind::text = p_kind $$;
create function pg_temp.whatsapp(p_owner int, p_item uuid) returns void language plpgsql as $$
begin perform pg_temp.act_as(p_owner); perform public.submit_miss_item_whatsapp(p_item); reset role; end $$;
create function pg_temp.review(p_item uuid, p_ok boolean) returns void language plpgsql as $$
begin perform pg_temp.act_as(9); perform public.review_miss_item(p_item, p_ok, case when not p_ok then 'I can''t find it.' end); reset role; end $$;
-- Each day closes a few minutes after its lock, as the job does. The clock is left there.
create function pg_temp.close(n int, p_day date) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.at((p_day + time '23:05')::text || '+00');
  v := private.close_member_day(pg_temp.s(), pg_temp.u(n), p_day)::text;
  return v || case when (select blocked from public.day_results where space_id = pg_temp.s() and user_id = pg_temp.u(n) and day = p_day) then ' (paused)' else '' end;
end $$;
-- What a member's missed days ask for: "1 Apr: buddy donation reflection, ..."
create function pg_temp.asked(n int) returns text language sql as $$
  select coalesce(string_agg(d, ', ' order by day), 'nothing') from (
    select day, to_char(day, 'FMDD') || ': ' || string_agg(split_part(kind::text, '_', 1), ' ' order by split_part(kind::text, '_', 1)) as d
      from public.miss_items where space_id = pg_temp.s() and member_id = pg_temp.u(n) and status <> 'void' group by day) x $$;
-- Hands in everything someone owes by then, in time or not.
create function pg_temp.pay(n int, p_kinds text[] default '{reflection_note,buddy_note,donation}') returns void language sql as $$
  update public.miss_items set status = 'submitted', submitted_via = 'app', submitted_at = private.rules_now()
   where space_id = pg_temp.s() and owner_id = pg_temp.u(n) and status = 'open' and kind::text = any (p_kinds) $$;
create function pg_temp.coins(n int) returns int language sql as $$ select coalesce(sum(amount), 0)::int from public.coin_ledger where user_id = pg_temp.u(n) $$;
do $$ begin execute format('grant usage on schema %I to authenticated', (select nspname from pg_namespace where oid = pg_my_temp_schema())); end $$;

-- ==== PAUSED-DAYS ====
-- Someone goes quiet for five days.
select is(pg_temp.close(1, '2027-04-01'), 'missed', 'the first day is missed');
select is(pg_temp.asked(1), '1: buddy donation reflection', 'and asks for the donation and both voice notes');
select is((select string_agg(pg_temp.close(1, d::date), ', ') from generate_series('2027-04-02'::date, '2027-04-05', '1 day') d),
  'missed (paused), missed (paused), missed (paused), missed (paused)', 'the four days after it still count as missed');
select is(pg_temp.asked(1), '1: buddy donation reflection', 'and ask for nothing more: overdue on two things of their own by then');
select is((select sum(amount_kobo)::bigint from public.miss_items where owner_id = pg_temp.u(1) and kind = 'donation'), 500000::bigint, 'one donation, not five');
select is((select count(*)::int from public.miss_items where owner_id = pg_temp.u(2) and member_id = pg_temp.u(1)), 1, 'and the buddy is asked for one voice note');
select is((select count(*)::int from public.day_results where user_id = pg_temp.u(1) and status = 'missed'), 5, 'five missed days in the record');
-- Counted again: the same.
select is(pg_temp.close(1, '2027-04-03') || ' / ' || pg_temp.asked(1), 'missed (paused) / 1: buddy donation reflection', 'a day counted again adds nothing');

-- Paid in the middle.
select pg_temp.at('2027-04-06 10:00+00');
select is(pg_temp.tick(1, '2027-04-06'), 'ticking_blocked', 'still paused on the morning of the 6th');
select pg_temp.pay(1);
select is(pg_temp.tick(1, '2027-04-06'), 'ok', 'everything handed in: ticking is back');
select is(pg_temp.close(1, '2027-04-06'), 'perfect', 'and that day counts');
select is(pg_temp.close(1, '2027-04-07'), 'missed', 'the next missed day');
select is(pg_temp.asked(1), '1: buddy donation reflection, 7: buddy donation reflection', 'is a first one again, and is asked for in full');
select is(pg_temp.close(1, '2027-04-08') || ' / ' || pg_temp.asked(1), 'missed (paused) / 1: buddy donation reflection, 7: buddy donation reflection', 'and the paused day after it isn''t');

-- Handing in the notes each morning, and still missing every day: nothing is paused, so every day is asked for.
select pg_temp.close(3, '2027-04-01');
select pg_temp.at('2027-04-02 08:00+00'); select pg_temp.pay(3); select pg_temp.close(3, '2027-04-02');
select pg_temp.at('2027-04-03 08:00+00'); select pg_temp.pay(3); select pg_temp.close(3, '2027-04-03');
select is(pg_temp.asked(3), '1: buddy donation reflection, 2: buddy donation reflection, 3: buddy donation reflection', 'missed days with ticking on are each asked for');

-- Only the donation is late: it stops ticking three days on.
select pg_temp.close(5, '2027-04-01');
select pg_temp.at('2027-04-02 08:00+00'); select pg_temp.pay(5, '{reflection_note}');
do $$ begin perform pg_temp.tick(5, '2027-04-02'); end $$; select pg_temp.close(5, '2027-04-02');
select pg_temp.at('2027-04-03 08:00+00'); do $$ begin perform pg_temp.tick(5, '2027-04-03'); end $$; select pg_temp.close(5, '2027-04-03');
select pg_temp.at('2027-04-04 08:00+00'); do $$ begin perform pg_temp.tick(5, '2027-04-04'); end $$;
-- DONATION-DAY (960000): the donation's last day counts by its ticks; ticking pauses from the next day.
select is(pg_temp.close(5, '2027-04-04') || ' / ' || pg_temp.asked(5), 'perfect / 1: buddy donation reflection', 'the donation''s last day, ticked, stays good, and asks for nothing more');
select pg_temp.at('2027-04-05 08:00+00'); do $$ begin perform pg_temp.tick(5, '2027-04-05'); end $$;
select is(pg_temp.close(5, '2027-04-05') || ' / ' || pg_temp.asked(5), 'missed (paused) / 1: buddy donation reflection', 'the day after is the first paused one: the donation is for the 1st, so it adds nothing');

-- The buddy never sent their voice note. That stops the buddy's ticking, and they had missed nothing.
select pg_temp.at('2027-04-02 08:00+00');
select is((select string_agg(pg_temp.close(6, d::date), ', ') from generate_series('2027-04-02'::date, '2027-04-04', '1 day') d),
  'missed (paused), missed (paused), missed (paused)', 'a buddy who doesn''t send their voice note loses the days too');
select is(pg_temp.asked(6), '2: buddy donation reflection', 'their first missed day is asked for, and the ones after it aren''t');

-- The fee, and a pause and leave inside it. FEE-DEADLINE: the deadline is the 31st's close, so the 1st is the first day blocked.
insert into public.member_plans (id, space_id, name, amount_kobo)
select gen_random_uuid(), pg_temp.s(), 'Membership', 500000 where not exists (select 1 from public.member_plans where space_id = pg_temp.s());
insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at, grace_ends_at)
select pg_temp.s(), pg_temp.u(7), (select id from public.member_plans where space_id = pg_temp.s() limit 1), 'blocked', '2027-03-28 23:00+00', '2027-03-31 23:00+00'
on conflict do nothing;
update public.subscriptions set status = 'blocked', grace_ends_at = '2027-03-31 23:00+00' where space_id = pg_temp.s() and user_id = pg_temp.u(7);
insert into public.leave_days (space_id, user_id, day, status) values (pg_temp.s(), pg_temp.u(7), '2027-04-03', 'booked');
insert into public.pauses (space_id, user_id, start_day, end_day) values (pg_temp.s(), pg_temp.u(7), '2027-04-05', '2027-04-07');
select is((select string_agg(pg_temp.close(7, d::date), ', ') from generate_series('2027-04-01'::date, '2027-04-08', '1 day') d),
  'missed (paused), missed (paused), leave, missed (paused), paused, paused, paused, missed (paused)', 'an unpaid fee, with leave on the 3rd and a pause from the 5th to the 7th');
select is(pg_temp.asked(7), 'nothing', 'days paused only by an unpaid fee ask for nothing, of them or their buddy');
select is((select count(*)::int from public.miss_items where owner_id = pg_temp.u(8)), 0, 'the buddy owes no voice note');
create function pg_temp.fee(n int, p_grace text) returns void language sql as $$
  insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at, grace_ends_at)
  select pg_temp.s(), pg_temp.u(n), (select id from public.member_plans where space_id = pg_temp.s() limit 1), 'blocked', p_grace::timestamptz - interval '5 days', p_grace::timestamptz
   where not exists (select 1 from public.subscriptions where space_id = pg_temp.s() and user_id = pg_temp.u(n));
  update public.subscriptions set status = 'blocked', grace_ends_at = p_grace::timestamptz where space_id = pg_temp.s() and user_id = pg_temp.u(n) $$;
create function pg_temp.fee_paid(n int) returns void language sql as $$
  update public.subscriptions set status = 'active', grace_ends_at = null where space_id = pg_temp.s() and user_id = pg_temp.u(n) $$;

-- The fee and a voice note owed to a buddy, both overdue: the note asks once, as it would without the fee.
savepoint fee_first;
delete from public.day_results where user_id = pg_temp.u(7); delete from private.free_missed_days where user_id = pg_temp.u(7);
delete from public.pauses where user_id = pg_temp.u(7); delete from public.leave_days where user_id = pg_temp.u(7);
select pg_temp.close(8, '2027-04-01');
select pg_temp.close(7, d::date) from generate_series('2027-04-01'::date, '2027-04-03', '1 day') d;
select pg_temp.at('2027-04-04 08:00+00');
select pg_temp.fee_paid(7);
select is(pg_temp.close(7, '2027-04-04') || ' / ' || pg_temp.asked(7), 'missed (paused) / 2: buddy donation reflection',
  'the 1st is only the fee: nothing. The 2nd is their late note to a buddy too: asked for once. Paying the fee changes nothing after it');
rollback to savepoint fee_first;

-- Paid in the middle, and then an ordinary missed day.
select pg_temp.at('2027-04-09 08:00+00');
select is(pg_temp.tick(7, '2027-04-09'), 'ticking_blocked', 'the fee still unpaid on the 9th');
select pg_temp.fee_paid(7);
select is(pg_temp.tick(7, '2027-04-09') || ', ' || pg_temp.close(7, '2027-04-09'), 'ok, perfect', 'paid: ticking is back');
select is(pg_temp.close(7, '2027-04-10') || ' / ' || pg_temp.asked(7), 'missed / 10: buddy donation reflection', 'the next missed day is an ordinary one, asked for in full');
select is(private.close_member_day(pg_temp.s(), pg_temp.u(7), '2027-04-02')::text || ' / ' || pg_temp.asked(7), 'missed / 10: buddy donation reflection',
  'a fee day counted again after paying still asks for nothing');

-- A missed day and the fee overdue together, the fee paid in the middle.
select pg_temp.close(8, '2027-04-01');
select pg_temp.fee(8, '2027-04-03 10:00+00');
select pg_temp.close(8, '2027-04-02');
select is((select string_agg(distinct note, ',') from private.overdue_items(pg_temp.s(), pg_temp.u(8), '2027-04-03 23:00+00')) || ' / ' || pg_temp.close(8, '2027-04-03'),
  'membership fee / missed (paused)', 'setup: on the 3rd the fee is overdue as well as the voice note');
select pg_temp.at('2027-04-04 08:00+00');
select pg_temp.fee_paid(8);
select is(pg_temp.tick(8, '2027-04-04') || ' / ' || pg_temp.close(8, '2027-04-04'), 'ticking_blocked / missed (paused)', 'the fee paid on the 4th: the missed day''s voice note still pauses ticking');
select is(pg_temp.asked(8), '1: buddy donation reflection', 'one missed day asked for, however the two overlap');
select pg_temp.at('2027-04-05 08:00+00');
select pg_temp.pay(8);
select is(pg_temp.tick(8, '2027-04-05') || ', ' || pg_temp.close(8, '2027-04-05'), 'ok, perfect', 'and once it''s handed in, ticking is back');

-- Leave inside a pause that came from a missed day.
select pg_temp.close(2, '2027-04-01');
select pg_temp.close(2, '2027-04-02');
insert into public.leave_days (space_id, user_id, day, status) values (pg_temp.s(), pg_temp.u(2), '2027-04-03', 'booked');
select is(pg_temp.close(2, '2027-04-03') || ', ' || pg_temp.close(2, '2027-04-04') || ' / ' || pg_temp.asked(2), 'leave, missed (paused) / 1: buddy donation reflection', 'the same with leave after a missed day');

-- Someone who owed for several days before the rule: it all stays, and nothing is added.
select pg_temp.rule('paused_days_add_nothing', '2027-04-04 12:00+00');
select pg_temp.close(4, d::date) from generate_series('2027-04-01'::date, '2027-04-03', '1 day') d;
create temp table owed_before as select id, day, kind, status, due_at, amount_kobo, owner_id from public.miss_items where member_id = pg_temp.u(4);
select is(pg_temp.asked(4), '1: buddy donation reflection, 2: buddy donation reflection, 3: buddy donation reflection', 'before the rule, every paused day was asked for');
select is(pg_temp.close(4, '2027-04-04') || ' / ' || pg_temp.close(4, '2027-04-05'), 'missed (paused) / missed (paused)', 'the rule begins on the 4th');
select set_eq('select id, day, kind, status, due_at, amount_kobo, owner_id from public.miss_items where member_id = pg_temp.u(4)', 'select * from owed_before',
  'what they owed is exactly the same, and nothing is added');
select is(pg_temp.close(4, '2027-04-02') || ' / ' || pg_temp.asked(4), 'missed (paused) / 1: buddy donation reflection, 2: buddy donation reflection, 3: buddy donation reflection',
  'an old day counted again keeps what it asked for');
select pg_temp.rule('paused_days_add_nothing', '2027-01-01 00:00+00');

-- A day that asked for nothing never starts to, whatever happens to the first one.
savepoint cleared;
select pg_temp.at('2027-04-05 12:00+00');
select pg_temp.act_as(9);
select public.clear_missed_items(pg_temp.s(), pg_temp.u(2), '2027-04-01');
reset role;
select is(private.close_member_day(pg_temp.s(), pg_temp.u(2), '2027-04-02')::text || ' / ' || pg_temp.asked(2), 'missed / nothing', 'the 1st cleared by an admin: the 2nd, counted again, still asks for nothing');
rollback to savepoint cleared;
select pg_temp.at('2027-04-05 12:00+00');
insert into public.missed_day_undos (space_id, user_id, day, undone_at, batch, followed) values (pg_temp.s(), pg_temp.u(2), '2027-04-01', private.rules_now(), gen_random_uuid(), false);
select is(private.close_member_day(pg_temp.s(), pg_temp.u(2), '2027-04-04')::text || ' / ' || (select count(*) from public.miss_items where member_id = pg_temp.u(2) and day > '2027-04-01'),
  'missed / 0', 'the 1st undone: the 4th, counted again, still asks for nothing');
rollback to savepoint cleared;
select pg_temp.at('2027-04-05 12:00+00');
savepoint undone;
select pg_temp.act_as(9);
select public.undo_missed_day(pg_temp.s(), pg_temp.u(2), '2027-04-01', 'The app was down that evening.');
reset role;
select is((select string_agg(to_char(day, 'FMDD') || ' ' || status, ', ' order by day) from public.day_results where user_id = pg_temp.u(2) and day < '2027-04-05'),
  '1 pardoned, 2 missed, 3 leave, 4 missed', 'the 1st undone, but they also owed their buddy a voice note: the paused days stay missed');
rollback to savepoint undone;
update public.miss_items set status = 'void', voided_at = now() where owner_id = pg_temp.u(2) and member_id = pg_temp.u(1);
select pg_temp.act_as(9);
select public.undo_missed_day(pg_temp.s(), pg_temp.u(2), '2027-04-01', 'The app was down that evening.');
reset role;
select is((select string_agg(to_char(day, 'FMDD') || ' ' || status, ', ' order by day) from public.day_results where user_id = pg_temp.u(2) and day < '2027-04-05'),
  '1 pardoned, 2 pardoned, 3 leave, 4 pardoned', 'undoing the first day still undoes the days it alone had paused');
rollback to savepoint cleared;

-- ==== TICKS-WHILE-CHECKED ====
-- From the 11th, with a clean slate.
delete from public.miss_items where space_id = pg_temp.s();
delete from public.subscriptions where space_id = pg_temp.s();
delete from private.free_missed_days where space_id = pg_temp.s();
select pg_temp.close(1, '2027-04-10');
update public.miss_items set status = 'void', voided_at = now() where member_id = pg_temp.u(1) and kind = 'donation';
select pg_temp.at('2027-04-11 08:00+00');
select pg_temp.whatsapp(1, pg_temp.item(1, '2027-04-10', 'reflection_note'));
select pg_temp.at('2027-04-11 10:00+00');
select is(pg_temp.tick(1, '2027-04-11'), 'ok', 'sent on WhatsApp in time, not checked, past the deadline: they can tick');
select is((select count(*)::int from private.overdue_items(pg_temp.s(), pg_temp.u(1), private.rules_now())), 0, 'nothing is overdue');
select is((select line from private.paused_line(pg_temp.s(), pg_temp.u(1), private.rules_now())), null, 'and no reminder says ticking is paused');
select is(pg_temp.close(1, '2027-04-11'), 'perfect', 'nobody checked before 11pm, and the day still counts');

-- The buddy: nothing sent, then a late tap.
select pg_temp.at('2027-04-11 10:00+00');
select is(pg_temp.tick(2, '2027-04-11'), 'ticking_blocked', 'a buddy who hasn''t said they sent theirs is paused at 9am');
select pg_temp.at('2027-04-11 15:00+00');
select pg_temp.whatsapp(2, pg_temp.item(1, '2027-04-10', 'buddy_note'));
select is(pg_temp.tick(2, '2027-04-11'), 'ok', 'saying so late brings ticking back at once, as recording it does');

-- Checked the next day: it's there.
select pg_temp.at('2027-04-12 08:00+00');
select pg_temp.review(pg_temp.item(1, '2027-04-10', 'buddy_note'), true);
select is(pg_temp.close(2, '2027-04-11'), 'perfect', 'confirmed the day after: the buddy''s 11th counts');

-- Checked the next day: it isn't there.
select pg_temp.at('2027-04-12 10:00+00');
create temp table coins_before as select pg_temp.coins(1) as n;
select pg_temp.review(pg_temp.item(1, '2027-04-10', 'reflection_note'), false);
select is(pg_temp.tick(1, '2027-04-12'), 'ticking_blocked', 'asked for again: ticking is paused from that moment');
select is((select body from public.notifications where user_id = pg_temp.u(1) and title = 'Please send it again'),
  'An admin asked you to redo your voice note. Open it to see why. Ticking is paused until you do.', 'and they are told so');
select is(private.close_member_day(pg_temp.s(), pg_temp.u(1), '2027-04-11')::text || ' ' || (select n = pg_temp.coins(1) from coins_before), 'perfect true',
  'the day they had ticked while it waited stays theirs, with its coins, if it is counted again');
select pg_temp.whatsapp(1, pg_temp.item(1, '2027-04-10', 'reflection_note'));
select is(pg_temp.tick(1, '2027-04-12'), 'ok', 'sent again: ticking is back');
select is((select body from public.notifications where user_id = pg_temp.u(9) and title like '%waiting%'), null, 'setup: the admin has had no reminder yet');
select pg_temp.at('2027-04-12 21:05+00');
select private.queue_whatsapp_waiting(pg_temp.s(), pg_temp.u(9), private.rules_now());
-- ADMIN-WAITING (790000): what waits, counted as Admin home counts it, and still no deadline that a day depends on.
select is((select body from public.notifications where user_id = pg_temp.u(9) and title like '%waiting%'), '1 voice note or proof to confirm.', 'the admin''s 9pm reminder');

-- Asked for again before the deadline: nothing is paused, and the message doesn't say it is.
select pg_temp.close(3, '2027-04-10');
select pg_temp.at('2027-04-11 07:00+00');
select pg_temp.whatsapp(3, pg_temp.item(3, '2027-04-10', 'reflection_note'));
select pg_temp.review(pg_temp.item(3, '2027-04-10', 'reflection_note'), false);
select is(pg_temp.tick(3, '2027-04-11') || ' / ' || (select body from public.notifications where user_id = pg_temp.u(3) and title = 'Please send it again'),
  'ok / An admin asked you to redo your voice note. Open it to see why.', 'asked again before 9am: still ticking');

-- Asked for again late at night: until 9am. asks(n, when): n's 10th was missed, they sent the note on WhatsApp at 8am on the 11th.
create function pg_temp.sent(n int) returns void language plpgsql as $$
begin
  perform pg_temp.close(n, '2027-04-10');
  update public.miss_items set status = 'void', voided_at = now() where member_id = pg_temp.u(n) and kind <> 'reflection_note';
  perform pg_temp.at('2027-04-11 08:00+00');
  perform pg_temp.whatsapp(n, pg_temp.item(n, '2027-04-10', 'reflection_note'));
end $$;
create function pg_temp.again(n int) returns text language sql as $$
  select string_agg(body, ' // ' order by created_at) from public.notifications where user_id = pg_temp.u(n) and title = 'Please send it again' $$;
savepoint night;
delete from public.notifications where space_id = pg_temp.s();
delete from public.miss_items where space_id = pg_temp.s();
delete from public.day_results where space_id = pg_temp.s() and day >= '2027-04-09';
select pg_temp.sent(4);
select private.queue_notification(pg_temp.s(), pg_temp.u(4), 'deadline', 'Your reflection is due', 'By 9am.', '/today', 'item:' || pg_temp.item(4, '2027-04-10', 'reflection_note') || ':2h', true);
select pg_temp.at('2027-04-11 22:45+00');
select pg_temp.review(pg_temp.item(4, '2027-04-10', 'reflection_note'), false);
select is(pg_temp.again(4), 'An admin asked you to redo your voice note. Open it to see why. Send it by 9am Mon 12 Apr.', 'asked again at 10:45pm: told they have until 9am');
select pg_temp.at('2027-04-11 22:50+00');
select is(pg_temp.tick(4, '2027-04-11') || ', ' || pg_temp.close(4, '2027-04-11'), 'ok, perfect', 'they can still tick, and that day counts');
select is((select count(*)::int from public.notifications where user_id = pg_temp.u(4) and dedupe_key like 'item:%:2h'), 0, 'the new deadline can have its own reminder');
select pg_temp.at('2027-04-12 08:59+00');
select is(pg_temp.tick(4, '2027-04-12'), 'ok', 'still ticking at 8:59am');
select pg_temp.at('2027-04-12 09:01+00');
select is((select count(*)::int from private.overdue_items(pg_temp.s(), pg_temp.u(4), private.rules_now())), 1, 'paused from 9am');
select is(private.close_member_day(pg_temp.s(), pg_temp.u(4), '2027-04-11')::text, 'perfect', 'the 11th, counted again, stays theirs');

select pg_temp.sent(3);
select pg_temp.at('2027-04-12 08:50+00');
select pg_temp.review(pg_temp.item(3, '2027-04-10', 'reflection_note'), false);
select is(pg_temp.tick(3, '2027-04-12') || ' / ' || pg_temp.again(3), 'ok / An admin asked you to redo your voice note. Open it to see why. Send it by 9am Mon 12 Apr.', 'asked again at 8:50am: until 9am that morning');
select pg_temp.at('2027-04-12 09:00+00');
select is((select count(*)::int from private.overdue_items(pg_temp.s(), pg_temp.u(3), private.rules_now())), 1, 'and not a minute longer');

select pg_temp.sent(6);
select pg_temp.at('2027-04-12 09:10+00');
select pg_temp.review(pg_temp.item(6, '2027-04-10', 'reflection_note'), false);
select is(pg_temp.tick(6, '2027-04-12') || ' / ' || pg_temp.again(6), 'ticking_blocked / An admin asked you to redo your voice note. Open it to see why. Ticking is paused until you do.', 'asked again at 9:10am: paused at once, with the day still ahead of them');

-- A day a late note had already cost keeps its result: everything was ticked at 8am, and the note to the buddy never came.
select pg_temp.close(1, '2027-04-10');
select pg_temp.at('2027-04-11 08:00+00');
do $$ begin perform pg_temp.tick(2, '2027-04-11'); end $$;
select is(pg_temp.close(2, '2027-04-11'), 'missed (paused)', 'setup: a late note to a buddy costs the 11th');
select pg_temp.at('2027-04-12 10:00+00');
select pg_temp.whatsapp(2, pg_temp.item(1, '2027-04-10', 'buddy_note'));
select pg_temp.at('2027-04-12 22:45+00');
select pg_temp.review(pg_temp.item(1, '2027-04-10', 'buddy_note'), false);
select is(private.close_member_day(pg_temp.s(), pg_temp.u(2), '2027-04-11')::text || ' / ' || pg_temp.asked(2), 'missed / 11: buddy donation reflection', 'more time tonight doesn''t reach back: the 11th stays missed, and owed');
select is(pg_temp.close(2, '2027-04-13') || ' / ' || pg_temp.asked(2), 'missed (paused) / 11: buddy donation reflection', 'and the same note never asks a second time');

-- In the member's own time zone, whatever the group's: 10:45pm in Toronto is 2:45am UTC.
update public.space_settings set use_member_time_zone = true where space_id = pg_temp.s();
update public.profiles set time_zone = 'America/Toronto' where id = pg_temp.u(5);
select is(array[private.night_until(pg_temp.s(), pg_temp.u(5), '2027-04-12 02:45+00'), private.night_until(pg_temp.s(), pg_temp.u(5), '2027-04-12 04:30+00'),
                private.night_until(pg_temp.s(), pg_temp.u(5), '2027-04-12 00:59+00'), private.night_until(pg_temp.s(), pg_temp.u(5), '2027-04-12 13:10+00')],
  array['2027-04-12 13:00+00', '2027-04-12 13:00+00', null, null]::timestamptz[], '9am in Toronto, asked at 10:45pm or 12:30am; nothing at 8:59pm or 9:10am');
rollback to savepoint night;

-- A note recorded in the app, asked for again the next afternoon: the day ticked while it waited stays theirs too.
select pg_temp.close(7, '2027-04-10');
update public.miss_items set status = 'void', voided_at = now() where kind = 'donation' and member_id = pg_temp.u(7);
select pg_temp.at('2027-04-11 08:00+00'); select pg_temp.pay(7); do $$ begin perform pg_temp.tick(7, '2027-04-11'); end $$; select pg_temp.close(7, '2027-04-11');
select pg_temp.at('2027-04-12 14:00+00');
select pg_temp.review(pg_temp.item(7, '2027-04-10', 'reflection_note'), false);
select is(pg_temp.tick(7, '2027-04-12') || ' / ' || private.close_member_day(pg_temp.s(), pg_temp.u(7), '2027-04-11'), 'ticking_blocked / perfect', 'recorded in the app, asked again: paused now, and yesterday stays theirs');

-- A day that closed under the old rule stays as it closed.
select pg_temp.rule('ticks_while_checked', '2027-04-12 00:00+00');
select pg_temp.close(5, '2027-04-10');
select pg_temp.at('2027-04-11 08:00+00');
select pg_temp.whatsapp(5, pg_temp.item(5, '2027-04-10', 'reflection_note'));
select is(pg_temp.close(5, '2027-04-11'), 'missed (paused)', 'before the rule, a note nobody had checked by 11pm lost the day');
select pg_temp.at('2027-04-12 08:00+00');
select is(private.close_member_day(pg_temp.s(), pg_temp.u(5), '2027-04-11')::text, 'missed', 'after it, that day stays missed if it is counted again');
select is(pg_temp.tick(5, '2027-04-12'), 'ok', 'and the same note no longer stops today''s ticks');

select ok(not has_function_privilege('authenticated', 'private.paused_day_adds_nothing(uuid,uuid,date,boolean)', 'execute')
      and not has_table_privilege('authenticated', 'private.free_missed_days', 'select') and not has_table_privilege('authenticated', 'private.note_checks', 'select')
      and not has_table_privilege('authenticated', 'private.rule_dates', 'update')
      and not has_table_privilege('authenticated', 'private.deadlines_moved', 'select') and not has_function_privilege('authenticated', 'private.night_until(uuid,uuid,timestamptz)', 'execute'), 'none of it can be reached from the app');
select * from finish();
rollback;
