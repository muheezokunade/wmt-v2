-- END-PAUSE (Reviewer, #830 27 Dec 06:31, c591): an admin ends a pause that has started ("End it from today", or "It was
-- a mistake: count the days too"), or cancels one that hasn't. Made-up people, rolled back. Aisha (e1) is in Lagos with
-- three daily actions from 10 March, a paid membership due 9 April and leave booked on 16 and 17 March. Hafsa (e2) is in
-- her family. Bilal (e3) is a member. Omar (e4) is an admin. Yusuf (e5) is an admin of another Space.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(57);

insert into auth.users (id, email)
select ('e9d00000-0000-4000-8000-0000000000e' || n)::uuid, 'ep-' || n || '@example.test' from generate_series(1, 5) n;
update public.profiles set first_name = x.name, gender = x.g
  from (values ('e1', 'Aisha', 'sister'), ('e2', 'Hafsa', 'sister'), ('e3', 'Bilal', 'brother'), ('e4', 'Omar', 'brother'), ('e5', 'Yusuf', 'brother')) x (k, name, g)
 where id = ('e9d00000-0000-4000-8000-0000000000' || x.k)::uuid;
insert into public.spaces (id, slug, name) values ('e9d00000-0000-4000-8000-0000000000a1', 'end-pause', 'End a pause'),
  ('e9d00000-0000-4000-8000-0000000000a2', 'end-pause-2', 'Another Space');
insert into public.memberships (space_id, user_id, role) values ('e9d00000-0000-4000-8000-0000000000a2', 'e9d00000-0000-4000-8000-0000000000e5', 'admin');
insert into public.space_settings (space_id, miss_reflection_note, miss_buddy_note, blocked_day_is_missed, leave_credits_per_month)
values ('e9d00000-0000-4000-8000-0000000000a1', true, false, false, 3);
insert into public.memberships (space_id, user_id, created_at, role)
select 'e9d00000-0000-4000-8000-0000000000a1', ('e9d00000-0000-4000-8000-0000000000e' || n)::uuid, '2027-03-09 12:00+00',
       (case when n = 4 then 'admin' else 'member' end)::public.space_role
  from generate_series(1, 4) n;
insert into public.buddy_families (id, space_id, name) values ('e9d00000-0000-4000-8000-0000000000f1', 'e9d00000-0000-4000-8000-0000000000a1', 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values
  ('e9d00000-0000-4000-8000-0000000000a1', 'e9d00000-0000-4000-8000-0000000000f1', 'e9d00000-0000-4000-8000-0000000000e1', '2027-03-01'),
  ('e9d00000-0000-4000-8000-0000000000a1', 'e9d00000-0000-4000-8000-0000000000f1', 'e9d00000-0000-4000-8000-0000000000e2', '2027-03-01');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('e9d00000-0000-4000-8000-0000000000b1', 'e9d00000-0000-4000-8000-0000000000a1', 'e9d00000-0000-4000-8000-0000000000e1',
   '2027-03-01', 'faith', 'Closer to the Quran', 30, 'days');
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from)
select ('e9d00000-0000-4000-8000-0000000000c' || n)::uuid, 'e9d00000-0000-4000-8000-0000000000a1',
       'e9d00000-0000-4000-8000-0000000000e1', 'e9d00000-0000-4000-8000-0000000000b1', 'Action ' || n, n = 1, '2027-03-10'
  from generate_series(1, 3) n;
insert into public.member_plans (id, space_id, name, amount_kobo) values ('e9d00000-0000-4000-8000-0000000000aa', 'e9d00000-0000-4000-8000-0000000000a1', 'Monthly', 500000);
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at) values
  ('e9d00000-0000-4000-8000-0000000000ab', 'e9d00000-0000-4000-8000-0000000000a1', 'e9d00000-0000-4000-8000-0000000000e1',
   'e9d00000-0000-4000-8000-0000000000aa', 'active', '2027-03-09 10:00+00', '2027-04-09 10:00+00', '2027-04-09 10:00+00');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'e9d00000-0000-4000-8000-0000000000' || p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) is null $$;
create function pg_temp.req(p_user text) returns uuid language sql as $$
  select id from public.pause_requests where user_id = ('e9d00000-0000-4000-8000-0000000000' || p_user)::uuid order by created_at desc, start_day desc limit 1 $$;
create function pg_temp.fee() returns text language sql as $$
  select (next_charge_at at time zone 'Africa/Lagos')::date::text from public.subscriptions where id = 'e9d00000-0000-4000-8000-0000000000ab' $$;
create function pg_temp.close(p_day text) returns text language sql as $$
  select private.close_member_day('e9d00000-0000-4000-8000-0000000000a1', 'e9d00000-0000-4000-8000-0000000000e1', p_day::date)::text $$;
create function pg_temp.result(p_day text) returns text language sql as $$
  select status::text from public.day_results where user_id = 'e9d00000-0000-4000-8000-0000000000e1' and day = p_day::date $$;
create function pg_temp.actions(p_day text) returns int language sql as $$
  select count(*)::int from private.tasks_on('e9d00000-0000-4000-8000-0000000000a1', 'e9d00000-0000-4000-8000-0000000000e1', p_day::date) $$;
create function pg_temp.end_as(p_user text, p_request uuid, p_mistake boolean default false,
                               p_reason text default 'Raised on WhatsApp: back sooner.') returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.act_as(p_user);
  v := public.admin_end_pause(p_request, p_mistake, p_reason);
  reset role;
  return v;
end $$;
create function pg_temp.preview(p_request uuid) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.act_as('e4');
  v := public.admin_end_pause_preview(p_request);
  reset role;
  return v;
end $$;
create function pg_temp.tick(p_day text, variadic p_n int[]) returns void language sql as $$
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select 'e9d00000-0000-4000-8000-0000000000a1', ('e9d00000-0000-4000-8000-0000000000c' || n)::uuid,
         'e9d00000-0000-4000-8000-0000000000e1', p_day::date, true, now(), gen_random_uuid() from unnest(p_n) n
$$;
create function pg_temp.live(p_user text) returns text language sql as $$
  select string_agg(start_day || '>' || end_day, ',' order by start_day) from public.pauses
   where user_id = ('e9d00000-0000-4000-8000-0000000000' || p_user)::uuid and cancelled_at is null $$;
create function pg_temp.pause_as(p_member text, p_start text, p_end text) returns void language plpgsql as $$
begin
  perform pg_temp.act_as('e4');
  perform public.admin_create_pause('e9d00000-0000-4000-8000-0000000000a1', ('e9d00000-0000-4000-8000-0000000000' || p_member)::uuid,
    p_start::date, p_end::date, true, '{}', 'Raised on WhatsApp: in hospital with her mother.');
  reset role;
end $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Leave booked first, then an admin pauses Aisha from the 12th to the 18th, before the rule changed: the fee moves 7 days, the
-- leave is given back.
select pg_temp.at('2027-03-11 09:00+00');
insert into public.leave_days (space_id, user_id, day) values
  ('e9d00000-0000-4000-8000-0000000000a1', 'e9d00000-0000-4000-8000-0000000000e1', '2027-03-16'),
  ('e9d00000-0000-4000-8000-0000000000a1', 'e9d00000-0000-4000-8000-0000000000e1', '2027-03-17');
select pg_temp.at('2027-03-12 08:00+00');
create or replace function private.pause_fee_rule_from() returns date language sql immutable set search_path = '' as $r$ select date '2999-01-01' $r$;  -- PAUSE-FEE: made before the start date: a pause moves the fee date
select pg_temp.pause_as('e1', '2027-03-12', '2027-03-18');
create or replace function private.pause_fee_rule_from() returns date language sql immutable set search_path = '' as $r$ select date '2000-01-01' $r$;  -- PAUSE-FEE: made from the start date on: a pause doesn't move a fee date
select is(pg_temp.fee(), '2027-04-16', 'EP-1: a pause made before the start date moves the fee 7 days');
select is((select count(*)::int from public.leave_days where user_id = 'e9d00000-0000-4000-8000-0000000000e1' and status = 'booked'), 0,
  'EP-2: and gave the leave days back, as before');
select pg_temp.at('2027-03-13 22:30+00');
select pg_temp.close('2027-03-12');
select pg_temp.close('2027-03-13');
select is(pg_temp.result('2027-03-13'), 'paused', 'EP-3: the 12th and 13th closed as paused');

-- What the admin is shown first: the member's today (already the 14th in Lagos), and what each way would do.
select pg_temp.at('2027-03-13 23:30+00');
select pg_temp.act_as('e4');
select is((select x -> 'ending' from jsonb_array_elements(public.pause_requests_for_admin('e9d00000-0000-4000-8000-0000000000a1')) x
            where x ->> 'id' = pg_temp.req('e1')::text), '{"today": "2027-03-14"}'::jsonb, 'EP-4: the list says it can be ended, by the member''s today');
select is((select x -> 'member' ->> 'gender' from jsonb_array_elements(public.pause_requests_for_admin('e9d00000-0000-4000-8000-0000000000a1')) x
            where x ->> 'id' = pg_temp.req('e1')::text), 'sister', 'EP-5: and how to say her');
reset role;
select is(pg_temp.preview(pg_temp.req('e1')),
  '{"end": {"kept": 2, "counted": 0, "started": true, "fee_after": "2027-04-12"}, "today": "2027-03-14", "fee_now": "2027-04-16",
    "mistake": {"kept": 2, "counted": 0, "started": true, "fee_after": "2027-04-12"}}'::jsonb,
  'EP-6: the sheet is told each way first: she ticked nothing, so as a mistake both past days would stay paused');
select is(pg_temp.fee() || ' ' || pg_temp.live('e1') || ' ' || pg_temp.result('2027-03-12'), '2027-04-16 2027-03-12>2027-03-18 paused',
  'EP-7: and showing it changed nothing');

-- Only an admin of this Space ends one, with a reason.
select throws_ok($$ select pg_temp.end_as('e3', pg_temp.req('e1')) $$, '42501', null, 'EP-8: a member can''t end someone''s pause');
select throws_ok($$ select pg_temp.end_as('e5', pg_temp.req('e1')) $$, '42501', null, 'EP-9: nor can an admin of another Space');
select throws_ok($$ select pg_temp.end_as('e4', pg_temp.req('e1'), false, 'Too short') $$, '22023', 'reason_too_short',
  'EP-10: a reason of 10 characters or more');

-- Omar ends it at 00:30 on the 14th, Lagos time: the 14th stays paused, the 15th counts.
select is(pg_temp.end_as('e4', pg_temp.req('e1')), '{"kept": 2, "counted": 0, "started": true}'::jsonb, 'EP-11: "End it from today"');
select is((select end_day || '|' || ended_early_on || '|' || ended_from || '|' || end_reason from public.pause_requests where id = pg_temp.req('e1')),
  '2027-03-14|2027-03-14|2027-03-18|Raised on WhatsApp: back sooner.', 'EP-12: it ends with the member''s today, not the server''s (13th in UTC)');
select is(pg_temp.live('e1'), '2027-03-12>2027-03-14', 'EP-13: the days it ran, and today, stay one pause');
select is(pg_temp.fee(), '2027-04-12', 'EP-14: the fee date moves back by the 4 days she won''t use, through the app''s own trigger');
select is((select count(*)::int from public.leave_days where user_id = 'e9d00000-0000-4000-8000-0000000000e1' and status = 'booked'), 2,
  'EP-15: the leave days after the new end are booked again');
select is((select title || ' / ' || body from public.notifications where user_id = 'e9d00000-0000-4000-8000-0000000000e1' and dedupe_key like 'pause-ended:%'),
  'Your pause has ended / An admin ended it. Today stays paused. Your actions count again from tomorrow, Mon 15 Mar.',
  'EP-16: she''s told, in those words');
select is((select count(*)::int from public.notifications where dedupe_key like 'pause-ended:%' and user_id <> 'e9d00000-0000-4000-8000-0000000000e1'), 0,
  'EP-17: nobody else is');
select is((select details ->> 'end_was' || '>' || (details ->> 'end') || ' ' || (details ->> 'reason') from public.audit_log where action = 'pause.ended_by_admin'),
  '2027-03-18>2027-03-14 Raised on WhatsApp: back sooner.', 'EP-18: logged, with the reason');
select throws_ok($$ select pg_temp.end_as('e4', pg_temp.req('e1')) $$, 'P0001', 'not_running', 'EP-19: a second tap changes nothing');
select is(pg_temp.fee(), '2027-04-12', 'EP-20: and the fee moved once');
select is(pg_temp.result('2027-03-12') || ',' || pg_temp.result('2027-03-13'), 'paused,paused', 'EP-21: the days already closed stay paused');
select pg_temp.at('2027-03-14 22:30+00');
select pg_temp.close('2027-03-14');
select is(pg_temp.result('2027-03-14'), 'paused', 'EP-22: today stayed paused');
select pg_temp.at('2027-03-15 22:30+00');
select pg_temp.close('2027-03-15');
select is(pg_temp.actions('2027-03-15') || ' ' || pg_temp.result('2027-03-15'), '3 missed', 'EP-23: and tomorrow counts');

-- A pause that hasn't started: cancelled, as if it never was.
select pg_temp.at('2027-03-15 09:00+00');
select pg_temp.pause_as('e2', '2027-03-20', '2027-03-22');
select pg_temp.end_as('e4', pg_temp.req('e2'));
select is((select status from public.pause_requests where id = pg_temp.req('e2')), 'cancelled', 'EP-24: a booked one is cancelled');
select ok((select bool_and(cancelled_at is not null) from public.pauses where user_id = 'e9d00000-0000-4000-8000-0000000000e2'), 'EP-25: and its pause with it');
select is((select title from public.notifications where user_id = 'e9d00000-0000-4000-8000-0000000000e2' and dedupe_key like 'pause-ended:%'),
  'Your pause is cancelled', 'EP-26: she''s told');

-- A partial pause (some actions) ends from today; there's nothing to count again.
select pg_temp.at('2027-03-18 09:00+00');
select pg_temp.act_as('e1');
select public.request_pause('e9d00000-0000-4000-8000-0000000000a1', '2027-03-20', '2027-03-25', false,
  array['e9d00000-0000-4000-8000-0000000000c2'::uuid], 'Travelling for a family wedding this week.', null);
reset role;
select pg_temp.act_as('e4');
select public.decide_pause_request(pg_temp.req('e1'), true, null);
reset role;
select pg_temp.at('2027-03-21 09:00+00');
select throws_ok($$ select pg_temp.end_as('e4', pg_temp.req('e1'), true) $$, 'P0001', 'not_for_some_actions',
  'EP-27: "a mistake" is for a pause of all actions only');
select pg_temp.end_as('e4', pg_temp.req('e1'));
select is((select end_day::text from public.pause_requests where id = pg_temp.req('e1')), '2027-03-21', 'EP-28: a partial pause ends with today');
select is(pg_temp.actions('2027-03-21') || ',' || pg_temp.actions('2027-03-22') || ' ' || pg_temp.fee(), '2,3 2027-04-12',
  'EP-29: today still set aside, tomorrow back, and the fee never moves');

-- It was a mistake: Aisha is paused 27 to 31 March, but carries on. Perfect on the 27th, 2 of 3 on the 28th, perfect on
-- the 29th. On the 30th Omar says it was a mistake.
select pg_temp.at('2027-03-26 09:00+00');
select pg_temp.pause_as('e1', '2027-03-27', '2027-03-31');
select is(pg_temp.fee(), '2027-04-12', 'EP-30: a pause made from now on leaves the fee date alone');
select pg_temp.at('2027-03-27 12:00+00'); select pg_temp.tick('2027-03-27', 1, 2, 3);
select pg_temp.at('2027-03-28 12:00+00'); select pg_temp.tick('2027-03-28', 1, 2);
select pg_temp.at('2027-03-29 12:00+00'); select pg_temp.tick('2027-03-29', 1, 2, 3);
select pg_temp.at('2027-03-29 22:30+00');
select pg_temp.close(d::text) from generate_series(date '2027-03-27', date '2027-03-29', interval '1 day') d;
select pg_temp.at('2027-03-30 09:00+00');
select pg_temp.act_as('e4');
select is(public.admin_member_ticks('e9d00000-0000-4000-8000-0000000000a1', 'e9d00000-0000-4000-8000-0000000000e1'), '{"today": 0, "yesterday": 3}'::jsonb,
  'EP-31: the check before a pause counts her ticks today and yesterday, counts only');
reset role;
select is(pg_temp.preview(pg_temp.req('e1')) -> 'mistake', '{"kept": 1, "counted": 2, "started": true, "fee_after": "2027-04-12"}'::jsonb,
  'EP-32: "2 days will count. 1 stays paused."');
select is(pg_temp.end_as('e4', pg_temp.req('e1'), true, 'Meant for another member.'), '{"kept": 1, "counted": 2, "started": true}'::jsonb,
  'EP-33: "It was a mistake: count the days too"');
select is(pg_temp.result('2027-03-27') || ',' || pg_temp.result('2027-03-28') || ',' || pg_temp.result('2027-03-29'), 'perfect,paused,perfect',
  'EP-34: each past day closed again from her ticks; the one that would be missed stays paused');
select is(pg_temp.live('e1'), '2027-03-12>2027-03-14,2027-03-28>2027-03-28,2027-03-30>2027-03-30', 'EP-35: and so do the 28th and today, as pauses');
select is(pg_temp.fee(), '2027-04-12', 'EP-36: and ending it, 2 days still paused, leaves it alone too');
select is((select count(*)::int from public.miss_items where member_id = 'e9d00000-0000-4000-8000-0000000000e1' and day between '2027-03-27' and '2027-03-30'), 0,
  'EP-37: she owes nothing because of an admin''s mistake');
select is((select body from public.notifications where user_id = 'e9d00000-0000-4000-8000-0000000000e1' and dedupe_key = 'pause-ended:' || pg_temp.req('e1')),
  'An admin ended it: it was a mistake. 2 past days now count, from what you ticked. 1 stays paused. Your actions count again from tomorrow, Wed 31 Mar.',
  'EP-38: she''s told');
select is((select end_counted from public.pause_requests where id = pg_temp.req('e1')), 2, 'EP-39: and the request remembers it');

-- The first day: ended the day it starts, only that day stays paused.
select pg_temp.at('2027-03-25 09:00+00');
select pg_temp.pause_as('e3', '2027-03-25', '2027-03-28');
select pg_temp.end_as('e4', pg_temp.req('e3'));
select is(pg_temp.live('e3'), '2027-03-25>2027-03-25', 'EP-40: ended on its first day, only that day stays paused');
-- The last day: "End it from today" has nothing to end, but a mistake can still be put right.
select pg_temp.pause_as('e2', '2027-03-25', '2027-03-26');
select pg_temp.at('2027-03-26 09:00+00');
select throws_ok($$ select pg_temp.end_as('e4', pg_temp.req('e2')) $$, 'P0001', 'not_running', 'EP-41: on its last day there''s nothing to end from today');
select is(pg_temp.preview(pg_temp.req('e2')) ->> 'end', null, 'EP-42: so the sheet offers only "a mistake"');
select is(pg_temp.end_as('e4', pg_temp.req('e2'), true, 'Meant for another member.') ->> 'counted', '1', 'EP-43: which counts the 25th');

-- A mistake seen the same day (Reviewer, #830 07:09): made today, started today, cancelled as if it never was.
select pg_temp.at('2027-04-01 09:00+00');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('e9d00000-0000-4000-8000-0000000000b2', 'e9d00000-0000-4000-8000-0000000000a1', 'e9d00000-0000-4000-8000-0000000000e1',
   '2027-04-01', 'faith', 'Closer to the Quran', 30, 'days');
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from)
select ('e9d00000-0000-4000-8000-0000000000c' || n)::uuid, 'e9d00000-0000-4000-8000-0000000000a1',
       'e9d00000-0000-4000-8000-0000000000e1', 'e9d00000-0000-4000-8000-0000000000b2', 'Action ' || n, '2027-04-01'
  from generate_series(4, 6) n;
insert into public.leave_days (space_id, user_id, day) values ('e9d00000-0000-4000-8000-0000000000a1', 'e9d00000-0000-4000-8000-0000000000e1', '2027-04-03');
select pg_temp.at('2027-04-02 08:00+00');
create temp table fee_before as select pg_temp.fee() as fee;
select pg_temp.pause_as('e1', '2027-04-02', '2027-04-04');
update public.pause_requests set created_at = '2027-04-02 08:00+00', decided_at = '2027-04-02 08:00+00' where id = pg_temp.req('e1');
select pg_temp.at('2027-04-02 11:00+00'); select pg_temp.tick('2027-04-02', 4, 5, 6);
select is((pg_temp.preview(pg_temp.req('e1')) -> 'mistake') - 'fee_after'::text, '{"kept": 0, "counted": 0, "started": true, "today_counts": true}'::jsonb,
  'EP-45: made and started today: the sheet offers "a mistake", with today counting as normal');
select is(pg_temp.end_as('e4', pg_temp.req('e1'), true, 'Meant for another member.') ->> 'today_counts', 'true', 'EP-46: so it''s cancelled');
select is((select status from public.pause_requests where id = pg_temp.req('e1')) || ' ' || coalesce(pg_temp.live('e1') like '%2027-04-02%', false),
  'cancelled false', 'EP-47: as if it never was: no pause left on today');
select is(pg_temp.fee(), (select fee from fee_before), 'EP-48: the fee date is back where it was');
select is((select status::text from public.leave_days where user_id = 'e9d00000-0000-4000-8000-0000000000e1' and day = '2027-04-03'), 'booked',
  'EP-49: and the leave it gave back is booked again');
select is((select count(*)::int || ' ' || min(title) || ' / ' || min(body) from public.notifications where dedupe_key = 'pause-ended:' || pg_temp.req('e1')),
  '1 Your pause is cancelled / An admin cancelled it: it was a mistake. Today counts as normal.', 'EP-50: she''s told once');
select pg_temp.at('2027-04-02 22:30+00');
select is(pg_temp.close('2027-04-02'), 'perfect', 'EP-51: and today closes from what she ticked');
-- Made yesterday, started today: today stays paused, and "a mistake" isn't offered (there are no past days to count).
select pg_temp.at('2027-04-05 09:00+00');
select pg_temp.pause_as('e2', '2027-04-06', '2027-04-08');
update public.pause_requests set created_at = '2027-04-05 09:00+00', decided_at = '2027-04-05 09:00+00' where id = pg_temp.req('e2');
select pg_temp.at('2027-04-06 09:00+00');
select is(coalesce(pg_temp.preview(pg_temp.req('e2')) ->> 'mistake', 'none'), 'none', 'EP-52: made yesterday and started today: "a mistake" isn''t offered');
select is((pg_temp.end_as('e4', pg_temp.req('e2')) ->> 'kept') || ' ' || (pg_temp.live('e2') like '%2027-04-06>2027-04-06%')::text, '0 true',
  'EP-53: ended from today, today stays paused');

-- FIRST-PRAYERS in the evening (Reviewer, c602 point 2): on the prayers' first day the 8:30pm and 10pm notices count only
-- their own actions. Two members of a group with built-in prayers, whose prayers count from Sat 10 Apr: Rafiq (e6) has
-- ticked his three actions, Sadiq (e7) one of his three. Neither has ticked a prayer.
select pg_temp.at('2027-04-01 09:00+00');
insert into auth.users (id, email) values ('e9d00000-0000-4000-8000-0000000000e6', 'ep-6@example.test'), ('e9d00000-0000-4000-8000-0000000000e7', 'ep-7@example.test');
update public.profiles set first_name = 'Member', gender = 'brother', time_zone = 'Africa/Lagos' where id in ('e9d00000-0000-4000-8000-0000000000e6', 'e9d00000-0000-4000-8000-0000000000e7');
insert into public.spaces (id, slug, name) values ('e9d00000-0000-4000-8000-0000000000a3', 'end-pause-3', 'Prayers');
insert into public.space_settings (space_id, salah_built_in, blocked_day_is_missed) values ('e9d00000-0000-4000-8000-0000000000a3', true, false);
insert into public.memberships (space_id, user_id) values ('e9d00000-0000-4000-8000-0000000000a3', 'e9d00000-0000-4000-8000-0000000000e6'),
  ('e9d00000-0000-4000-8000-0000000000a3', 'e9d00000-0000-4000-8000-0000000000e7');
update public.tasks set effective_from = '2027-04-10' where space_id = 'e9d00000-0000-4000-8000-0000000000a3' and builtin is not null;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('e9d00000-0000-4000-8000-0000000000d' || n)::uuid, 'e9d00000-0000-4000-8000-0000000000a3', ('e9d00000-0000-4000-8000-0000000000e' || n)::uuid,
       '2027-04-01', 'faith', 'Goal', 30, 'days' from unnest(array[6, 7]) n;
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from)
select 'e9d00000-0000-4000-8000-0000000000a3', ('e9d00000-0000-4000-8000-0000000000e' || n)::uuid, ('e9d00000-0000-4000-8000-0000000000d' || n)::uuid,
       'Action ' || k, '2027-04-01' from unnest(array[6, 7]) n cross join generate_series(1, 3) k;
select pg_temp.at('2027-04-10 12:00+00');
insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
select space_id, id, owner_id, '2027-04-10', true, now(), gen_random_uuid() from public.tasks
 where space_id = 'e9d00000-0000-4000-8000-0000000000a3' and builtin is null
   and (owner_id = 'e9d00000-0000-4000-8000-0000000000e6' or title = 'Action 1');
select pg_temp.at('2027-04-10 19:30+00');
select private.queue_due_notifications() from generate_series(1, 3);
select pg_temp.at('2027-04-10 21:15+00');
select private.queue_due_notifications() from generate_series(1, 3);
create function pg_temp.evening(n int) returns text language sql as $$
  select coalesce(string_agg(title || ': ' || body, ' / ' order by title), 'none') from public.notifications
   where user_id = ('e9d00000-0000-4000-8000-0000000000e' || n)::uuid and kind in ('nudge', 'last_call') $$;
select ok(private.is_first_prayer_day('e9d00000-0000-4000-8000-0000000000a3', 'e9d00000-0000-4000-8000-0000000000e6', '2027-04-10'),
  'EP-54: it is their first day with prayers');
select is(pg_temp.evening(6), 'none', 'EP-55: their own actions are enough, so neither evening notice is sent');
select is(pg_temp.evening(7), 'One hour to the lock: 2 more and today counts. / Still time today: 2 actions left. You need 2 more for 80%.',
  'EP-56: otherwise they count only their own actions');
select pg_temp.at('2027-04-11 19:30+00');
select private.queue_due_notifications() from generate_series(1, 3);
select is((select count(*)::int from public.notifications where user_id = 'e9d00000-0000-4000-8000-0000000000e6' and kind = 'nudge'), 1,
  'EP-57: the next evening, the prayers count in the notices again');

select ok(not has_function_privilege('anon', 'public.admin_end_pause(uuid, boolean, text)', 'execute')
          and not has_function_privilege('anon', 'public.admin_end_pause_preview(uuid)', 'execute')
          and not has_function_privilege('anon', 'public.admin_member_ticks(uuid, uuid)', 'execute'), 'EP-44: not for anyone signed out');

select * from finish();
rollback;
