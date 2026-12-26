-- END-PAUSE (Reviewer, #830 26 Dec 23:21): an admin ends a pause that has started, or cancels one that hasn't. Made-up
-- people, rolled back. Aisha (e1) is in Lagos with three daily actions from 10 March, a paid membership due 9 April and
-- leave booked on 16 and 17 March. Hafsa (e2) is in her family. Bilal (e3) is a member. Omar (e4) is an admin.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(30);

insert into auth.users (id, email)
select ('e9d00000-0000-4000-8000-0000000000e' || n)::uuid, 'ep-' || n || '@example.test' from generate_series(1, 4) n;
update public.profiles set first_name = x.name, gender = x.g
  from (values ('e1', 'Aisha', 'sister'), ('e2', 'Hafsa', 'sister'), ('e3', 'Bilal', 'brother'), ('e4', 'Omar', 'brother')) x (k, name, g)
 where id = ('e9d00000-0000-4000-8000-0000000000' || x.k)::uuid;
insert into public.spaces (id, slug, name) values ('e9d00000-0000-4000-8000-0000000000a1', 'end-pause', 'End a pause');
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
create function pg_temp.end_as(p_user text, p_request uuid) returns void language plpgsql as $$
begin
  perform pg_temp.act_as(p_user);
  perform public.admin_end_pause(p_request);
  reset role;
end $$;
create function pg_temp.pause_as(p_member text, p_start text, p_end text) returns void language plpgsql as $$
begin
  perform pg_temp.act_as('e4');
  perform public.admin_create_pause('e9d00000-0000-4000-8000-0000000000a1', ('e9d00000-0000-4000-8000-0000000000' || p_member)::uuid,
    p_start::date, p_end::date, true, '{}', 'Raised on WhatsApp: in hospital with her mother.');
  reset role;
end $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Leave booked first, then an admin pauses Aisha from the 12th to the 18th: the fee moves 7 days, the leave is given back.
select pg_temp.at('2027-03-11 09:00+00');
insert into public.leave_days (space_id, user_id, day) values
  ('e9d00000-0000-4000-8000-0000000000a1', 'e9d00000-0000-4000-8000-0000000000e1', '2027-03-16'),
  ('e9d00000-0000-4000-8000-0000000000a1', 'e9d00000-0000-4000-8000-0000000000e1', '2027-03-17');
select pg_temp.at('2027-03-12 08:00+00');
select pg_temp.pause_as('e1', '2027-03-12', '2027-03-18');
select is(pg_temp.fee(), '2027-04-16', 'EP-1: the pause moved the fee 7 days, as before');
select is((select count(*)::int from public.leave_days where user_id = 'e9d00000-0000-4000-8000-0000000000e1' and status = 'booked'), 0,
  'EP-2: and gave the leave days back, as before');
select pg_temp.at('2027-03-13 22:30+00');
select pg_temp.close('2027-03-12');
select pg_temp.close('2027-03-13');
select is(pg_temp.result('2027-03-13'), 'paused', 'EP-3: the 12th and 13th closed as paused');

-- What the admin is shown first: the member's today (already the 14th in Lagos), and the fee date now and after.
select pg_temp.at('2027-03-13 23:30+00');
select pg_temp.act_as('e4');
select is((select x -> 'ending' from jsonb_array_elements(public.pause_requests_for_admin('e9d00000-0000-4000-8000-0000000000a1')) x
            where x ->> 'id' = pg_temp.req('e1')::text),
  '{"today": "2027-03-14", "fee_now": "2027-04-16", "fee_after": "2027-04-12"}'::jsonb,
  'EP-4: the sheet is told the member''s today and the fee date before and after');
select is((select x -> 'member' ->> 'gender' from jsonb_array_elements(public.pause_requests_for_admin('e9d00000-0000-4000-8000-0000000000a1')) x
            where x ->> 'id' = pg_temp.req('e1')::text), 'sister', 'EP-5: and how to say her');
reset role;

-- Only an admin ends one.
select throws_ok($$ select pg_temp.end_as('e3', pg_temp.req('e1')) $$, '42501', null, 'EP-6: a member can''t end someone''s pause');

-- Omar ends it at 00:30 on the 14th, Lagos time: the 14th stays paused, the 15th counts.
select pg_temp.end_as('e4', pg_temp.req('e1'));
select is((select end_day || '|' || ended_early_on || '|' || ended_from from public.pause_requests where id = pg_temp.req('e1')),
  '2027-03-14|2027-03-14|2027-03-18', 'EP-7: it ends with the member''s today, not the server''s (13th in UTC)');
select is((select end_day::text from public.pauses where user_id = 'e9d00000-0000-4000-8000-0000000000e1'), '2027-03-14', 'EP-8: the pause itself too');
select is(pg_temp.fee(), '2027-04-12', 'EP-9: the fee date moves back by the 4 days she won''t use');
select is((select count(*)::int from public.leave_days where user_id = 'e9d00000-0000-4000-8000-0000000000e1' and status = 'booked'), 2,
  'EP-10: the leave days after the new end are booked again');
select is((select title || ' / ' || body from public.notifications where user_id = 'e9d00000-0000-4000-8000-0000000000e1' and dedupe_key like 'pause-ended:%'),
  'Your pause has ended / An admin ended it. Your actions count again from tomorrow, Mon 15 Mar. Days already paused stay paused.',
  'EP-11: she''s told, in those words');
select is((select count(*)::int from public.notifications where dedupe_key like 'pause-ended:%' and user_id <> 'e9d00000-0000-4000-8000-0000000000e1'), 0,
  'EP-12: nobody else is');
select is((select details ->> 'end_was' || '>' || (details ->> 'end') from public.audit_log where action = 'pause.ended_by_admin'), '2027-03-18>2027-03-14',
  'EP-13: audit-logged');
select throws_ok($$ select pg_temp.end_as('e4', pg_temp.req('e1')) $$, 'P0001', 'not_running', 'EP-14: a second end changes nothing');
select is(pg_temp.fee(), '2027-04-12', 'EP-15: and the fee moved once');

-- The days: closed paused days stay paused; the 14th is paused; the 15th counts.
select is(pg_temp.result('2027-03-12') || ',' || pg_temp.result('2027-03-13'), 'paused,paused', 'EP-16: the days already closed stay paused');
select pg_temp.at('2027-03-14 22:30+00');
select pg_temp.close('2027-03-14');
select is(pg_temp.result('2027-03-14'), 'paused', 'EP-17: today stayed paused');
select is(pg_temp.actions('2027-03-15'), 3, 'EP-18: tomorrow her actions are back');
select pg_temp.at('2027-03-15 22:30+00');
select pg_temp.close('2027-03-15');
select is(pg_temp.result('2027-03-15'), 'missed', 'EP-19: and tomorrow counts');

-- A pause that hasn't started: cancelled, as if it never was.
select pg_temp.at('2027-03-15 09:00+00');
select pg_temp.pause_as('e2', '2027-03-20', '2027-03-22');
select pg_temp.end_as('e4', pg_temp.req('e2'));
select is((select status from public.pause_requests where id = pg_temp.req('e2')), 'cancelled', 'EP-20: one that hasn''t started is cancelled');
select ok((select cancelled_at is not null from public.pauses where user_id = 'e9d00000-0000-4000-8000-0000000000e2'), 'EP-21: and its pause with it');
select is((select title from public.notifications where user_id = 'e9d00000-0000-4000-8000-0000000000e2' and dedupe_key like 'pause-ended:%'),
  'Your pause is cancelled', 'EP-22: she''s told');
select is((select action from public.audit_log where target_id = pg_temp.req('e2') and action in ('pause.cancelled_by_admin', 'pause.ended_by_admin')),
  'pause.cancelled_by_admin', 'EP-23: audit-logged as cancelled');

-- A partial pause (some actions) ends the same way.
select pg_temp.at('2027-03-18 09:00+00');
select pg_temp.act_as('e1');
select public.request_pause('e9d00000-0000-4000-8000-0000000000a1', '2027-03-20', '2027-03-25', false,
  array['e9d00000-0000-4000-8000-0000000000c2'::uuid], 'Travelling for a family wedding this week.', null);
reset role;
select pg_temp.act_as('e4');
select public.decide_pause_request(pg_temp.req('e1'), true, null);
reset role;
select pg_temp.at('2027-03-21 09:00+00');
select is(pg_temp.actions('2027-03-22'), 2, 'EP-24: while the partial pause runs, Action 2 is set aside');
select pg_temp.end_as('e4', pg_temp.req('e1'));
select is((select end_day::text from public.pause_requests where id = pg_temp.req('e1')), '2027-03-21', 'EP-25: a partial pause ends with today');
select is(pg_temp.actions('2027-03-21') || ',' || pg_temp.actions('2027-03-22'), '2,3', 'EP-26: today still set aside, tomorrow back');
select is(pg_temp.fee(), '2027-04-12', 'EP-27: and it never moves the fee');

-- One that ends today anyway has nothing to end, and the list offers nothing.
select pg_temp.at('2027-03-25 09:00+00');
select pg_temp.pause_as('e2', '2027-03-25', '2027-03-26');
select pg_temp.at('2027-03-26 09:00+00');
select throws_ok($$ select pg_temp.end_as('e4', pg_temp.req('e2')) $$, 'P0001', 'not_running', 'EP-28: a pause that ends today can''t be ended');
select pg_temp.act_as('e4');
select is((select jsonb_typeof(x -> 'ending') from jsonb_array_elements(public.pause_requests_for_admin('e9d00000-0000-4000-8000-0000000000a1')) x
            where x ->> 'id' = pg_temp.req('e2')::text), 'null', 'EP-29: and the list offers nothing to end');
reset role;

-- Only authenticated admins can call it at all.
select ok(not has_function_privilege('anon', 'public.admin_end_pause(uuid)', 'execute'), 'EP-30: not for anyone signed out');

select * from finish();
rollback;
