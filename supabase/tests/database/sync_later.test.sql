-- SYNC-LATER part A (#830, 27 Dec): a tick made before a day's lock counts if it reaches us within 14 days of that lock. A late
-- tick for a locked day isn't refused for what's overdue; when it turns a missed day round, what was owed is cancelled (what
-- was confirmed stays), the days it blocked are put right as "Undo a missed day" does, and the member and the buddy hear it.
-- Space S (WMT rules, NGN 5,000): u1 and u2 (Lagos) are buddies, each with two actions; u3 is on her own.
-- Own rows (5c1-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(30);

create function pg_temp.id(x text) returns uuid language sql as $$ select ('5c100000-0000-4000-8000-0000000000' || x)::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.id(p_user), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
-- A tick as the phone sends it: its own id, and the time the phone says it was made.
create function pg_temp.tick(p_task text, p_day text, p_made text, p_mutation uuid default gen_random_uuid()) returns jsonb language sql as $$
  select public.set_task_done(pg_temp.id(p_task), p_day::date, true, p_mutation, p_made::timestamptz, private.rules_now()) $$;  -- part B: the phone's clock is right
create function pg_temp.close(p_user text, p_day text) returns text language sql as $$
  select private.close_member_day(pg_temp.id('a1'), pg_temp.id(p_user), p_day::date)::text $$;
create function pg_temp.status(p_user text, p_day text) returns text language sql as $$
  select status::text from public.day_results where user_id = pg_temp.id(p_user) and day = p_day::date $$;
create function pg_temp.items(p_member text, p_day text) returns text language sql as $$
  select string_agg(kind || ':' || status, ',' order by kind::text) from public.miss_items where member_id = pg_temp.id(p_member) and day = p_day::date $$;
create function pg_temp.notices(p_user text) returns text language sql as $$
  select string_agg(title || ' | ' || body, ' || ' order by created_at, title) from public.notifications
   where user_id = pg_temp.id(p_user) and title = 'A missed day was undone' $$;

insert into auth.users (id, email) values (pg_temp.id('e1'), '5c1-1@example.test'), (pg_temp.id('e2'), '5c1-2@example.test'), (pg_temp.id('e3'), '5c1-3@example.test');
update public.profiles set time_zone = 'Africa/Lagos' where id in (pg_temp.id('e1'), pg_temp.id('e2'), pg_temp.id('e3'));
insert into public.spaces (id, slug, name) values (pg_temp.id('a1'), '5c1-sync', 'Sample Circle');
insert into public.space_settings (space_id, miss_pledge_kobo) values (pg_temp.id('a1'), 500000);
insert into public.memberships (space_id, user_id, role, created_at) values
  (pg_temp.id('a1'), pg_temp.id('e1'), 'member', '2027-03-01 06:00+00'),
  (pg_temp.id('a1'), pg_temp.id('e2'), 'member', '2027-03-01 06:00+00'),
  (pg_temp.id('a1'), pg_temp.id('e3'), 'member', '2027-03-01 06:00+00');
insert into public.buddy_families (id, space_id, name) values (pg_temp.id('f1'), pg_temp.id('a1'), 'Sample family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  (pg_temp.id('a1'), pg_temp.id('f1'), pg_temp.id('e1'), pg_temp.id('e2'), 'buddy', '2027-03-01');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  (pg_temp.id('b1'), pg_temp.id('a1'), pg_temp.id('e1'), '2027-03-01', 'health', 'Walk', 30, 'walks'),
  (pg_temp.id('b2'), pg_temp.id('a1'), pg_temp.id('e2'), '2027-03-01', 'health', 'Walk', 30, 'walks'),
  (pg_temp.id('b3'), pg_temp.id('a1'), pg_temp.id('e3'), '2027-03-01', 'health', 'Walk', 30, 'walks');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  (pg_temp.id('c1'), pg_temp.id('a1'), pg_temp.id('e1'), pg_temp.id('b1'), 'Walk', '2027-03-10'),
  (pg_temp.id('c2'), pg_temp.id('a1'), pg_temp.id('e1'), pg_temp.id('b1'), 'Stretch', '2027-03-10'),
  (pg_temp.id('c3'), pg_temp.id('a1'), pg_temp.id('e2'), pg_temp.id('b2'), 'Walk', '2027-03-10'),
  (pg_temp.id('c4'), pg_temp.id('a1'), pg_temp.id('e2'), pg_temp.id('b2'), 'Stretch', '2027-03-10'),
  (pg_temp.id('c5'), pg_temp.id('a1'), pg_temp.id('e3'), pg_temp.id('b3'), 'Walk', '2027-03-10');

-- 10 March. Nobody's ticks reach us before the lock (23:00 Lagos, 22:00 UTC). u2 and u3 did theirs; u1 too, but her phone
-- was offline. -----------------------------------------------------------------------------------------------------------
select pg_temp.at('2027-03-10 21:00+00');
select pg_temp.act_as('e2');
select pg_temp.tick('c3', '2027-03-10', '2027-03-10 20:00+00'), pg_temp.tick('c4', '2027-03-10', '2027-03-10 20:00+00');
reset role;
select pg_temp.at('2027-03-10 22:05+00');
select is(pg_temp.close('e1', '2027-03-10'), 'missed', '(setup) u1''s 10th closes as missed');
select is(pg_temp.close('e2', '2027-03-10'), 'perfect', '(setup) u2''s 10th is perfect');
select is(pg_temp.close('e3', '2027-03-10'), 'missed', '(setup) u3''s 10th closes as missed');
select is(pg_temp.items('e1', '2027-03-10'), 'buddy_note:open,donation:open,reflection_note:open',
  '(setup) u1 owes a reflection and a donation; u2 owes u1 a buddy note');

-- 11 March: the 9am deadline passes, so ticking is blocked for both of them all day; neither is let in for the 11th. ---------
select pg_temp.at('2027-03-11 12:00+00');
select pg_temp.act_as('e1');
select throws_ok($$ select pg_temp.tick('c1', '2027-03-11', '2027-03-11 11:00+00') $$, 'P0001', 'ticking_blocked',
  'today''s ticks are still blocked while something is overdue');
select pg_temp.act_as('e2');
select throws_ok($$ select pg_temp.tick('c3', '2027-03-11', '2027-03-11 11:00+00') $$, 'P0001', 'ticking_blocked',
  'and so are her buddy''s, while the buddy note is overdue');
reset role;
-- u2 never sends the buddy note, and u1 sends nothing.
select pg_temp.at('2027-03-11 22:05+00');
select is(pg_temp.close('e1', '2027-03-11'), 'missed', '(setup) u1''s 11th is missed, blocked at its lock');
select is(pg_temp.close('e2', '2027-03-11'), 'missed', '(setup) and so is u2''s: the buddy note for u1''s 10th was overdue');
select ok((select blocked from public.day_results where user_id = pg_temp.id('e1') and day = '2027-03-11'), '(setup) u1''s 11th was blocked');

-- 12 March, 10:00 Lagos: u1's phone comes back online and sends the 10th's two ticks, made at 9pm on the 10th. --------------
-- That is 12 hours after the lock, with the 9am deadline long past: they count.
select pg_temp.at('2027-03-12 09:00+00');
select pg_temp.act_as('e1');
select lives_ok($$ select pg_temp.tick('c1', '2027-03-10', '2027-03-10 20:00+00', pg_temp.id('d1')) $$,
  'a tick made before the lock, 35 hours late, with the deadline passed, is taken');
select is(pg_temp.tick('c2', '2027-03-10', '2027-03-10 20:00+00', pg_temp.id('d2')) ->> 'done', '2', 'and so is the second');
select is(pg_temp.tick('c2', '2027-03-10', '2027-03-10 20:00+00', pg_temp.id('d2')) ->> 'done', '2', 'sent twice, it''s still one tick');
reset role;
select is(pg_temp.status('e1', '2027-03-10'), 'perfect', 'u1''s 10th counts now: perfect');
select is((select sum(amount)::int from public.coin_ledger where user_id = pg_temp.id('e1') and key = 'day:2027-03-10'), 3, 'with its 3 coins');
select is(pg_temp.items('e1', '2027-03-10'), 'buddy_note:void,donation:void,reflection_note:void',
  'what was owed for it is cancelled, the buddy''s note too');
select is(pg_temp.status('e1', '2027-03-11'), 'pardoned', 'her 11th, missed only because the 10th blocked it, is put right');
select is(pg_temp.status('e2', '2027-03-11'), 'pardoned', 'so is her buddy''s 11th, blocked only by the note for u1''s 10th');
select is(pg_temp.items('e1', '2027-03-11'), null, 'and the 11th asks for nothing (a day blocked by an earlier one never did)');
select is((select count(*)::int from public.missed_day_undos where user_id in (pg_temp.id('e1'), pg_temp.id('e2')) and followed), 2,
  'recorded as followed undos, as "Undo a missed day" does it');
select is(pg_temp.notices('e1'), 'A missed day was undone | 2 days from Wed 10 Mar no longer count as missed. Your streak is kept, and what was owed for them is cancelled.',
  'u1 hears it once, for both days');
select is((select string_agg(title, ' / ' order by title) from public.notifications where user_id = pg_temp.id('e2')
              and (title like 'Voice note cleared%' or title = 'A missed day was undone')),
  'A missed day was undone / Voice note cleared for Wed 10 Mar', 'u2 hears that her note is cleared, and that her 11th counts again');
select is((select count(*)::int from public.audit_log where target_id = pg_temp.id('e1') and action = 'day.counted_late' and details ->> 'day' = '2027-03-10'), 1,
  'admins see that the 10th counted late');

-- The limits, for u3 (nothing owed after she pays) ---------------------------------------------------------------------------
update public.miss_items set status = 'confirmed', submitted_at = '2027-03-11 07:00+00', confirmed_at = '2027-03-11 07:00+00'
 where member_id = pg_temp.id('e3');
select pg_temp.at('2027-03-24 21:59+00');
select pg_temp.act_as('e3');
select throws_ok($$ select pg_temp.tick('c5', '2027-03-10', '2027-03-10 22:00:01+00') $$, 'P0001', 'day_locked',
  'a tick made one second after the lock is refused, however soon it arrives');
select lives_ok($$ select pg_temp.tick('c5', '2027-03-10', '2027-03-10 21:59:59+00') $$, '13 days and 23 hours later, a tick made before the lock counts');
reset role;
select is(pg_temp.status('e3', '2027-03-10'), 'perfect', 'her 10th counts');
select is(pg_temp.items('e3', '2027-03-10'), 'donation:confirmed,reflection_note:confirmed', 'what she had already done and was confirmed stays as it is');
select is((select count(*)::int from public.notifications where user_id = pg_temp.id('e3') and title = 'A missed day was undone'), 1, 'and she is told');
select pg_temp.at('2027-03-25 22:01+00');
select pg_temp.act_as('e3');
select throws_ok($$ select pg_temp.tick('c5', '2027-03-11', '2027-03-11 20:00+00') $$, 'P0001', 'day_locked',
  'more than 14 days after the lock, a tick is refused');
reset role;

-- Undone already: a late tick on a day that was put right works it out again without telling anyone twice. -----------------
select pg_temp.at('2027-03-13 09:00+00');
select pg_temp.act_as('e2');
select lives_ok($$ select pg_temp.tick('c3', '2027-03-11', '2027-03-11 20:00+00') $$, 'a late tick on an undone day is taken');
reset role;
select is((select count(*)::int from public.notifications where user_id = pg_temp.id('e2') and title = 'A missed day was undone'), 1,
  'and, as it wasn''t missed any more, nobody is told again');

select * from finish();
rollback;
