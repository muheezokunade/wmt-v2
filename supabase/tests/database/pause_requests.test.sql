-- PAUSE-REQUEST (Reviewer, 21 Dec; Muheez's decision): a pause is a request an admin approves or
-- doesn't, for all her actions or some of them. Aisha (a) is in Lagos with three daily actions from
-- 10 March; Action 1 is a MUST, and she has a paid membership. Hafsa (h) is in her family. Bilal (b) is
-- another member. Omar (o) is an admin.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(35);
create or replace function private.pause_fee_rule_from() returns date language sql immutable set search_path = '' as $r$ select date '2000-01-01' $r$;  -- PAUSE-FEE: made from the start date on: a pause doesn't move a fee date

insert into auth.users (id, email)
select ('e3d00000-0000-4000-8000-0000000000e' || n)::uuid, 'pr-' || n || '@example.test' from generate_series(1, 4) n;
-- e1 Aisha, e2 Hafsa, e3 Bilal, e4 Omar
update public.profiles set first_name = 'Aisha' where id = 'e3d00000-0000-4000-8000-0000000000e1';
update public.profiles set first_name = 'Hafsa' where id = 'e3d00000-0000-4000-8000-0000000000e2';
update public.profiles set first_name = 'Bilal' where id = 'e3d00000-0000-4000-8000-0000000000e3';
update public.profiles set first_name = 'Omar' where id = 'e3d00000-0000-4000-8000-0000000000e4';
insert into public.spaces (id, slug, name) values ('e3d00000-0000-4000-8000-0000000000a1', 'pause-req', 'Pause requests');
-- Missed days still make a reflection note owed, so "no miss items" means something.
insert into public.space_settings (space_id, miss_reflection_note, miss_buddy_note, blocked_day_is_missed)
values ('e3d00000-0000-4000-8000-0000000000a1', true, false, false);
insert into public.memberships (space_id, user_id, created_at, role)
select 'e3d00000-0000-4000-8000-0000000000a1', ('e3d00000-0000-4000-8000-0000000000e' || n)::uuid, '2027-03-09 12:00+00',
       (case when n = 4 then 'admin' else 'member' end)::public.space_role
  from generate_series(1, 4) n;
insert into public.buddy_families (id, space_id, name) values ('e3d00000-0000-4000-8000-0000000000f1', 'e3d00000-0000-4000-8000-0000000000a1', 'Sabr');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) values
  ('e3d00000-0000-4000-8000-0000000000a1', 'e3d00000-0000-4000-8000-0000000000f1', 'e3d00000-0000-4000-8000-0000000000e1', '2027-03-01'),
  ('e3d00000-0000-4000-8000-0000000000a1', 'e3d00000-0000-4000-8000-0000000000f1', 'e3d00000-0000-4000-8000-0000000000e2', '2027-03-01');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('e3d00000-0000-4000-8000-0000000000b1', 'e3d00000-0000-4000-8000-0000000000a1', 'e3d00000-0000-4000-8000-0000000000e1',
   '2027-03-01', 'faith', 'Closer to the Quran', 30, 'days'),
  ('e3d00000-0000-4000-8000-0000000000b2', 'e3d00000-0000-4000-8000-0000000000a1', 'e3d00000-0000-4000-8000-0000000000e3',
   '2027-03-01', 'health', 'Walk', 30, 'walks');
insert into public.tasks (id, space_id, owner_id, goal_id, title, must, effective_from)
select ('e3d00000-0000-4000-8000-0000000000c' || n)::uuid, 'e3d00000-0000-4000-8000-0000000000a1',
       'e3d00000-0000-4000-8000-0000000000e1', 'e3d00000-0000-4000-8000-0000000000b1', 'Action ' || n, n = 1, '2027-03-10'
  from generate_series(1, 3) n;
insert into public.tasks (id, space_id, owner_id, goal_id, title, effective_from) values
  ('e3d00000-0000-4000-8000-0000000000d1', 'e3d00000-0000-4000-8000-0000000000a1', 'e3d00000-0000-4000-8000-0000000000e3',
   'e3d00000-0000-4000-8000-0000000000b2', 'Walk', '2027-03-10');
insert into public.member_plans (id, space_id, name, amount_kobo) values ('e3d00000-0000-4000-8000-0000000000aa', 'e3d00000-0000-4000-8000-0000000000a1', 'Monthly', 500000);
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at) values
  ('e3d00000-0000-4000-8000-0000000000ab', 'e3d00000-0000-4000-8000-0000000000a1', 'e3d00000-0000-4000-8000-0000000000e1',
   'e3d00000-0000-4000-8000-0000000000aa', 'active', '2027-03-09 10:00+00', '2027-04-09 10:00+00', '2027-04-09 10:00+00');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'e3d00000-0000-4000-8000-0000000000' || p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.tick(p_n int, p_day text) returns jsonb language sql as $$
  select public.set_task_done(('e3d00000-0000-4000-8000-0000000000c' || p_n)::uuid, p_day::date, true, gen_random_uuid(), null)
$$;
create function pg_temp.ask(p_start text, p_end text, p_all boolean, p_tasks int[]) returns uuid language sql as $$
  select public.request_pause('e3d00000-0000-4000-8000-0000000000a1', p_start::date, p_end::date, p_all,
           array(select ('e3d00000-0000-4000-8000-0000000000c' || n)::uuid from unnest(p_tasks) n),
           'My mother is in hospital and I am with her.')
$$;
create function pg_temp.req(p_start text) returns uuid language sql as $$
  select id from public.pause_requests where user_id = 'e3d00000-0000-4000-8000-0000000000e1' and start_day = p_start::date
$$;
create function pg_temp.drain() returns integer language plpgsql as $$
declare v_report jsonb; v_closed integer := 0;
begin
  for v_pass in 1..20 loop
    perform private.enqueue_day_closes(private.rules_now(), 60, 500, 'e3d00000-0000-4000-8000-0000000000a1');
    v_report := private.process_day_close_batch(private.rules_now(), 500, 'e3d00000-0000-4000-8000-0000000000a1');
    exit when (v_report->>'closed')::int = 0;
    v_closed := v_closed + (v_report->>'closed')::int;
  end loop;
  return v_closed;
end $$;
create function pg_temp.period_end() returns timestamptz language sql as $$
  select current_period_end from public.subscriptions where id = 'e3d00000-0000-4000-8000-0000000000ab'
$$;

select ok(not has_function_privilege('authenticated', 'public.book_pause(uuid, date, integer)', 'execute'),
  'PAUSE-REQUEST-1: members can no longer book a pause themselves');

-- Asking --------------------------------------------------------------------------------------------------
select pg_temp.at('2027-03-10 09:00+00');   -- 10am in Lagos
select pg_temp.act_as('e1');
select throws_ok($$ select pg_temp.ask('2027-03-10', '2027-03-12', true, '{}') $$, '22023', 'start_tomorrow',
  'PAUSE-REQUEST-2: it starts tomorrow at the earliest');
select throws_ok($$ select pg_temp.ask('2027-03-11', '2027-04-10', true, '{}') $$, '22023', 'one_to_thirty',
  'PAUSE-REQUEST-3: at most 30 days');
select throws_ok($$ select public.request_pause('e3d00000-0000-4000-8000-0000000000a1', '2027-03-11', '2027-03-12', true, '{}', 'Busy week.') $$,
  '22023', 'reason_too_short', 'PAUSE-REQUEST-4: a reason of at least 20 characters');
select throws_ok($$ select public.request_pause('e3d00000-0000-4000-8000-0000000000a1', '2027-03-11', '2027-03-12', false,
                     array['e3d00000-0000-4000-8000-0000000000d1']::uuid[], 'My mother is in hospital and I am with her.') $$,
  '22023', 'bad_actions', 'PAUSE-REQUEST-5: only her own actions');
select throws_ok($$ select public.request_pause('e3d00000-0000-4000-8000-0000000000a1', '2027-03-11', '2027-03-12', true, '{}',
                     'My mother is in hospital and I am with her.', gen_random_uuid()) $$,
  '22023', 'bad_photo', 'PAUSE-REQUEST-6: a photo must be her own uploaded pause photo');
select pg_temp.ask('2027-03-11', '2027-03-12', false, '{1,2}');
select is((select status from public.pause_requests), 'waiting', 'PAUSE-REQUEST-7: she asks to pause Action 1 and Action 2 on the 11th and 12th');
select throws_ok($$ select pg_temp.ask('2027-03-12', '2027-03-14', true, '{}') $$, 'P0001', 'overlaps_pause',
  'PAUSE-REQUEST-8: one pause at a time');
reset role;
select is((select count(*)::int from private.tasks_on('e3d00000-0000-4000-8000-0000000000a1', 'e3d00000-0000-4000-8000-0000000000e1', '2027-03-11')), 3,
  'PAUSE-REQUEST-9: until an admin approves, her actions count as normal');

-- Who sees it ----------------------------------------------------------------------------------------------
select pg_temp.act_as('e2');
select is((select count(*)::int from public.pause_requests), 0, 'PAUSE-REQUEST-10: her family can''t see her request');
select pg_temp.act_as('e3');
select is((select count(*)::int from public.pause_requests), 0, 'PAUSE-REQUEST-11: nor can another member');
select throws_ok($$ select public.decide_pause_request(pg_temp.req('2027-03-11'), true) $$, 'P0002', 'not_found',
  'PAUSE-REQUEST-12: a member can''t decide one (she can''t even find it)');
select throws_ok($$ select public.pause_requests_for_admin('e3d00000-0000-4000-8000-0000000000a1') $$, '42501', 'not_allowed',
  'PAUSE-REQUEST-13: nor list them');

-- The admin decides -----------------------------------------------------------------------------------------
select pg_temp.act_as('e4');
select is((select string_agg(a, ',' order by a) from jsonb_array_elements(public.pause_requests_for_admin('e3d00000-0000-4000-8000-0000000000a1')) r,
                  jsonb_array_elements_text(r -> 'actions') a) || ' · ' ||
          (public.pause_requests_for_admin('e3d00000-0000-4000-8000-0000000000a1') -> 0 -> 'member' ->> 'first_name') || ' · ' ||
          (public.pause_requests_for_admin('e3d00000-0000-4000-8000-0000000000a1') -> 0 ->> 'family') || ' · ' ||
          (public.pause_requests_for_admin('e3d00000-0000-4000-8000-0000000000a1') -> 0 -> 'history')::text,
  'Action 1,Action 2 · Aisha · Sabr · {"pauses": [], "pardons": 0, "leave_days": 0, "missed_days": 0, "partial_pauses": 0}',
  'PAUSE-REQUEST-14: the admin sees who, her family, which actions and her last 90 days');
select throws_ok($$ select public.decide_pause_request(pg_temp.req('2027-03-11'), false, '  ') $$, '22023', 'note_required',
  'PAUSE-REQUEST-15: not approving needs a note');
select public.decide_pause_request(pg_temp.req('2027-03-11'), true);
select results_eq($$ select status, effective_from from public.pause_requests where id = pg_temp.req('2027-03-11') $$,
  $$ values ('approved', '2027-03-11'::date) $$, 'PAUSE-REQUEST-16: approved, from the 11th');
reset role;
select is((select count(*)::int from public.pauses where user_id = 'e3d00000-0000-4000-8000-0000000000e1'), 0,
  'PAUSE-REQUEST-17: a partial pause is no pause of the whole day');
select is(pg_temp.period_end(), '2027-04-09 10:00+00'::timestamptz, 'PAUSE-REQUEST-18: and it doesn''t move her fee');
select is((select title from public.notifications where user_id = 'e3d00000-0000-4000-8000-0000000000e1' and dedupe_key = 'pause-decided:' || pg_temp.req('2027-03-11')),
  'Your pause is approved', 'PAUSE-REQUEST-19: she''s told in the app');
select is((select count(*)::int from public.audit_log where target_id = pg_temp.req('2027-03-11') and action in ('pause.requested', 'pause.approved')), 2,
  'PAUSE-REQUEST-20: asking and approving are audit-logged');

-- The 11th: two actions set aside, the MUST among them --------------------------------------------------------
select pg_temp.at('2027-03-11 09:00+00');
select pg_temp.act_as('e1');
select is((select string_agg(x ->> 'title', ',') from jsonb_array_elements(public.my_day('e3d00000-0000-4000-8000-0000000000a1') -> 'tasks') x),
  'Action 3', 'PAUSE-REQUEST-21: only Action 3 counts on her Today');
select is((select string_agg((x ->> 'title') || ':' || (x ->> 'why'), ',' order by x ->> 'title') from jsonb_array_elements(public.my_day('e3d00000-0000-4000-8000-0000000000a1') -> 'set_aside') x),
  'Action 1:paused,Action 2:paused', 'PAUSE-REQUEST-22: the paused ones are listed as set aside, as paused');
select pg_temp.tick(3, '2027-03-11');
select pg_temp.act_as('e2');
select is((select (m ->> 'pct') || ' ' || (m ->> 'paused') from jsonb_array_elements(public.family_space('e3d00000-0000-4000-8000-0000000000a1') -> 'members') m
            where m ->> 'user_id' = 'e3d00000-0000-4000-8000-0000000000e1'), '100 false',
  'PAUSE-REQUEST-23: her family sees her % as normal (1 of 1), not "On pause"');
select ok(public.family_space('e3d00000-0000-4000-8000-0000000000a1')::text !~ 'hospital|set_aside|Action 1',
  'PAUSE-REQUEST-24: and never the reason or which actions');
reset role;
select pg_temp.at('2027-03-11 22:05+00');
select ok(pg_temp.drain() >= 1, 'the 11th closes');
select results_eq($$ select status::text, pct::int, must_missed from public.day_results where user_id = 'e3d00000-0000-4000-8000-0000000000e1' and day = '2027-03-11' $$,
  $$ values ('perfect', 100, false) $$, 'PAUSE-REQUEST-25: a perfect day: the unticked paused MUST doesn''t apply');
select is((select count(*)::int from public.miss_items where member_id = 'e3d00000-0000-4000-8000-0000000000e1' and day = '2027-03-11'), 0,
  'PAUSE-REQUEST-26: and no miss items');

-- A full pause: as before, and it leaves the fee date alone (PAUSE-FEE) -------------------------------------------------------------
select pg_temp.at('2027-03-13 09:00+00');
select pg_temp.act_as('e1');
select pg_temp.ask('2027-03-20', '2027-03-22', true, '{}');
select pg_temp.act_as('e4');
select public.decide_pause_request(pg_temp.req('2027-03-20'), true);
reset role;
select results_eq($$ select start_day, end_day from public.pauses where user_id = 'e3d00000-0000-4000-8000-0000000000e1' and cancelled_at is null $$,
  $$ values ('2027-03-20'::date, '2027-03-22'::date) $$, 'PAUSE-REQUEST-27: an approved full pause is a pause, as booked ones were');
select is(pg_temp.period_end(), '2027-04-09 10:00+00'::timestamptz, 'PAUSE-REQUEST-28: and leaves her fee date where it is');
select pg_temp.at('2027-03-21 09:00+00');
select pg_temp.act_as('e2');
select is((select m ->> 'paused' from jsonb_array_elements(public.family_space('e3d00000-0000-4000-8000-0000000000a1') -> 'members') m
            where m ->> 'user_id' = 'e3d00000-0000-4000-8000-0000000000e1'), 'true', 'PAUSE-REQUEST-29: her family sees "On pause"');
select pg_temp.act_as('e1');
select throws_ok($$ select public.cancel_pause_request(pg_temp.req('2027-03-20')) $$, 'P0001', 'already_started',
  'PAUSE-REQUEST-30: once it has started she can''t cancel it');
reset role;
select pg_temp.at('2027-03-21 22:05+00');
select is(private.close_member_day('e3d00000-0000-4000-8000-0000000000a1', 'e3d00000-0000-4000-8000-0000000000e1', '2027-03-21')::text,
  'paused', 'PAUSE-REQUEST-31: a paused day: no day result to count, the streak safe');

-- Approved late, not approved, cancelled, and an admin pausing her directly ----------------------------------
select pg_temp.at('2027-03-25 09:00+00');
select pg_temp.act_as('e1');
select pg_temp.ask('2027-03-26', '2027-03-28', false, '{2}');
select pg_temp.at('2027-03-26 09:00+00');
select pg_temp.act_as('e4');
select public.decide_pause_request(pg_temp.req('2027-03-26'), true);
select is((select effective_from from public.pause_requests where id = pg_temp.req('2027-03-26')), '2027-03-27'::date,
  'PAUSE-REQUEST-32: approved on its start day, it starts the next day: that day counted');
select public.admin_create_pause('e3d00000-0000-4000-8000-0000000000a1', 'e3d00000-0000-4000-8000-0000000000e3', '2027-03-26', '2027-03-26', true, '{}',
  'Raised on WhatsApp: his phone was stolen today.');
select is((select status || ' ' || effective_from from public.pause_requests where user_id = 'e3d00000-0000-4000-8000-0000000000e3'), 'approved 2027-03-26',
  'PAUSE-REQUEST-33: an admin can pause a member directly, from today, with a reason');
select pg_temp.act_as('e1');
select pg_temp.ask('2027-04-01', '2027-04-02', true, '{}');
select public.cancel_pause_request(pg_temp.req('2027-04-01'));
select is((select string_agg(r ->> 'status', ',' order by r ->> 'start_day') from jsonb_array_elements(public.my_pause_requests('e3d00000-0000-4000-8000-0000000000a1')) r),
  'approved,approved,approved,cancelled', 'PAUSE-REQUEST-34: she sees her requests, and can cancel one while it waits');

select * from finish();
rollback;
