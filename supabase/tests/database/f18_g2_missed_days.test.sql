-- F-18 group 2: missed-day penalties, review and coin bail-outs, from the request to the rows.
-- One synthetic member (A) misses three days and so owes items on each; B is her buddy; R is an
-- admin who reviews; X is an admin of another Space. Proves authorisation, repeats, audit and
-- reconstruction, including A's one balance shared across several items. Locking needs two real
-- sessions: supabase/tests/f18_coin_paths_local.sh g2. Synthetic data only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(31);
-- PAUSED-DAYS: this file needs several days owed in a row, so its days closed before that rule began.
update private.rule_dates set starts_at = 'infinity' where rule = 'paused_days_add_nothing';

insert into auth.users (id, email) values
  ('f1820000-0000-4000-8000-0000000000a1', 'f18-g2-a@example.test'),
  ('f1820000-0000-4000-8000-0000000000b1', 'f18-g2-b@example.test'),
  ('f1820000-0000-4000-8000-0000000000d1', 'f18-g2-reviewer@example.test'),
  ('f1820000-0000-4000-8000-0000000000e1', 'f18-g2-other-admin@example.test');
update public.profiles set gender = 'sister', time_zone = 'UTC' where id::text like 'f1820000-%';
insert into public.spaces (id, slug, name) values
  ('f1820000-0000-4000-8000-000000000001', 'f18-g2', 'F18 group 2, disposable'),
  ('f1820000-0000-4000-8000-000000000009', 'f18-g2-other', 'F18 other Space, disposable');
-- Every missed day asks for a voice note (100 coins to bail out), a buddy note (no bail-out) and
-- a NGN 1,000 donation (50 coins to bail out).
insert into public.space_settings (space_id, miss_reflection_note, miss_buddy_note, blocked_day_is_missed, miss_pledge_kobo)
values ('f1820000-0000-4000-8000-000000000001', true, true, true, 100000)
on conflict (space_id) do update set miss_reflection_note = true, miss_buddy_note = true, blocked_day_is_missed = true, miss_pledge_kobo = 100000;
insert into public.memberships (space_id, user_id, created_at, role) values
  ('f1820000-0000-4000-8000-000000000001', 'f1820000-0000-4000-8000-0000000000a1', '2030-01-01', 'member'),
  ('f1820000-0000-4000-8000-000000000001', 'f1820000-0000-4000-8000-0000000000b1', '2030-01-01', 'member'),
  ('f1820000-0000-4000-8000-000000000001', 'f1820000-0000-4000-8000-0000000000d1', '2030-01-01', 'admin'),
  ('f1820000-0000-4000-8000-000000000009', 'f1820000-0000-4000-8000-0000000000e1', '2030-01-01', 'admin');
insert into public.buddy_families (id, space_id, name) values ('f1820000-0000-4000-8000-000000000002', 'f1820000-0000-4000-8000-000000000001', 'F18 fictional family');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on) values
  ('f1820000-0000-4000-8000-000000000001', 'f1820000-0000-4000-8000-000000000002',
   'f1820000-0000-4000-8000-0000000000a1', 'f1820000-0000-4000-8000-0000000000b1', 'buddy', '2030-01-01');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('f1820000-0000-4000-8000-000000000003', 'f1820000-0000-4000-8000-000000000001', 'f1820000-0000-4000-8000-0000000000a1', '2030-01-01', 'faith', 'F18 goal', 30, 'days');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  ('f1820000-0000-4000-8000-0000000000c1', 'f1820000-0000-4000-8000-000000000001', 'f1820000-0000-4000-8000-0000000000a1',
   'f1820000-0000-4000-8000-000000000003', 'F18 action', '2030-01-01');
insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds) values
  ('f1820000-0000-4000-8000-0000000000f1', 'f1820000-0000-4000-8000-000000000001', 'f1820000-0000-4000-8000-0000000000a1', 'reflection_note', 'audio/webm', 1000, 300),
  ('f1820000-0000-4000-8000-0000000000f2', 'f1820000-0000-4000-8000-000000000001', 'f1820000-0000-4000-8000-0000000000a1', 'reflection_note', 'audio/webm', 1000, 300);
-- A has 160 coins: enough for one voice note and one donation bail-out, not for a second voice note.
insert into public.coin_ledger (space_id, user_id, amount, reason, key)
values ('f1820000-0000-4000-8000-000000000001', 'f1820000-0000-4000-8000-0000000000a1', 160, 'F18 seed', 'f18-g2-seed');

create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.item(p_day text, p_kind text) returns uuid language sql as $$
  select id from public.miss_items where space_id = 'f1820000-0000-4000-8000-000000000001'
     and member_id = 'f1820000-0000-4000-8000-0000000000a1' and day = p_day::date and kind = p_kind::public.miss_item_kind $$;
create function pg_temp.coins() returns integer language sql as $$
  select coalesce((select coins from public.member_stats where space_id = 'f1820000-0000-4000-8000-000000000001'
                    and user_id = 'f1820000-0000-4000-8000-0000000000a1'), 0) $$;
-- Reconstruction: each bail-out key nets to its item's cost while the item is bailed out, and to 0
-- otherwise; balances equal their ledger sums and none is negative.
create function pg_temp.reconstruction_errors() returns bigint language sql as $$
  select (select count(*) from public.miss_items i
           where i.space_id = 'f1820000-0000-4000-8000-000000000001'
             and (select coalesce(sum(l.amount), 0) from public.coin_ledger l
                   where l.space_id = i.space_id and l.user_id = i.owner_id and (l.key = 'bail:' || i.id or l.key like 'bail:' || i.id || ':c%'))
                 <> case when i.status = 'bailed_out' then -(case i.kind when 'reflection_note' then 100 else 50 end) else 0 end)
       + (select count(*) from public.member_stats m where m.space_id = 'f1820000-0000-4000-8000-000000000001'
           and (m.coins < 0 or m.coins <> (select coalesce(sum(amount), 0) from public.coin_ledger l where l.space_id = m.space_id and l.user_id = m.user_id)))
       + (select count(*) from public.coin_ledger l where l.space_id = 'f1820000-0000-4000-8000-000000000001' and l.key like 'bail:%'
           and not exists (select 1 from public.miss_items i where i.id = substr(split_part(l.key, ':', 2), 1, 36)::uuid and i.owner_id = l.user_id)) $$;
grant execute on all functions in schema pg_temp to authenticated;

-- A misses 10, 11 and 12 Jan (nothing ticked); the schedule closes each.
select set_config('wmt.test_now', '2030-01-13 08:00+00', true) is null;
select private.close_member_day('f1820000-0000-4000-8000-000000000001', 'f1820000-0000-4000-8000-0000000000a1', d::date)
  from generate_series('2030-01-10'::date, '2030-01-12', '1 day') d;

-- Penalties
select is((select count(*)::int from public.miss_items where space_id = 'f1820000-0000-4000-8000-000000000001'
            and member_id = 'f1820000-0000-4000-8000-0000000000a1'), 9,
  'F18-G2 penalty: three missed days, three items each (voice note, buddy note, donation)');
select is((select string_agg(distinct kind::text || '>' || (case when owner_id = 'f1820000-0000-4000-8000-0000000000b1' then 'B' else 'A' end), ',')
             from public.miss_items where space_id = 'f1820000-0000-4000-8000-000000000001' and member_id = 'f1820000-0000-4000-8000-0000000000a1'),
  'buddy_note>B,donation>A,reflection_note>A', 'F18-G2 penalty: the buddy note is owed by B, the others by A');
select private.close_member_day('f1820000-0000-4000-8000-000000000001', 'f1820000-0000-4000-8000-0000000000a1', '2030-01-10');
select private.close_due_days(60) is null;
-- (The schedule also closes B's days: her buddy notes for A went overdue, so her own days are
-- blocked and missed, as DEC-21 intends. Count A's items only.)
select is((select count(*)::int from public.miss_items where space_id = 'f1820000-0000-4000-8000-000000000001'
            and member_id = 'f1820000-0000-4000-8000-0000000000a1'), 9,
  'F18-G2 repeats: closing again and a full schedule run add no items for A''s days');
select is((select count(*)::int from public.coin_ledger where space_id = 'f1820000-0000-4000-8000-000000000001'), 1,
  'F18-G2 penalty: a missed day itself moves no coins (only a chosen bail-out does)');

-- Authorisation
select ok(not has_function_privilege('anon', 'public.bail_out_miss_item(uuid)', 'execute')
      and not has_function_privilege('anon', 'public.review_miss_item(uuid,boolean,text)', 'execute')
      and not has_function_privilege('authenticated', 'private.sync_miss_items(uuid,uuid,date,boolean,uuid)', 'execute'),
  'F18-G2 auth: signed-out callers can''t bail out or review; members can''t create or void items');
select pg_temp.as_user('f1820000-0000-4000-8000-0000000000b1');
select throws_ok(format('select public.bail_out_miss_item(%L)', pg_temp.item('2030-01-10', 'reflection_note')), '42501', 'not_allowed',
  'F18-G2 auth: the buddy can''t bail out A''s item (or spend A''s coins)');
select throws_ok(format('select public.bail_out_miss_item(%L)', pg_temp.item('2030-01-10', 'buddy_note')), 'P0001', 'no_bail_out',
  'F18-G2 auth: a buddy note can''t be bailed out');
reset role;
select pg_temp.as_user('f1820000-0000-4000-8000-0000000000a1');
select lives_ok(format('select public.submit_miss_item(%L, %L)', pg_temp.item('2030-01-10', 'reflection_note'), 'f1820000-0000-4000-8000-0000000000f1'),
  'F18-G2: A submits her 10 Jan voice note');
select throws_ok(format('select public.review_miss_item(%L, true, null)', pg_temp.item('2030-01-10', 'reflection_note')), '42501', 'not_allowed',
  'F18-G2 auth: A can''t confirm her own note');
reset role;
select pg_temp.as_user('f1820000-0000-4000-8000-0000000000e1');
select throws_ok(format('select public.review_miss_item(%L, true, null)', pg_temp.item('2030-01-10', 'reflection_note')), '42501', 'not_allowed',
  'F18-G2 auth: an admin of another Space can''t review it');
reset role;

-- Review: R asks again, A resubmits, R confirms. Each decision is audited.
select pg_temp.as_user('f1820000-0000-4000-8000-0000000000d1');
select public.review_miss_item(pg_temp.item('2030-01-10', 'reflection_note'), false, 'F18 synthetic: please say more');
reset role;
select pg_temp.as_user('f1820000-0000-4000-8000-0000000000a1');
select public.submit_miss_item(pg_temp.item('2030-01-10', 'reflection_note'), 'f1820000-0000-4000-8000-0000000000f2');
reset role;
select pg_temp.as_user('f1820000-0000-4000-8000-0000000000d1');
select public.review_miss_item(pg_temp.item('2030-01-10', 'reflection_note'), true, null);
select throws_ok(format('select public.review_miss_item(%L, true, null)', pg_temp.item('2030-01-10', 'reflection_note')), 'P0001', 'not_submitted',
  'F18-G2 repeats: confirming twice is refused');
reset role;
select is((select string_agg(action, ',' order by created_at, action) from public.audit_log
            where target_id = pg_temp.item('2030-01-10', 'reflection_note')),
  'miss_item.asked_again,miss_item.confirmed', 'F18-G2 audit: both review decisions are audited, once each');
select is((select actor_id::text from public.audit_log where target_id = pg_temp.item('2030-01-10', 'reflection_note') and action = 'miss_item.confirmed'),
  'f1820000-0000-4000-8000-0000000000d1', 'F18-G2 audit: with the reviewer as actor');
select is((select status::text from public.miss_items where id = pg_temp.item('2030-01-10', 'reflection_note')), 'confirmed',
  'F18-G2 review: the note is confirmed');
select is(pg_temp.coins(), 160, 'F18-G2 review: a confirmed note costs no coins');

-- Bail-outs from one shared balance (160): 11 Jan voice note (100), 11 Jan donation (50), then
-- 12 Jan voice note (100) must be refused.
select pg_temp.as_user('f1820000-0000-4000-8000-0000000000a1');
select is(public.bail_out_miss_item(pg_temp.item('2030-01-11', 'reflection_note')), 100, 'F18-G2 bail-out: voice note costs 100');
select is(public.bail_out_miss_item(pg_temp.item('2030-01-11', 'donation')), 50, 'F18-G2 bail-out: donation costs 50');
select throws_ok(format('select public.bail_out_miss_item(%L)', pg_temp.item('2030-01-12', 'reflection_note')), 'P0001', 'not_enough_coins',
  'F18-G2 shared balance: a third bail-out that would overdraw is refused');
select throws_ok(format('select public.bail_out_miss_item(%L)', pg_temp.item('2030-01-11', 'reflection_note')), 'P0001', 'not_open',
  'F18-G2 repeats: bailing out the same item twice is refused');
select throws_ok(format('select public.bail_out_miss_item(%L)', pg_temp.item('2030-01-10', 'reflection_note')), 'P0001', 'not_open',
  'F18-G2: a confirmed item can''t be bailed out');
reset role;
select is(pg_temp.coins(), 10, 'F18-G2 shared balance: 160 - 100 - 50 = 10, never below 0');
select is((select count(*)::int from public.coin_ledger where space_id = 'f1820000-0000-4000-8000-000000000001' and key like 'bail:%'), 2,
  'F18-G2 shared balance: exactly two bail-out rows');

-- Correction: an offline tick for 11 Jan made before its lock syncs, so 11 Jan counts. Its items
-- are voided and both bail-outs refunded.
select set_config('wmt.test_now', '2030-01-13 09:00+00', true) is null;
-- SYNC-LATER (was AUD-01's refusal): within 14 days of the lock she can send it herself, 2 days late.
select pg_temp.as_user('f1820000-0000-4000-8000-0000000000a1');
select lives_ok($$ select public.set_task_done('f1820000-0000-4000-8000-0000000000c1', '2030-01-11', true, gen_random_uuid(), '2030-01-11 20:00+00', private.rules_now()) $$,
  'SYNC-LATER: a tick for 11 Jan sent on the 13th, stamped before the lock, is taken');
reset role;
-- So the correction arrives as the engine sees one (a tick on the day, then the day judged again).
alter table public.task_days disable trigger task_days_lock;
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
values ('f1820000-0000-4000-8000-000000000001', 'f1820000-0000-4000-8000-0000000000c1', 'f1820000-0000-4000-8000-0000000000a1',
        '2030-01-11', true, '2030-01-11 20:00+00', gen_random_uuid())
on conflict (task_id, day) do update set done = true, ticked_at = excluded.ticked_at;
alter table public.task_days enable trigger task_days_lock;
select private.close_member_day('f1820000-0000-4000-8000-000000000001', 'f1820000-0000-4000-8000-0000000000a1', '2030-01-11');
select is((select string_agg(kind::text || '=' || status::text, ',' order by kind) from public.miss_items
            where space_id = 'f1820000-0000-4000-8000-000000000001' and day = '2030-01-11' and member_id = 'f1820000-0000-4000-8000-0000000000a1'),
  'reflection_note=void,buddy_note=void,donation=void', 'F18-G2 correction: the day counts, so its items are voided');
select is(pg_temp.coins(), 163, 'F18-G2 correction: both bail-outs are refunded (160), plus +3 for the now-perfect day');
select is((select string_agg(amount::text, ',' order by amount desc) from public.coin_ledger
            where space_id = 'f1820000-0000-4000-8000-000000000001' and key like 'bail:%:c1'), '100,50',
  'F18-G2 correction: as refund rows keyed bail:<item>:c1; the charges stay');
select is((select count(*)::int from public.audit_log where space_id = 'f1820000-0000-4000-8000-000000000001' and action = 'day.corrected'), 1,
  'F18-G2 audit: the correction that refunded them is audited (day.corrected)');
-- Repeat the same sync: nothing more.
select private.close_member_day('f1820000-0000-4000-8000-000000000001', 'f1820000-0000-4000-8000-0000000000a1', '2030-01-11');
select is(pg_temp.coins(), 163, 'F18-G2 repeats: closing the corrected day again refunds nothing more');

-- Reconstruction
select is(pg_temp.reconstruction_errors(), 0::bigint,
  'F18-G2 reconstruction: every bail-out key nets to its item''s state, balances equal their ledgers, every row traces to its item');
select is((private.ledger_integrity('f1820000-0000-4000-8000-000000000001')->>'coin_mismatches')::int, 0,
  'F18-G2 reconstruction: the integrity check agrees');
select is((select count(*)::int from public.audit_log where space_id = 'f1820000-0000-4000-8000-000000000001'
            and action like '%bail%'), 0,
  'F18-G2 audit: a bail-out writes no audit row; its record is the bail:<item> ledger row and the item''s bailed_at');

select * from finish();
rollback;
