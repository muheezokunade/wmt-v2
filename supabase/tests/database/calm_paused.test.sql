-- CALM-PAUSED (998300): fewer notices that say the same thing while ticking is paused. Off: as before. On: 5:35am as now;
-- 8:05pm only when they can still clear it that evening, and only on the first five blocked days, with words that say what to do;
-- one reminder an hour before a voice note is due, not two. Made-up people only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(17);

create function pg_temp.u(p text) returns uuid language sql as $$ select ('8c000000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.s() returns uuid language sql as $$ select '8c000000-0000-4000-8000-0000000000a0'::uuid $$;
create function pg_temp.calm(p boolean) returns void language sql as $$ update public.platform_flags set enabled = p where key = 'calm_paused' $$;
create function pg_temp.titles(p text, p_like text) returns text language sql as $$
  select coalesce(array_agg(title || ' ' || dedupe_key order by dedupe_key)::text, '{}') from public.notifications
   where user_id = pg_temp.u(p) and title like p_like $$;
create function pg_temp.at(p text) returns void language plpgsql as $$
begin
  perform set_config('wmt.test_now', p, true);
  perform private.queue_due_notifications();
end $$;

select is((select enabled from public.platform_flags where key = 'calm_paused'), false, 'the calm_paused switch starts off');

select set_config('wmt.test_now', '2026-12-30 12:00+00', true);
-- 11: fee unpaid, flag off. 12: fee unpaid, flag on. 13: on, five days already blocked. 14: on, a donation proof sent and waiting.
-- 15: on, her reflection due at 9am. 16: off, the same. 17: on, her buddy's note owed (her buddy is 15).
insert into auth.users (id, email) select pg_temp.u(x), 'cp-' || x || '@example.test' from unnest(array['01','11','12','13','14','15','16','17']) x;
update public.profiles set first_name = 'Made-up ' || right(id::text, 2), time_zone = 'Africa/Lagos'
 where id in (select pg_temp.u(x) from unnest(array['01','11','12','13','14','15','16','17']) x);
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'cp-space', 'Made-up group');
insert into public.space_settings (space_id) values (pg_temp.s());
insert into public.memberships (space_id, user_id, role)
select pg_temp.s(), pg_temp.u(x), (case x when '01' then 'owner' else 'member' end)::public.space_role
  from unnest(array['01','11','12','13','14','15','16','17']) x;
insert into public.member_plans (id, space_id, name, amount_kobo) values ('8c000000-0000-4000-8000-0000000000b1', pg_temp.s(), 'Monthly', 500000);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
select pg_temp.s(), pg_temp.u(x), '8c000000-0000-4000-8000-0000000000b1', 'active', '2026-11-30 23:00+00', '2026-12-31 23:00+00', '2026-12-31 23:00+00'
  from unnest(array['11','12','13']) x;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('8c000000-0000-4000-8000-0000000000c' || right(x, 1))::uuid, pg_temp.s(), pg_temp.u(x), date '2027-01-01', 'faith', 'Made-up goal', 10, 'times'
  from unnest(array['11','12','13','14','15','16','17']) x;
insert into public.tasks (space_id, owner_id, goal_id, title, schedule, anchor, must, amount, effective_from)
select pg_temp.s(), pg_temp.u(x), ('8c000000-0000-4000-8000-0000000000c' || right(x, 1))::uuid, 'Made-up task', 'daily', 'morning', true, 1, date '2027-01-01'
  from unnest(array['11','12','13','14','15','16','17']) x;

-- 1 January: no card, so the fee waits until 11pm on the 6th; the 7th is the first blocked day.
select set_config('wmt.test_now', '2027-01-01 08:00+00', true);
select private.renewal_missed(id, 'no reusable card: renew link sent') from public.subscriptions where space_id = pg_temp.s();
-- 13 has been blocked since 2 January: the five days before the 8th closed blocked.
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, blocked)
select pg_temp.s(), pg_temp.u('13'), d::date, 'missed', 1, 0, 0, true from generate_series(timestamp '2027-01-03', timestamp '2027-01-07', interval '1 day') d;
-- 14: a voice note sent on WhatsApp and waiting for an admin. Since TICKS-WHILE-CHECKED that clears the block at the tap, so the
-- rule's start is moved past these dates here, to have something that still blocks while they can do nothing.
update private.rule_dates set starts_at = '2027-02-01 00:00+00' where rule = 'ticks_while_checked';
insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds, status, submitted_at, submitted_via)
values (pg_temp.s(), pg_temp.u('14'), pg_temp.u('14'), '2027-01-05', 'reflection_note', '2027-01-06 08:00+00', 120, 'submitted', '2027-01-06 07:00+00', 'whatsapp');

select is(private.blocked_days_before(pg_temp.s(), pg_temp.u('13'), '2027-01-08'), 5, 'five blocked days in a row before the 8th');
select is(private.blocked_days_before(pg_temp.s(), pg_temp.u('13'), '2027-01-09'), 0, 'a day with no blocked result breaks the run');

-- The 7th: "Ticking is paused" once for everyone who owes something (on or off).
select set_config('wmt.test_now', '2027-01-07 07:00+00', true);
select private.block_lapsed_memberships();
select pg_temp.at('2027-01-07 07:00+00');

-- The 8th, 5:35am and 8:05pm, with the switch off for 11 and on for 12, 13 and 14 (it is one switch, so turned per call).
select pg_temp.calm(false);
select pg_temp.at('2027-01-08 04:35+00');
select pg_temp.at('2027-01-08 19:05+00');
select is(pg_temp.titles('11', 'Ticking is still%'),
  '{"Ticking is still paused morning:2027-01-08","Ticking is still paused nudge:2027-01-08"}', 'off: the same words morning and evening, as before');
delete from public.notifications where space_id = pg_temp.s() and dedupe_key like '%:2027-01-08';

select pg_temp.calm(true);
select pg_temp.at('2027-01-08 04:35+00');
select pg_temp.at('2027-01-08 19:05+00');
select is(pg_temp.titles('12', 'Ticking is still%'), '{"Ticking is still paused morning:2027-01-08"}', 'on: the morning one as now');
select is(pg_temp.titles('12', 'There’s still time today'), '{"There’s still time today nudge:2027-01-08"}', 'on: the evening one is new words');
select is((select body from public.notifications where user_id = pg_temp.u('12') and dedupe_key = 'nudge:2027-01-08'),
  'Pay ₦5,000 on your Membership page before 11pm, and you can tick today.', 'it says what to do, and by when');
select is(pg_temp.titles('13', 'Ticking is still%'), '{"Ticking is still paused morning:2027-01-08"}', 'after five blocked days: the morning one');
select is(pg_temp.titles('13', 'There’s still time today'), '{}', 'and no evening one');
select is(pg_temp.titles('14', 'There’s still time today') || pg_temp.titles('14', '%still paused%'), '{}{"Ticking is still paused morning:2027-01-08"}',
  'only waiting for a check: nothing in the evening, since nothing can be done');
select is(private.paused_evening_line(pg_temp.s(), pg_temp.u('14'), '2027-01-08 19:05+00'), null, 'so no evening words for her');

-- The words for each thing that can be done.
insert into public.miss_items (id, space_id, owner_id, member_id, day, kind, due_at, min_seconds)
values ('8c000000-0000-4000-8000-0000000000d5', pg_temp.s(), pg_temp.u('15'), pg_temp.u('15'), '2027-01-09', 'reflection_note', '2027-01-10 08:00+00', 120),
       ('8c000000-0000-4000-8000-0000000000d6', pg_temp.s(), pg_temp.u('16'), pg_temp.u('16'), '2027-01-09', 'reflection_note', '2027-01-10 08:00+00', 120),
       ('8c000000-0000-4000-8000-0000000000d7', pg_temp.s(), pg_temp.u('17'), pg_temp.u('15'), '2027-01-09', 'buddy_note', '2027-01-10 08:00+00', 120);
select is(private.paused_evening_line(pg_temp.s(), pg_temp.u('15'), '2027-01-10 19:05+00'),
  'Record your voice note for Sat 9 Jan before 11pm, and you can tick today.', 'a reflection: record it');
select is(private.paused_evening_line(pg_temp.s(), pg_temp.u('17'), '2027-01-10 19:05+00'),
  'Send your voice note to Made-up 15 before 11pm, and you can tick today.', 'a buddy''s note: send it, to whom');
select is(private.paused_evening_line(pg_temp.s(), pg_temp.u('12'), '2027-01-08 19:05+00'),
  'Pay ₦5,000 on your Membership page before 11pm, and you can tick today.', 'the fee: pay it, how much');

-- A voice note due 9am on the 10th: on, one reminder at 8:05; off, one at 7:05 and one at 8:05 with the same words.
select pg_temp.calm(true);
select pg_temp.at('2027-01-10 06:05+00');
select pg_temp.at('2027-01-10 07:05+00');
select is(pg_temp.titles('15', 'Your reflection is due'), '{"Your reflection is due item:8c000000-0000-4000-8000-0000000000d5:1h"}', 'on: one reminder, an hour before');
select is(pg_temp.titles('17', '%needs you'), '{"Made-up 15 needs you item:8c000000-0000-4000-8000-0000000000d7:1h"}', 'on: the buddy''s note, the same');
select pg_temp.calm(false);
delete from public.notifications where user_id = pg_temp.u('16');
select pg_temp.at('2027-01-10 06:05+00');
select pg_temp.at('2027-01-10 07:05+00');
select is(pg_temp.titles('16', 'Your reflection is due'),
  '{"Your reflection is due item:8c000000-0000-4000-8000-0000000000d6:1h","Your reflection is due item:8c000000-0000-4000-8000-0000000000d6:2h"}',
  'off: two, as before');

select * from finish();
rollback;
