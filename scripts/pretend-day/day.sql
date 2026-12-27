-- PRETEND-DAY (Reviewer, #830 27 Dec 06:34): one full made-up day before every release. Made-up members, one of each kind,
-- go from before Fajr to after the 23:00 close on the release's own database, through the same calls the app and the
-- Workers make; what each one sees and owes is checked against the answers at the bottom. Everything is rolled back.
-- Run by scripts/pretend-day/run.sh, which reads the TAP lines it prints. The day is Wed 13 Jan 2027, Lagos.
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
begin;
set local search_path = public, extensions;

create temp table seen (member text, what text, value text) on commit drop;
create temp table kinds (k text primary key, n int unique, gender text, about text) on commit drop;
insert into kinds values
  ('ordinary', 1, 'brother', 'three actions and the prayers, everything ticked'),
  ('misses_with_buddy', 2, 'brother', 'ticks one action, no prayers; their buddy is ordinary'),
  ('prayers_first_day', 3, 'brother', 'the prayers count from today; their own actions all ticked, no prayer'),
  ('some_paused', 4, 'sister', 'one of three actions paused; the rest and the prayers ticked'),
  ('every_action_paused', 5, 'brother', 'all three actions paused; nothing ticked'),
  ('fully_paused', 6, 'sister', 'a pause of everything; nothing ticked'),
  ('excused', 7, 'sister', 'on her excused days: one action skipped then, the rest and Remember Allaah ticked'),
  ('no_buddy', 8, 'brother', 'no family, no buddy; ticks one action'),
  ('solo', 9, 'brother', 'a family of one (Monday''s update)'),
  ('late_ticks', 10, 'brother', 'ticks everything at 10:30pm offline; it reaches us at 11:30pm'),
  ('tick_off_and_back', 11, 'sister', 'ticks everything, switches one off and on again'),
  ('fee_due', 12, 'brother', 'the membership fee is past due and its grace has ended'),
  ('new_today', 13, 'sister', 'signs up and accepts the rules today');

create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('fd000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.who(p_k text) returns uuid language sql as $$ select pg_temp.u(n) from kinds where k = p_k $$;
create function pg_temp.s() returns uuid language sql immutable as $$ select 'fd000000-0000-4000-8000-0000000000aa'::uuid $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) is null $$;
create function pg_temp.note(p_k text, p_what text, p_value text) returns void language sql as $$ insert into seen values (p_k, p_what, coalesce(p_value, '-')) $$;
create function pg_temp.has(p_fn text, p_marker text) returns boolean language sql as $$
  select coalesce((select position(p_marker in pg_get_functiondef(p.oid)) > 0 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname || '.' || p.proname = p_fn limit 1), false) $$;

-- The group: WMT's rules (built-in prayers, 80% by 11pm, voice notes, a donation, ticking paused by anything overdue).
select pg_temp.at('2026-12-01 09:00+00');
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'pretend-day', 'Pretend day');
insert into public.space_settings (space_id, salah_built_in, miss_reflection_note, miss_buddy_note, miss_pledge_kobo, blocked_day_is_missed)
values (pg_temp.s(), true, true, true, 500000, true);
insert into auth.users (id, email) select pg_temp.u(n), 'pretend-' || n || '@example.test' from kinds where k <> 'new_today';
update public.profiles p set first_name = 'Member', gender = k.gender, time_zone = 'Africa/Lagos' from kinds k where p.id = pg_temp.u(k.n);
insert into public.memberships (space_id, user_id, created_at) select pg_temp.s(), pg_temp.u(n), '2026-12-01 09:00+00' from kinds where k <> 'new_today';
update public.tasks set effective_from = case when owner_id = pg_temp.who('prayers_first_day') then date '2027-01-13' else date '2026-12-02' end
 where space_id = pg_temp.s() and builtin is not null;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select gen_random_uuid(), pg_temp.s(), pg_temp.u(n), date '2027-01-01', 'faith'::public.pillar, 'Goal', 30, 'days' from kinds where k not in ('new_today');
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from, excused)
select g.space_id, g.owner_id, g.id, 'Action ' || x, date '2027-01-01', g.owner_id = pg_temp.who('excused') and x = 1
  from public.goals g cross join generate_series(1, 3) x where g.space_id = pg_temp.s();
-- Families: the ordinary member and the one who misses are buddies; everyone else but no_buddy and solo is in a family.
insert into public.buddy_families (id, space_id, name) values ('fd000000-0000-4000-8000-0000000000f1', pg_temp.s(), 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select pg_temp.s(), 'fd000000-0000-4000-8000-0000000000f1', pg_temp.u(n), '2026-12-02' from kinds where k not in ('no_buddy', 'solo', 'new_today');
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
values (pg_temp.s(), 'fd000000-0000-4000-8000-0000000000f1', pg_temp.who('ordinary'), pg_temp.who('misses_with_buddy'), 'buddy', '2026-12-02');
-- A week of counted days behind everyone (so streaks and "the first day" have history).
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
select pg_temp.s(), pg_temp.u(n), d::date, 'met', 8, 7, 87, false, false
  from kinds cross join generate_series(date '2027-01-06', date '2027-01-12', interval '1 day') d where k <> 'new_today';
insert into public.member_stats (space_id, user_id, streak, best_streak, last_closed_day)
select pg_temp.s(), pg_temp.u(n), 7, 7, '2027-01-12' from kinds where k <> 'new_today'
on conflict (space_id, user_id) do update set streak = 7, best_streak = 7, last_closed_day = '2027-01-12';
-- Pauses: one of three actions; all three; everything.
insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, series_ids, reason, status, effective_from)
select pg_temp.s(), pg_temp.who(k), '2027-01-11', '2027-01-15', false,
       (select array_agg(t.series_id) from public.tasks t where t.owner_id = pg_temp.who(k) and t.builtin is null
          and (k = 'every_action_paused' or t.title = 'Action 1')),
       'A made-up reason for these test days.', 'approved', '2027-01-11'
  from unnest(array['some_paused', 'every_action_paused']) k;
insert into public.pauses (space_id, user_id, start_day, end_day) values (pg_temp.s(), pg_temp.who('fully_paused'), '2027-01-12', '2027-01-14');
-- Excused days, 12 to 15 January.
insert into public.excused_periods (user_id, starts_on, ends_on) values (pg_temp.who('excused'), '2027-01-12', '2027-01-16');
-- A fee past due, its grace ended yesterday.
insert into public.member_plans (id, space_id, name, amount_kobo) values ('fd000000-0000-4000-8000-0000000000ab', pg_temp.s(), 'Monthly', 500000);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, grace_ends_at)
values (pg_temp.s(), pg_temp.who('fee_due'), 'fd000000-0000-4000-8000-0000000000ab', 'past_due', '2026-12-10 10:00+00', '2027-01-10 10:00+00',
        '2027-01-10 10:00+00', '2027-01-12 10:00+00');

-- As a member, through the app's own calls.
create function pg_temp.as_member(p_k text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.who(p_k), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.tick(p_k text, p_titles text[], p_done boolean default true, p_ticked_at timestamptz default null) returns text
language plpgsql as $$
declare t record; v_out text := '';
begin
  for t in select x.id, x.title from private.tasks_on(pg_temp.s(), pg_temp.who(p_k), '2027-01-13') x
            where x.title = any (p_titles) or (x.builtin is not null and 'prayers' = any (p_titles)) loop
    begin
      perform pg_temp.as_member(p_k);
      perform public.set_task_done(t.id, '2027-01-13', p_done, gen_random_uuid(), p_ticked_at);
      execute 'reset role';
    exception when others then
      execute 'reset role';
      v_out := v_out || case when v_out = '' then '' else ',' end || sqlerrm;
    end;
  end loop;
  return nullif(v_out, '');
end $$;
create function pg_temp.look(p_k text, p_step text) returns void language plpgsql as $$
declare d jsonb;
begin
  perform pg_temp.as_member(p_k);
  d := public.my_day(pg_temp.s());
  execute 'reset role';
  perform pg_temp.note(p_k, p_step || ' list', jsonb_array_length(d -> 'tasks') || ' to tick, ' || jsonb_array_length(coalesce(d -> 'set_aside', '[]')) || ' set aside'
    || case when (d ->> 'prayers_first')::boolean then ', first day of prayers' else '' end
    || case when d ->> 'day_off' is not null then ', day off: ' || (d ->> 'day_off') else '' end);
end $$;
create function pg_temp.sweep(p_ts text) returns void language plpgsql as $$
begin
  perform pg_temp.at(p_ts);
  for i in 1..3 loop perform private.queue_due_notifications(); end loop;
end $$;

-- 4:30am: before Fajr. New today signs up.
select pg_temp.at('2027-01-13 03:30+00');
insert into auth.users (id, email) values (pg_temp.who('new_today'), 'pretend-13@example.test');
update public.profiles set first_name = 'Member', gender = 'sister', time_zone = 'Africa/Lagos' where id = pg_temp.who('new_today');
select private.join_membership(pg_temp.s(), pg_temp.who('new_today'), 'member', '{}'::jsonb, null, null) is null;
select pg_temp.as_member('new_today');
select public.accept_covenant(pg_temp.s()) is null;
reset role;
select pg_temp.look(k, '04:30') from kinds where k <> 'solo';

-- 7am, 8:30pm, 10:15pm: the reminders sweep. Noon: the ticks.
select pg_temp.sweep('2027-01-13 06:00+00');
select pg_temp.at('2027-01-13 11:00+00');
select pg_temp.note('ordinary', 'refused ticks', pg_temp.tick('ordinary', array['Action 1', 'Action 2', 'Action 3', 'prayers']));
select pg_temp.note('misses_with_buddy', 'refused ticks', pg_temp.tick('misses_with_buddy', array['Action 1']));
select pg_temp.note('prayers_first_day', 'refused ticks', pg_temp.tick('prayers_first_day', array['Action 1', 'Action 2', 'Action 3']));
select pg_temp.note('some_paused', 'refused ticks', pg_temp.tick('some_paused', array['Action 2', 'Action 3', 'prayers']));
select pg_temp.note('excused', 'refused ticks', pg_temp.tick('excused', array['Action 2', 'Action 3', 'prayers']));
select pg_temp.note('no_buddy', 'refused ticks', pg_temp.tick('no_buddy', array['Action 1']));
select pg_temp.note('tick_off_and_back', 'refused ticks', pg_temp.tick('tick_off_and_back', array['Action 1', 'Action 2', 'Action 3', 'prayers']));
select pg_temp.note('tick_off_and_back', 'refused ticks again', coalesce(pg_temp.tick('tick_off_and_back', array['Action 2'], false), '')
                                                                 || coalesce(pg_temp.tick('tick_off_and_back', array['Action 2'], true), ''));
select pg_temp.note('fee_due', 'refused ticks', pg_temp.tick('fee_due', array['Action 1', 'Action 2', 'Action 3', 'prayers']));
select pg_temp.look(k, '12:00') from kinds where k <> 'solo';
select pg_temp.sweep('2027-01-13 19:30+00');
select pg_temp.sweep('2027-01-13 21:15+00');

-- 11:05pm: the close runs, as the Worker runs it.
select pg_temp.at('2027-01-13 22:05+00');
select private.enqueue_day_closes(private.rules_now(), 60, 500, pg_temp.s()) is null;
select private.process_day_close_batch(private.rules_now(), 500, pg_temp.s()) is null;

-- 9am on the 14th: the late ticks arrive, made at 10:30pm, after the day closed (SYNC-LATER: within 14 days, they count).
select pg_temp.at('2027-01-14 08:00+00');
select pg_temp.note('late_ticks', 'refused ticks', pg_temp.tick('late_ticks', array['Action 1', 'Action 2', 'Action 3', 'prayers'], true, '2027-01-13 21:30+00'));

-- 9:05am on the 14th: what the day became, and what each one owes.
select pg_temp.at('2027-01-14 08:05+00');
select pg_temp.note(k, 'day', (select status || ' ' || coalesce(pct, 0) || '%' from public.day_results where space_id = pg_temp.s() and user_id = pg_temp.u(n) and day = '2027-01-13'))
  from kinds where k <> 'solo';
select pg_temp.note(k, 'owes', (select string_agg(kind::text, ',' order by kind::text) from public.miss_items
                                 where space_id = pg_temp.s() and owner_id = pg_temp.u(n) and status <> 'void'))
  from kinds where k <> 'solo';
select pg_temp.note(k, 'streak', (select streak::text from public.member_stats where space_id = pg_temp.s() and user_id = pg_temp.u(n)))
  from kinds where k <> 'solo';
select pg_temp.note(k, 'told', (select string_agg(title, ' | ' order by created_at, title) from public.notifications
                                 where space_id = pg_temp.s() and user_id = pg_temp.u(n)))
  from kinds where k <> 'solo';

-- What we saw, for the log.
select '# ' || member || ' · ' || what || ': ' || value from seen order by member, what;

-- The answers. A kind whose feature isn't in this release is skipped, never passed quietly.
create temp table want (member text, what text, value text) on commit drop;
insert into want values
  ('ordinary', '04:30 list', '8 to tick, 0 set aside'),
  ('ordinary', 'refused ticks', '-'),
  ('ordinary', 'day', 'perfect 100%'),
  ('ordinary', 'owes', 'buddy_note'),                         -- for their buddy's missed day
  ('ordinary', 'streak', '8'),
  ('ordinary', 'told', 'Your day is ready'),
  ('misses_with_buddy', 'day', 'missed 12%'),
  ('misses_with_buddy', 'owes', 'donation,reflection_note'),
  ('misses_with_buddy', 'streak', '0'),
  ('misses_with_buddy', 'told', 'One hour to the lock | Still time today | Your day is ready'),
  ('prayers_first_day', '04:30 list', '8 to tick, 0 set aside, first day of prayers'),
  ('prayers_first_day', 'day', 'perfect 100%'),               -- judged on their own actions (FIRST-PRAYERS)
  ('prayers_first_day', 'owes', '-'),
  ('prayers_first_day', 'streak', '8'),
  ('prayers_first_day', 'told', 'One hour to the lock | Still time today | Your day is ready | Your five daily prayers count from today'),
  ('some_paused', '04:30 list', '7 to tick, 1 set aside'),
  ('some_paused', 'day', 'perfect 100%'),
  ('some_paused', 'owes', '-'),
  ('every_action_paused', '04:30 list', '0 to tick, 8 set aside'),   -- the prayers are paused with them (PAUSE-PRAYERS)
  ('every_action_paused', 'day', 'no_tasks 0%'),
  ('every_action_paused', 'owes', '-'),
  ('every_action_paused', 'streak', '7'),
  ('every_action_paused', 'told', '-'),
  ('fully_paused', '04:30 list', '8 to tick, 0 set aside, day off: paused'),
  ('fully_paused', 'day', 'paused 0%'),
  ('fully_paused', 'owes', '-'),
  ('fully_paused', 'streak', '7'),
  ('fully_paused', 'told', '-'),
  ('excused', '04:30 list', '7 to tick, 1 set aside'),
  ('excused', 'day', 'perfect 100%'),
  ('excused', 'owes', '-'),
  ('no_buddy', 'day', 'missed 12%'),
  ('no_buddy', 'owes', 'donation,reflection_note'),          -- no buddy, so no buddy's voice note anywhere
  ('late_ticks', 'refused ticks', '-'),
  ('late_ticks', 'day', 'perfect 100%'),
  ('late_ticks', 'owes', '-'),
  ('late_ticks', 'streak', '8'),
  ('late_ticks', 'told', 'A missed day was undone | One hour to the lock | Still time today | Your day is ready'),
  ('tick_off_and_back', 'refused ticks again', ''),
  ('tick_off_and_back', 'day', 'perfect 100%'),
  ('tick_off_and_back', 'streak', '8'),
  ('fee_due', 'refused ticks', 'ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked,ticking_blocked'),
  ('fee_due', 'day', 'missed 0%'),                            -- ticking was blocked (DEC-21)
  ('fee_due', 'owes', '-'),                                   -- the fee alone paused ticking: nothing more is owed (PAUSED-DAYS)
  ('fee_due', 'told', 'Ticking is paused | Ticking is still paused'),
  ('new_today', '04:30 list', '0 to tick, 0 set aside'),     -- Day 1 is tomorrow (RULES-FIRST)
  ('new_today', 'day', '-'),
  ('new_today', 'owes', '-'),
  ('solo', 'day', 'not checked yet');

create temp table skip (member text, why text) on commit drop;
insert into skip select 'late_ticks', 'SYNC-LATER (20270222895000) is not in this release' where not pg_temp.has('private.task_days_lock', 'SYNC-LATER');
insert into skip select 'prayers_first_day', 'FIRST-PRAYERS (20270222898000) is not in this release' where to_regproc('private.is_first_prayer_day') is null;
insert into skip select 'every_action_paused', 'PAUSE-PRAYERS (20270222897000) is not in this release' where to_regproc('private.prayers_paused') is null;
insert into skip values ('solo', 'families of one come with Monday''s update; their checks come with it');

select '1..' || count(*) from want;
select case when k.why is not null then 'ok ' || row_number() over (order by w.member, w.what) || ' - ' || w.member || ' · ' || w.what || ' # SKIP ' || k.why
            when s.value is not distinct from w.value then 'ok ' || row_number() over (order by w.member, w.what) || ' - ' || w.member || ' · ' || w.what || ': ' || w.value
            else 'not ok ' || row_number() over (order by w.member, w.what) || ' - ' || w.member || ' · ' || w.what || E'\n#   got:  ' || coalesce(s.value, '(nothing)') || E'\n#   want: ' || w.value end
  from want w left join seen s on s.member = w.member and s.what = w.what left join skip k on k.member = w.member
 order by w.member, w.what;
rollback;
