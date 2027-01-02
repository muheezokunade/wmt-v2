-- MG-04: "Move me to the new app". A member's tap queues one request; the move runs MG-01's steps
-- for her alone and MG-02's totals check scoped to her, all or nothing. A matches and moves (her
-- old account marked read-only on the v2 side); B's totals don't match, so nothing of hers moves.
-- Synthetic old-app data only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(22);
-- The switch may be on in a restored copy. Only there is "off by default" skipped: a fresh database has no people, and still checks it.
select set_config('wmt.live_on', (exists (select 1 from public.profiles) and enabled)::text, true) from public.platform_flags where key = 'move_me';

select set_config('wmt.test_now', '2027-01-25 09:00+00', true) is null;
-- Two v2 accounts (signed up with their old-app emails) and one with no old account.
insert into auth.users (id, email) values
  ('f1840400-0000-4000-8000-0000000000a1', 'mg04-a@example.test'),
  ('f1840400-0000-4000-8000-0000000000b1', 'mg04-b@example.test'),
  ('f1840400-0000-4000-8000-0000000000c1', 'mg04-c@example.test');
insert into public.memberships (space_id, user_id)
select (select id from public.spaces where slug = 'wmt'), id from auth.users where id::text like 'f1840400-%'
on conflict do nothing;
-- The old app (synthetic): A with a goal, a check-in and 30 coins; B the same, plus a check-in that
-- the move leaves behind for no known reason (MOVE-OWNER: a reason "other", so her check-ins can't
-- all be explained). Her move runs with a cutover a day after today, so that tick isn't "future".
insert into migration.old_users (id, email, is_active) values
  ('f1840400-0000-4000-8000-0000000000a2', 'mg04-a@example.test', true),
  ('f1840400-0000-4000-8000-0000000000b2', 'mg04-b@example.test', true);
insert into migration.old_user_profiles (user_id, display_name, gender) values
  ('f1840400-0000-4000-8000-0000000000a2', 'Synthetic A', 'female'), ('f1840400-0000-4000-8000-0000000000b2', 'Synthetic B', 'female');
insert into migration.old_goals (id, user_id, pillar, text, schedule, start_date, end_date) values
  ('f1840400-0000-4000-8000-0000000000a3', 'f1840400-0000-4000-8000-0000000000a2', 'Learning', 'Read 10 pages', '{}', '2027-01-01', '2027-01-31'),
  ('f1840400-0000-4000-8000-0000000000b3', 'f1840400-0000-4000-8000-0000000000b2', 'Learning', 'Read 10 pages', '{}', '2027-01-01', '2027-01-31');
insert into migration.old_checkins (id, goal_id, user_id, date, completed, updated_at) values
  ('f1840400-0000-4000-8000-0000000000a4', 'f1840400-0000-4000-8000-0000000000a3', 'f1840400-0000-4000-8000-0000000000a2', '2027-01-20', true, '2027-01-20 18:00+00'),
  ('f1840400-0000-4000-8000-0000000000b4', 'f1840400-0000-4000-8000-0000000000b3', 'f1840400-0000-4000-8000-0000000000b2', '2027-01-20', true, '2027-01-20 18:00+00'),
  ('f1840400-0000-4000-8000-0000000000b5', 'f1840400-0000-4000-8000-0000000000b3', 'f1840400-0000-4000-8000-0000000000b2', '2027-01-26', true, '2027-01-25 08:00+00');
insert into migration.old_coin_transactions (id, user_id, amount, reason, ref_date) values
  ('f1840400-0000-4000-8000-0000000000a6', 'f1840400-0000-4000-8000-0000000000a2', 30, 'synthetic old award', '2027-01-20'),
  ('f1840400-0000-4000-8000-0000000000b6', 'f1840400-0000-4000-8000-0000000000b2', 30, 'synthetic old award', '2027-01-20');

-- Every export loads the old app's streaks (MG-02); both had none running on 25 Jan.
insert into migration.old_streaks (user_id, streak_days, as_of) values
  ('f1840400-0000-4000-8000-0000000000a2', 0, '2027-01-24'), ('f1840400-0000-4000-8000-0000000000b2', 0, '2027-01-24');

create function pg_temp.as_user(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.wmt() returns uuid language sql as $$ select id from public.spaces where slug = 'wmt' $$;
create function pg_temp.req(p_user text) returns public.move_requests language sql as $$
  select * from public.move_requests where user_id = p_user::uuid order by requested_at desc limit 1 $$;
grant execute on all functions in schema pg_temp to authenticated;

-- ---- Authorisation
select ok(has_function_privilege('authenticated', 'public.request_move(uuid)', 'execute')
      and not has_function_privilege('anon', 'public.request_move(uuid)', 'execute')
      and not has_function_privilege('authenticated', 'public.claim_move_requests(integer)', 'execute')
      and not has_function_privilege('service_role', 'migration.move_one(uuid,date)', 'execute')
      and not has_function_privilege('authenticated', 'migration.move_one(uuid,date)', 'execute'),
  'MG-04 auth: a member can only ask; the service key claims; only the operator moves');
select is((select count(*)::int from pg_class c where c.relname in ('move_requests', 'old_app_accounts') and c.relnamespace = 'public'::regnamespace
            and (not c.relrowsecurity or exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polcmd <> 'r'))), 0,
  'MG-04 auth: requests and the read-only flag are read-only to members (row security)');

-- ---- The flag: off by default, so the tap is refused until Muheez starts moves.
select case when current_setting('wmt.live_on') = 'true' then skip('mg04_move_me: move_me has been switched on since it was made', 1) else
  is(public.feature_enabled('move_me', pg_temp.wmt()), false, 'MG-04: move_me is off by default') end;
update public.platform_flags set enabled = false where key = 'move_me';
select pg_temp.as_user('f1840400-0000-4000-8000-0000000000a1');
select throws_ok(format('select public.request_move(%L)', pg_temp.wmt()), 'P0001', 'not_open', 'MG-04: while it''s off, a tap is refused (not_open)');
reset role;
select is((select count(*)::int from public.move_requests where user_id::text like 'f1840400-%'), 0, 'MG-04: and nothing is queued');
-- Starting the moves turns the platform switch on (a platform row that is off pauses the flag everywhere, F19-R5).
update public.platform_flags set enabled = true, reason = 'MG-04 test: moves started' where key = 'move_me';

-- ---- The taps
select pg_temp.as_user('f1840400-0000-4000-8000-0000000000a1');
select is(public.request_move(pg_temp.wmt()) ->> 'status', 'queued', 'MG-04: A taps "Move me"; one request is queued');
select is(public.request_move(pg_temp.wmt()) ->> 'request_id', (pg_temp.req('f1840400-0000-4000-8000-0000000000a1')).id::text,
  'MG-04 repeats: tapping again returns the same request');
select is((select count(*)::int from public.move_requests), 1, 'MG-04: she sees only her own request');
reset role;
select pg_temp.as_user('f1840400-0000-4000-8000-0000000000b1'); select public.request_move(pg_temp.wmt()); reset role;
select pg_temp.as_user('f1840400-0000-4000-8000-0000000000c1'); select public.request_move(pg_temp.wmt()); reset role;
select is((select count(*)::int from public.audit_log where action = 'migration.move_requested' and target_table = 'move_requests'
            and target_id in (select id from public.move_requests where user_id::text like 'f1840400-%')), 3, 'MG-04 audit: each request is audited once');

-- ---- The mover: claim, then one member at a time
create temp table mg04_claimed as select public.claim_move_requests(5) id;
select is((select count(*)::int from mg04_claimed), 3, 'MG-04: the mover claims the three requests');
select is((select count(*)::int from public.claim_move_requests(5)), 0, 'MG-04 repeats: claiming again right away gets none');

select is(migration.move_one((pg_temp.req('f1840400-0000-4000-8000-0000000000a1')).id, '2027-01-25') ->> 'status', 'moved', 'MG-04: A''s totals match, so she is moved');
select is((select source || ' since ' || to_char(read_only_at, 'YYYY') from public.old_app_accounts where user_id = 'f1840400-0000-4000-8000-0000000000a1'),
  'move_me since ' || to_char(now(), 'YYYY'), 'MG-04: her old account is marked read-only, on the v2 side');
select is((select coins from public.member_stats where user_id = 'f1840400-0000-4000-8000-0000000000a1' and space_id = pg_temp.wmt()), 30,
  'MG-04: her 30 old coins came with her');
select is(migration.move_one((pg_temp.req('f1840400-0000-4000-8000-0000000000a1')).id, '2027-01-25') ->> 'status', 'moved',
  'MG-04 repeats: moving her again does nothing (the request is closed)');

select is(migration.move_one((pg_temp.req('f1840400-0000-4000-8000-0000000000b1')).id, '2027-01-26') ->> 'status', 'kept_on_old_app',
  'MG-04: B''s totals don''t match, so she stays on the old app');
select is(array_to_string((pg_temp.req('f1840400-0000-4000-8000-0000000000b1')).failed_checks, ','), 'check-ins unexplained',
  'MG-04: her request names the check that failed (no data)');
select is((select count(*)::int from migration.id_map where old_table = 'users' and old_id = 'f1840400-0000-4000-8000-0000000000b2')
          + (select count(*)::int from public.coin_ledger where user_id = 'f1840400-0000-4000-8000-0000000000b1')
          + (select count(*)::int from public.old_app_accounts where user_id = 'f1840400-0000-4000-8000-0000000000b1'), 0,
  'MG-04: nothing of hers moved: no id map, no coins, no read-only flag');

select is(migration.move_one((pg_temp.req('f1840400-0000-4000-8000-0000000000c1')).id, '2027-01-25') ->> 'status', 'no_old_account',
  'MG-04: C has no old-app account; nothing to move');

-- ---- Afterwards
select pg_temp.as_user('f1840400-0000-4000-8000-0000000000a1');
select is(public.request_move(pg_temp.wmt()) ->> 'status', 'moved', 'MG-04: A tapping again is told she has moved');
reset role;
select is((select string_agg(action, ',' order by action) from public.audit_log where target_table = 'move_requests'
            and action <> 'migration.move_requested' and target_id in (select id from public.move_requests where user_id::text like 'f1840400-%')),
  'migration.kept_on_old_app,migration.moved,migration.no_old_account', 'MG-04 audit: each outcome is audited once');
select is((select count(*)::int from migration.compare_totals(array['f1840400-0000-4000-8000-0000000000a2'::uuid]) t where t.gated and not t.ok), 0,
  'MG-04 reconstruction: MG-02''s totals check for A still matches after the move');

select * from finish();
rollback;
