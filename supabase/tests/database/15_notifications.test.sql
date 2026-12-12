-- D-08: notifications. The schedule (morning, 8pm nudge, the lock warning), dedupe, quiet hours,
-- the cap of 4 pushes a day, devices, the sender's claim/report, and who sees what. u1 is in Lagos
-- with two actions; u2 shares the Space. Own rows only (F-09 restore test).
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(19);

insert into auth.users (id, email) values
  ('d8000000-0000-4000-8000-0000000000e1', 'd8-u1@example.test'),
  ('d8000000-0000-4000-8000-0000000000e2', 'd8-u2@example.test');
insert into public.spaces (id, slug, name) values ('d8000000-0000-4000-8000-0000000000a1', 'd8-notify', 'Notify');
insert into public.space_settings (space_id) values ('d8000000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id) values
  ('d8000000-0000-4000-8000-0000000000a1', 'd8000000-0000-4000-8000-0000000000e1'),
  ('d8000000-0000-4000-8000-0000000000a1', 'd8000000-0000-4000-8000-0000000000e2');
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit) values
  ('d8000000-0000-4000-8000-0000000000b1', 'd8000000-0000-4000-8000-0000000000a1', 'd8000000-0000-4000-8000-0000000000e1',
   '2027-03-01', 'faith', 'Salah', 150, 'prayers');
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from)
select 'd8000000-0000-4000-8000-0000000000a1', 'd8000000-0000-4000-8000-0000000000e1', 'd8000000-0000-4000-8000-0000000000b1', t, '2027-03-01'
  from unnest(array['Fajr', 'Quran']) t;

create function pg_temp.at(p_ts text) returns void language sql as $$ select set_config('wmt.test_now', p_ts, true) $$;
create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.mine(p_kind text) returns public.notifications language sql as $$
  select * from public.notifications where user_id = 'd8000000-0000-4000-8000-0000000000e1' and kind = p_kind
$$;

-- The schedule ------------------------------------------------------------------------------------
select pg_temp.at('2027-03-10 05:00+00');   -- 6am in Lagos
select private.queue_due_notifications();
select results_eq($$ select title, body, dedupe_key from pg_temp.mine('morning') $$,
  $$ values ('Your day is ready', '2 actions today. First up: Fajr.', 'morning:2027-03-10') $$, 'the morning plan, after Fajr');
select private.queue_due_notifications();
select is((select count(*)::int from public.notifications where user_id = 'd8000000-0000-4000-8000-0000000000e1'), 1,
  'a later run doesn''t queue it twice');
select is((select count(*)::int from public.notifications where user_id = 'd8000000-0000-4000-8000-0000000000e2'), 0,
  'a member with no actions today gets no plan');
select pg_temp.at('2027-03-10 19:10+00');   -- 8:10pm, nothing done
select private.queue_due_notifications();
select results_eq($$ select title, body from pg_temp.mine('nudge') $$,
  $$ values ('Still time today', '2 actions left. You need 2 more for 80%.') $$, 'the 8pm nudge under 50%');
select pg_temp.at('2027-03-10 21:10+00');   -- 10:10pm, an hour before the lock
select private.queue_due_notifications();
select results_eq($$ select urgent, body from pg_temp.mine('last_call') $$,
  $$ values (true, '2 more and today counts.') $$, 'the lock warning ("One hour to the lock"), urgent');

-- Quiet hours: 11:30pm to 5am, member's time -------------------------------------------------------
select pg_temp.at('2027-03-10 22:45+00');   -- 11:45pm in Lagos
select private.queue_notification('d8000000-0000-4000-8000-0000000000a1', 'd8000000-0000-4000-8000-0000000000e1', 'system', 'Hi', 'Later', '/today', 'test:quiet');
select is((select send_after from public.notifications where dedupe_key = 'test:quiet'), '2027-03-11 04:00+00'::timestamptz,
  'in quiet hours, it waits until 5am her time');
select private.queue_notification('d8000000-0000-4000-8000-0000000000a1', 'd8000000-0000-4000-8000-0000000000e1', 'system', 'Hi', 'Now', '/today', 'test:urgent', true);
select is((select send_after from public.notifications where dedupe_key = 'test:urgent'), '2027-03-10 22:45+00'::timestamptz,
  'an urgent one goes now');

-- Devices and the sender ----------------------------------------------------------------------------
-- The staging dry run restores real queued notifications; the sender takes the oldest 100 first, so
-- set everyone else's aside for this test (rolled back with it), or ours are never reached.
update public.notifications set push_status = 'expired'
 where push_status = 'queued' and user_id::text not like 'd8000000-%';
select is((select count(*)::int from public.claim_notifications(100) c where c.user_id = 'd8000000-0000-4000-8000-0000000000e1'), 0,
  'with no device, nothing is sent');
select is((pg_temp.mine('morning')).push_status, 'no_device', 'and it says why');
select pg_temp.act_as('d8000000-0000-4000-8000-0000000000e1');
select lives_ok($$ select public.save_push_subscription('https://push.example.test/abc', 'BKey', 'auth', 'Test phone') $$, 'her phone turns push on');
reset role;
select private.queue_notification('d8000000-0000-4000-8000-0000000000a1', 'd8000000-0000-4000-8000-0000000000e1', 'system', 'Hi', 'Hello', '/today', 'test:device', true);
select results_eq(
  $$ select c.title, c.devices -> 0 ->> 'endpoint' from public.claim_notifications(100) c
      where c.user_id = 'd8000000-0000-4000-8000-0000000000e1' order by c.title $$,
  $$ values ('Hi', 'https://push.example.test/abc') $$,
  'the sender gets the due notifications with her device');
select public.report_notification(id, true) from public.notifications where dedupe_key = 'test:device';
select is((select push_status from public.notifications where dedupe_key = 'test:device'), 'sent', 'and reports them sent');
select public.report_notification(id, false, 'gone', array['https://push.example.test/abc']) from public.notifications where dedupe_key = 'test:urgent';
select is((select count(*)::int from public.push_subscriptions where user_id = 'd8000000-0000-4000-8000-0000000000e1'), 0,
  'a device that is gone (404/410) is removed');

-- At most 4 pushes a day, except urgent ones -----------------------------------------------------------
select pg_temp.act_as('d8000000-0000-4000-8000-0000000000e1');
select public.save_push_subscription('https://push.example.test/def', 'BKey', 'auth');
reset role;
insert into public.notifications (space_id, user_id, kind, title, body, dedupe_key, push_status, sent_at)
select 'd8000000-0000-4000-8000-0000000000a1', 'd8000000-0000-4000-8000-0000000000e1', 'system', 'Old', 'Sent', 'test:sent' || n, 'sent', now() - interval '1 hour'
  from generate_series(1, 4) n;
select pg_temp.at(to_char(now(), 'YYYY-MM-DD HH24:MI:SS') || '+00');
select private.queue_notification('d8000000-0000-4000-8000-0000000000a1', 'd8000000-0000-4000-8000-0000000000e1', 'system', 'Fifth', 'Too many', '/today', 'test:fifth');
update public.notifications set send_after = now() - interval '1 minute' where dedupe_key = 'test:fifth';
select private.queue_notification('d8000000-0000-4000-8000-0000000000a1', 'd8000000-0000-4000-8000-0000000000e1', 'deadline', 'Due', 'Urgent', '/today', 'test:urgent2', true);
select is((select array_agg(c.title order by c.title) from public.claim_notifications(100) c where c.user_id = 'd8000000-0000-4000-8000-0000000000e1'),
  array['Due'], 'after 4 pushes today only urgent ones go');
select is((select push_status from public.notifications where dedupe_key = 'test:fifth'), 'capped', 'the fifth is capped');

-- Stale ones expire instead of going out late (the sender was off or behind) -------------------------
select private.queue_notification('d8000000-0000-4000-8000-0000000000a1', 'd8000000-0000-4000-8000-0000000000e1', 'last_call', 'Late', 'Old warning', '/today', 'test:stale', true);
update public.notifications set send_after = now() - interval '5 hours' where dedupe_key = 'test:stale';
select is((select count(*)::int from public.claim_notifications(100) c where c.title = 'Late'), 0,
  'a notification 5 hours past its time is not sent');
select is((select push_status from public.notifications where dedupe_key = 'test:stale'), 'expired', 'it is marked expired');

-- Who sees and runs what ----------------------------------------------------------------------------------
select pg_temp.act_as('d8000000-0000-4000-8000-0000000000e2');
select is_empty($$ select 1 from public.notifications where user_id = 'd8000000-0000-4000-8000-0000000000e1' $$,
  'another member doesn''t see her notifications');
select throws_ok($$ select * from public.claim_notifications(1) $$, '42501', null, 'members can''t act as the sender');

select * from finish();
rollback;
