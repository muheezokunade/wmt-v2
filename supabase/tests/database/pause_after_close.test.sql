-- 20270222998700 PAUSE-AFTER-CLOSE (Reviewer, #830 28 Dec 06:48 and 07:23): a pause approved after a day closed as missed
-- closes that day again; met and perfect days are left exactly as they are. Made-up people, Lagos unless said. Each closed
-- day is Tuesday 29 December 2026, closed by the close itself at 23:00; the admin acts at 23:38 unless said.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(34);

create function pg_temp.u(n bigint) returns uuid language sql immutable as $$ select ('7b000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.s() returns uuid language sql stable as $$ select id from public.spaces where slug = 'wmt' $$;
set local session_replication_role = replica;   -- the rows as they'd stand; their own rules are tested elsewhere
-- 1 Pam (pause after close), 2 Pia (perfect), 3 Pat (partial, still missed), 4 Pol (partial, then met), 5 Peg (handed in and
-- confirmed), 6 Pen (the same, undone instead, to compare), 7 Bea (Pam's buddy), 8 Pip (slept off), 9 Lou (Los Angeles),
-- 10 Max (taken back the same night), 11 Kim (an open pardon), 20 Ada (the admin).
insert into auth.users (id, email) select pg_temp.u(n), 'pac-' || n || '@example.test' from unnest(array[1,2,3,4,5,6,7,8,9,10,11,20]) n;
insert into public.profiles (id, first_name, gender, time_zone)
  select pg_temp.u(n), 'P' || n, 'sister', case n when 9 then 'America/Los_Angeles' else 'Africa/Lagos' end from unnest(array[1,2,3,4,5,6,7,8,9,10,11,20]) n
  on conflict (id) do update set first_name = excluded.first_name, time_zone = excluded.time_zone, gender = excluded.gender;
insert into public.memberships (space_id, user_id, role, status, created_at)
  select pg_temp.s(), pg_temp.u(n), (case n when 20 then 'admin' else 'member' end)::public.space_role, 'active', '2026-11-01' from unnest(array[1,2,3,4,5,6,7,8,9,10,11,20]) n;
insert into public.onboarding (space_id, user_id, step, completed_at) select pg_temp.s(), pg_temp.u(n), 6, '2026-11-01' from unnest(array[1,2,3,4,5,6,7,8,9,10,11]) n;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
  select pg_temp.u(100 + n), pg_temp.s(), pg_temp.u(n), '2026-12-01', 'health', 'Goal', 30, 'days' from unnest(array[1,2,3,4,5,6,7,8,9,10,11]) n;
-- Two actions each (200 + n, 300 + n).
insert into public.tasks (id, space_id, owner_id, goal_id, series_id, title, schedule, anchor, amount, effective_from)
  select pg_temp.u(k + n), pg_temp.s(), pg_temp.u(n), pg_temp.u(100 + n), pg_temp.u(k + n), 'Action ' || k, 'daily', 'any_time', 1, '2026-12-01'
    from unnest(array[1,2,3,4,5,6,7,8,9,10,11]) n, (values (200), (300)) v(k);
-- A 12-day streak each, to 28 December.
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
  select pg_temp.s(), pg_temp.u(n), d, 'perfect', 2, 2, 100 from unnest(array[1,2,3,4,5,6,7,8,9,10,11]) n, generate_series('2026-12-17'::date, '2026-12-28', '1 day') d;
-- 29 December: Pia ticks both; Pat and Pol tick one (Pat 200, Pol 300); everyone else none.
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select pg_temp.s(), pg_temp.u(t), pg_temp.u(o), '2026-12-29', true, '2026-12-29 12:00+00', gen_random_uuid()
    from (values (202, 2), (302, 2), (203, 3), (304, 4)) v(t, o);
insert into public.buddy_pairs (space_id, member_a, member_b, kind, started_on) values (pg_temp.s(), pg_temp.u(1), pg_temp.u(7), 'buddy', '2026-12-01');
set local session_replication_role = origin;

-- The close at 23:05 in Lagos (and Lou's at 23:05 in Los Angeles).
select set_config('wmt.test_now', '2026-12-29 22:05:00+00', true);
select private.refresh_streak(pg_temp.s(), pg_temp.u(n)) from unnest(array[1,2,3,4,5,6,7,8,9,10,11]) n;
create temp table closed as
  select n, private.close_member_day(pg_temp.s(), pg_temp.u(n), '2026-12-29')::text as status from unnest(array[1,2,3,4,5,6,7,8,10,11]) n;
-- Peg (and Pen) hand in the note and have the donation confirmed; Bea, Pam's buddy, still owes her note.
update public.miss_items set status = 'submitted', submitted_at = '2026-12-29 22:20+00' where member_id in (pg_temp.u(5), pg_temp.u(6)) and kind = 'reflection_note';
update public.miss_items set status = 'confirmed', submitted_at = '2026-12-29 22:20+00', confirmed_at = '2026-12-29 22:25+00' where member_id in (pg_temp.u(5), pg_temp.u(6)) and kind = 'donation';
-- Pip uses "I slept off" at 23:10: the day is open until her next lock.
insert into public.slept_off_uses (space_id, user_id, day, month, used_at, open_until)
  values (pg_temp.s(), pg_temp.u(8), '2026-12-29', '2026-12-01', '2026-12-29 22:10+00', '2026-12-30 22:00+00');
-- Kim asks for a pardon.
insert into public.pardon_requests (space_id, member_id, day, requested_by) values (pg_temp.s(), pg_temp.u(11), '2026-12-29', pg_temp.u(11));

create temp table before_pia as
  select (select to_jsonb(r) - 'corrected_at' from public.day_results r where r.user_id = pg_temp.u(2) and r.day = '2026-12-29') as day,
         (select streak from public.member_stats where user_id = pg_temp.u(2)) as streak,
         (select coalesce(sum(amount), 0) from public.coin_ledger where user_id = pg_temp.u(2)) as coins,
         (select coalesce(sum(amount), 0) from public.xp_ledger where user_id = pg_temp.u(2)) as xp;
create temp table due_pat as select kind, due_at, status from public.miss_items where member_id = pg_temp.u(3);
create temp table notes_pat as select count(*) as n from public.notifications where user_id = pg_temp.u(3);

select is((select string_agg(n || ':' || status, ',' order by n) from closed), '1:missed,2:perfect,3:missed,4:missed,5:missed,6:missed,7:missed,8:missed,10:missed,11:missed',
  'PAC-0: the 23:00 close as expected');

-- The admin, at 23:38.
select set_config('wmt.test_now', '2026-12-29 22:38:00+00', true);
create function pg_temp.pause(p_user uuid, p_all boolean, p_tasks uuid[], p_start date default '2026-12-29') returns uuid language plpgsql as $$
declare v uuid;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(20), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
  v := public.admin_create_pause(pg_temp.s(), p_user, p_start, '2026-12-31', p_all, p_tasks, 'A family emergency, she called the owner on WhatsApp.');
  execute 'reset role';
  return v;
end $$;
select pg_temp.pause(pg_temp.u(1), true, '{}');
select pg_temp.pause(pg_temp.u(2), true, '{}');
select pg_temp.pause(pg_temp.u(3), false, array[pg_temp.u(203)]);
select pg_temp.pause(pg_temp.u(4), false, array[pg_temp.u(204)]);
select pg_temp.pause(pg_temp.u(5), true, '{}');
select pg_temp.pause(pg_temp.u(8), true, '{}');
create temp table pat_after as select count(*) as n from public.notifications where user_id = pg_temp.u(3) and title <> 'An admin paused you';

-- Pam.
select is((select status::text from public.day_results where user_id = pg_temp.u(1) and day = '2026-12-29'), 'paused', 'PAC-1: missed at 23:00, paused at 23:38: the day reads paused');
select is((select streak from public.member_stats where user_id = pg_temp.u(1)), 12, 'PAC-2: her streak is 12 again, as "Your streak is safe" says');
select is((select array_agg(kind || ' ' || status order by kind::text) from public.miss_items where member_id = pg_temp.u(1)),
  array['buddy_note void', 'donation void', 'reflection_note void'], 'PAC-3: what the day owed is cancelled, the buddy''s note too');
select is((select count(*)::int from public.notifications where user_id = pg_temp.u(7) and title = 'Voice note cleared for Tue 29 Dec'), 1,
  'PAC-4: Bea, who still owed her a note, is told as Undo tells a buddy');
-- The morning.
select set_config('wmt.test_now', '2026-12-30 04:35:00+00', true);
select private.queue_due_notifications();
select set_config('wmt.test_now', '2026-12-30 06:05:00+00', true);
select private.queue_due_notifications();
select is((select count(*)::int from public.notifications where user_id = pg_temp.u(1) and kind in ('miss', 'system') and (title ilike '%missed%' or title ilike '%reflection%')),
  0, 'PAC-5: no "Yesterday was missed", no reminder for a note');
select is((select string_agg(title || ' / ' || coalesce(body, ''), ' | ') from public.notifications where user_id = pg_temp.u(7) and (title ilike '%buddy%' or body ilike '%buddy%' or body ilike '%P1%') and title <> 'Voice note cleared for Tue 29 Dec'),
  null, 'PAC-6: Bea isn''t told in the morning about her buddy''s day (Bea''s own missed day is her own)');
select set_config('wmt.test_now', '2026-12-29 22:38:00+00', true);

-- Pia: perfect stays perfect, to the coin.
select is((select to_jsonb(r) - 'corrected_at' from public.day_results r where r.user_id = pg_temp.u(2) and r.day = '2026-12-29'), (select day from before_pia),
  'PAC-7: Pia''s perfect day is left exactly as it closed');
select is((select streak from public.member_stats where user_id = pg_temp.u(2)), (select streak from before_pia), 'PAC-8: her streak is the same');
select is((select coalesce(sum(amount), 0) from public.coin_ledger where user_id = pg_temp.u(2)), (select coins from before_pia), 'PAC-9: her coins are the same');
select is((select coalesce(sum(amount), 0) from public.xp_ledger where user_id = pg_temp.u(2)), (select xp from before_pia), 'PAC-10: her XP is the same');

-- Pat: a partial pause of the action she did; without it, still missed.
select is((select status::text from public.day_results where user_id = pg_temp.u(3) and day = '2026-12-29'), 'missed', 'PAC-11: Pat''s day, worked out without the paused action, is still missed');
select is((select array_agg(kind || ' ' || status || ' ' || due_at order by kind) from public.miss_items where member_id = pg_temp.u(3)),
          (select array_agg(kind || ' ' || status || ' ' || due_at order by kind) from due_pat), 'PAC-12: everything she owes stays, with the same due times');
select is((select n from pat_after), (select n from notes_pat), 'PAC-13: and no notice of it from the pause (the morning brings the usual one)');

-- Pol: a partial pause of the action she didn't do; without it, the day counts.
select is((select status::text from public.day_results where user_id = pg_temp.u(4) and day = '2026-12-29'), 'perfect', 'PAC-14: Pol''s day, without the paused action, is perfect');
select is((select count(*)::int from public.miss_items where member_id = pg_temp.u(4) and status <> 'void'), 0, 'PAC-15: and owes nothing');

-- Peg against Pen: the pause clears what Undo clears.
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(20), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select public.undo_missed_day(pg_temp.s(), pg_temp.u(6), '2026-12-29', 'Compared in the test.');
reset role;
select is((select array_agg(kind || ' ' || status order by kind) from public.miss_items where member_id = pg_temp.u(5)),
          (select array_agg(kind || ' ' || status order by kind) from public.miss_items where member_id = pg_temp.u(6)),
  'PAC-16: Peg''s handed-in note and confirmed donation end as Undo leaves Pen''s');
select is((select array_agg(kind || ' ' || status order by kind::text) from public.miss_items where member_id = pg_temp.u(5)),
  array['donation confirmed', 'reflection_note void'], 'PAC-17: the confirmed donation stays; the handed-in note is void');

-- Lou, in Los Angeles. At 23:38 in Lagos it's 14:38 on the 29th for her: nothing has closed; her day closes paused itself.
select set_config('wmt.test_now', '2026-12-29 22:38:00+00', true);
select pg_temp.pause(pg_temp.u(9), true, '{}');
select is((select count(*)::int from public.day_results where user_id = pg_temp.u(9) and day = '2026-12-29'), 0, 'PAC-21: Lou''s 29th hasn''t closed at 23:38 in Lagos');
select set_config('wmt.test_now', '2026-12-30 07:05:00+00', true);   -- 23:05 in Los Angeles
select is(private.close_member_day(pg_temp.s(), pg_temp.u(9), '2026-12-29')::text, 'paused', 'PAC-22: her own close at 23:00 her time reads it paused');
-- A Lagos member paused from the 29th at 08:38 Lagos on the 30th: refused, her today is the 30th.
select throws_ok($$ select pg_temp.pause(pg_temp.u(11), true, '{}', '2026-12-29') $$, '22023', 'start_today', 'PAC-23: the next morning, yesterday can''t be paused, as before');

select set_config('wmt.test_now', '2026-12-29 22:38:00+00', true);

-- Pip: "I slept off" open on the day doesn't stop it, and her window stays as it is.
select is((select status::text from public.day_results where user_id = pg_temp.u(8) and day = '2026-12-29'), 'paused', 'PAC-18: Pip''s day closes again at once, slept-off open or not');
select is((select streak from public.member_stats where user_id = pg_temp.u(8)), 12, 'PAC-19: her streak is kept');
select is((select open_until from public.slept_off_uses where user_id = pg_temp.u(8)), '2026-12-30 22:00+00'::timestamptz, 'PAC-20: and her window is left as it was');

-- Kim: an open pardon request for the day, asked and paid for by Kim herself.
select set_config('wmt.test_now', '2026-12-29 22:38:00+00', true);
set local session_replication_role = replica;
insert into public.coin_ledger (space_id, user_id, key, amount, reason, day) values (pg_temp.s(), pg_temp.u(11), 'pardon-ask:kim', -10, 'Pardon asked', '2026-12-29');
set local session_replication_role = origin;
create temp table kim_coins as select coalesce(sum(amount), 0) as c from public.coin_ledger where user_id = pg_temp.u(11);
select pg_temp.pause(pg_temp.u(11), true, '{}');
select is((select status::text from public.day_results where user_id = pg_temp.u(11) and day = '2026-12-29'), 'paused', 'PAC-24: Kim''s day reads paused');
select is((select status from public.pardon_requests where member_id = pg_temp.u(11)), 'rejected', 'PAC-25: her open pardon is closed, as an expired one is');
select is((select coalesce(sum(amount), 0) from public.coin_ledger where user_id = pg_temp.u(11)) - (select c from kim_coins), 10::bigint, 'PAC-25b: her 10 coins come back');
select is((select title || ' / ' || body from public.notifications where user_id = pg_temp.u(11) and title = 'No pardon needed'),
  'No pardon needed / P11''s pause covers Tue 29 Dec, so the day isn''t missed. Your 10 coins are back.', 'PAC-25c: she is told once');
select is((select count(*)::int from public.audit_log where action = 'pardon.closed_by_pause'), 1, 'PAC-25d: with its own line in the audit log');

-- Max: paused at 23:38, taken back as a mistake at 23:50.
update public.miss_items set status = 'submitted', submitted_at = '2026-12-29 22:30+00' where member_id = pg_temp.u(10) and kind = 'reflection_note';
select set_config('wmt.test_now', '2026-12-29 22:38:00+00', true);
create temp table max_pause as select pg_temp.pause(pg_temp.u(10), true, '{}') as id;
grant select on max_pause to authenticated;
-- now() is the machine's clock in this test, rules_now() the test's: the request was decided at 23:38 on the 29th.
update public.pause_requests set decided_at = '2026-12-29 22:38+00', created_at = '2026-12-29 22:38+00' where id = (select id from max_pause);
select is((select status::text from public.day_results where user_id = pg_temp.u(10) and day = '2026-12-29'), 'paused', 'PAC-26: Max''s day reads paused at 23:38');
select set_config('wmt.test_now', '2026-12-29 22:50:00+00', true);
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(20), 'role', 'authenticated', 'aal', 'aal2')::text, true);
set local role authenticated;
select public.admin_end_pause((select id from max_pause), true, 'Wrong member, it was a mistake.');
reset role;
select is((select status::text from public.day_results where user_id = pg_temp.u(10) and day = '2026-12-29'), 'paused', 'PAC-27: taken back at 23:50: without the pause it would be missed, so today keeps a one-day pause');
select is((select streak from public.member_stats where user_id = pg_temp.u(10)), 12, 'PAC-28: streak kept');
select is((select count(*)::int from public.miss_items where member_id = pg_temp.u(10) and status <> 'void'), 0, 'PAC-29: nothing owed');
select is((select start_day || '..' || end_day from public.pauses where user_id = pg_temp.u(10) and cancelled_at is null), '2026-12-29..2026-12-29', 'PAC-30: the pause is today only');

select * from finish();
rollback;
