-- REACTIVATE-FEE (Reviewer, #830 26 Dec 07:12 and 07:56). Synthetic people in their own group, all reactivated on Monday
-- 4 January. X and V came over from the old app switched off, as REST-MOVE leaves someone: in the move's map, deactivated,
-- no membership, rules first waiting. X doesn't open the app for a week: nothing missed, nothing owed, no fee. V accepts
-- the rules on day 3 (Wednesday 6): day 4 counts, and her membership falls due on day 4. W came over the same way but
-- with no rules waiting: due tomorrow. Y came over with a membership running; Z never was in the old app. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(29);

create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('fee00000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid $$;
create function pg_temp.act_as(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.running(p text) returns bigint language sql as $$
  select count(*) from public.subscriptions where user_id = pg_temp.u(p) and status not in ('cancelled', 'ended') $$;

select set_config('wmt.test_now', '2027-01-04 10:00+00', true);   -- Monday 4 January, 11:00 Lagos
insert into auth.users (id, email) select pg_temp.u('e' || n), 'fee-' || n || '@example.test' from generate_series(0, 9) n;
update public.profiles set time_zone = 'Africa/Lagos', gender = 'sister' where id::text like 'fee00000-%';
insert into public.spaces (id, slug, name) values (pg_temp.u('a0'), 'reactivate-fee', 'Reactivate fee');
insert into public.member_plans (space_id, name, amount_kobo, interval_months) values (pg_temp.u('a0'), 'Monthly', 500000, 1);
insert into public.memberships (space_id, user_id, role, status)
select pg_temp.u('a0'), pg_temp.u('e' || n), (case when n = 0 then 'owner' else 'member' end)::public.space_role, case when n = 0 then 'active' else 'deactivated' end
  from generate_series(0, 9) n;
-- X (e1), Y (e2), V (e4) and W (e5) came over from the old app; Y still has a membership.
insert into migration.id_map (old_table, old_id, new_id) values ('users', 'fee-old-1', pg_temp.u('e1')), ('users', 'fee-old-2', pg_temp.u('e2')),
  ('users', 'fee-old-4', pg_temp.u('e4')), ('users', 'fee-old-5', pg_temp.u('e5')),
  ('users', 'fee-old-6', pg_temp.u('e6')), ('users', 'fee-old-7', pg_temp.u('e7')), ('users', 'fee-old-8', pg_temp.u('e8')), ('users', 'fee-old-9', pg_temp.u('e9'));
-- E (e6, no rules waiting) and R (e7, rules waiting) are brought back on Tuesday 29 December. F (e8, rules waiting) and
-- G (e9, none waiting) came over the same way, but the owner has made them free.
insert into private.fee_free (space_id, user_id, since, reason) values (pg_temp.u('a0'), pg_temp.u('e8'), '2027-01-02', 'Made free by the owner'), (pg_temp.u('a0'), pg_temp.u('e9'), '2027-01-02', 'Made free by the owner');
-- Rules first from the move day (REST-MOVE, #896), for X and V.
insert into private.rules_first (space_id, user_id, since) values (pg_temp.u('a0'), pg_temp.u('e1'), '2027-01-02'), (pg_temp.u('a0'), pg_temp.u('e4'), '2027-01-02'),
  (pg_temp.u('a0'), pg_temp.u('e7'), '2026-12-27'), (pg_temp.u('a0'), pg_temp.u('e8'), '2027-01-02');
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
select pg_temp.u('5b2'), pg_temp.u('a0'), pg_temp.u('e2'), id, 'paused', '2026-12-20', '2027-01-20', '2027-01-20' from public.member_plans where space_id = pg_temp.u('a0');
insert into public.member_deactivations (space_id, user_id, reason, deactivated_at, from_day, subscription_id, subscription_status) values
  (pg_temp.u('a0'), pg_temp.u('e1'), 'Came over from the old app, switched off', '2027-01-02 10:00+00', '2027-01-02', null, null),
  (pg_temp.u('a0'), pg_temp.u('e2'), 'Came over from the old app, switched off', '2027-01-02 10:00+00', '2027-01-02', pg_temp.u('5b2'), 'active'),
  (pg_temp.u('a0'), pg_temp.u('e3'), 'Asked for a break for two weeks.', '2027-01-02 10:00+00', '2027-01-02', null, null),
  (pg_temp.u('a0'), pg_temp.u('e4'), 'Came over from the old app, switched off', '2027-01-02 10:00+00', '2027-01-02', null, null),
  (pg_temp.u('a0'), pg_temp.u('e5'), 'Came over from the old app, switched off', '2027-01-02 10:00+00', '2027-01-02', null, null),
  (pg_temp.u('a0'), pg_temp.u('e6'), 'Came over from the old app, switched off', '2026-12-27 10:00+00', '2026-12-27', null, null),
  (pg_temp.u('a0'), pg_temp.u('e7'), 'Came over from the old app, switched off', '2026-12-27 10:00+00', '2026-12-27', null, null),
  (pg_temp.u('a0'), pg_temp.u('e8'), 'Came over from the old app, switched off', '2027-01-02 10:00+00', '2027-01-02', null, null),
  (pg_temp.u('a0'), pg_temp.u('e9'), 'Came over from the old app, switched off', '2027-01-02 10:00+00', '2027-01-02', null, null);

create function pg_temp.close_on(p_day text) returns void language plpgsql as $$
begin
  perform set_config('wmt.test_now', p_day || ' 08:00+00', true);
  perform private.close_due_days();
end $$;

-- Tuesday 29 December: E and R are brought back, and R accepts the rules the same day. Her days count from Wednesday 30,
-- but nobody's fee falls due before 1 January, so neither does theirs.
select set_config('wmt.test_now', '2026-12-29 10:00+00', true);
select pg_temp.act_as('e0');
select lives_ok($$ select public.reactivate_member(pg_temp.u('a0'), pg_temp.u(p)) from unnest(array['e6', 'e7']) p $$, 'the owner brings E and R back on Tuesday 29 December');
reset role;
insert into public.covenant_acceptances (space_id, user_id, version, accepted_at) values (pg_temp.u('a0'), pg_temp.u('e7'), 'v1', private.rules_now());
select ok(private.counts_on(pg_temp.u('a0'), pg_temp.u('e7'), '2026-12-30') and not private.counts_on(pg_temp.u('a0'), pg_temp.u('e7'), '2026-12-29'),
  'R accepts that day: her days count from Wednesday 30');
select results_eq($$ select u, next_charge_at from (values ('E', pg_temp.u('e6')), ('R', pg_temp.u('e7'))) p (u, id) join public.subscriptions x on x.user_id = p.id order by u $$,
  $$ values ('E', '2027-01-01 00:00 Africa/Lagos'::timestamptz), ('R', '2027-01-01 00:00 Africa/Lagos'::timestamptz) $$,
  'but both fall due on 1 January, not 30 or 31 December');

select set_config('wmt.test_now', '2027-01-04 10:00+00', true);
select pg_temp.act_as('e0');
select lives_ok($$ select public.reactivate_member(pg_temp.u('a0'), pg_temp.u(p)) from unnest(array['e1', 'e2', 'e3', 'e4', 'e5', 'e8', 'e9']) p $$,
  'the owner brings back the other seven on Monday 4 January');
reset role;
select is((select count(*) from public.memberships where space_id = pg_temp.u('a0') and status = 'active'), 10::bigint, 'all nine are active again, with the owner');
select is(pg_temp.running('e9'), 0::bigint, 'G, made free, rules not waiting: no fee at the tap');
select is((select count(*) from public.audit_log where target_id in (pg_temp.u('e8'), pg_temp.u('e9')) and action = 'subscription.not_started_no_fee'), 0::bigint,
  'and none was even tried for her or F (NO-FEE''s guard had nothing to keep out)');
select is(pg_temp.running('e1') + pg_temp.running('e4'), 0::bigint, 'X and V, rules still waiting: no membership yet');
select pg_temp.act_as('e0');
select is(public.rules_waiting(pg_temp.u('a0'), pg_temp.u('e1')), true, 'the owner''s Reactivate sheet can see X''s rules are waiting');
select pg_temp.act_as('e3');
select is(public.rules_waiting(pg_temp.u('a0'), pg_temp.u('e1')), false, 'a member can''t: false for anyone but owners and admins');
reset role;
select is((select body from public.notifications where user_id = pg_temp.u('e1') and title = 'Welcome back'),
  'Your membership is active again. Your days count from the day after you accept the rules.', 'X is not told her days count from tomorrow');
select is((select body from public.notifications where user_id = pg_temp.u('e3') and title = 'Welcome back'),
  'Your membership is active again. Your days count from tomorrow.', 'Z, with no rules waiting, is told as before');
select results_eq($$ select status::text, next_charge_at, payment_method_id is null from public.subscriptions where user_id = pg_temp.u('e5') $$,
  $$ values ('active', '2027-01-05 00:00 Africa/Lagos'::timestamptz, true) $$,
  'W, came over with no rules waiting: due tomorrow, her first counted day, Lagos midnight, with no card');
select is((select count(*) from public.subscriptions where user_id = pg_temp.u('e2')), 1::bigint, 'Y keeps her own membership and gets no second one');
select is((select count(*) from public.subscriptions where user_id = pg_temp.u('e3')), 0::bigint, 'Z, never in the old app, is reactivated as before: no membership made');

-- Tuesday and Wednesday close. Then V accepts the rules on Wednesday 6, day 3.
select pg_temp.close_on('2027-01-05'); select pg_temp.close_on('2027-01-06');
select set_config('wmt.test_now', '2027-01-06 10:00+00', true);
insert into public.covenant_acceptances (space_id, user_id, version, accepted_at) values (pg_temp.u('a0'), pg_temp.u('e4'), 'v1', private.rules_now());
select is((select first_day from private.rules_first where user_id = pg_temp.u('e4')), '2027-01-07'::date, 'V accepts on day 3: Day 1 is day 4, Thursday 7');
select ok(not private.counts_on(pg_temp.u('a0'), pg_temp.u('e4'), '2027-01-06') and private.counts_on(pg_temp.u('a0'), pg_temp.u('e4'), '2027-01-07'),
  'the day she accepts doesn''t count; the next one does');
select results_eq($$ select status::text, next_charge_at, current_period_end, payment_method_id is null from public.subscriptions where user_id = pg_temp.u('e4') $$,
  $$ values ('active', '2027-01-07 00:00 Africa/Lagos'::timestamptz, '2027-01-07 00:00 Africa/Lagos'::timestamptz, true) $$,
  'her membership falls due on day 4, Lagos midnight, with no card');
select is((select count(*) from public.payments where user_id = pg_temp.u('e4')), 0::bigint, 'and nothing was paid or charged for it');
select lives_ok($$ insert into public.covenant_acceptances (space_id, user_id, version, accepted_at) values (pg_temp.u('a0'), pg_temp.u('e4'), 'v2', private.rules_now()) $$,
  'a later version of the rules, accepted again');
select is(pg_temp.running('e4'), 1::bigint, 'makes no second membership');

insert into public.covenant_acceptances (space_id, user_id, version, accepted_at) values (pg_temp.u('a0'), pg_temp.u('e8'), 'v1', private.rules_now());
select is((select first_day from private.rules_first where user_id = pg_temp.u('e8')), '2027-01-07'::date, 'F, made free, accepts too: her days count from Thursday 7');
select is(pg_temp.running('e8'), 0::bigint, 'and no fee falls due for her');
select is((select count(*) from public.audit_log where target_id = pg_temp.u('e8') and action = 'subscription.not_started_no_fee'), 0::bigint,
  'none was even tried');

-- On day 4 it falls due: no card, so the renew link and the usual five days to pay.
select set_config('wmt.test_now', '2027-01-07 01:00+00', true);
select public.claim_renewals(50);
select results_eq($$ select status::text, grace_ends_at from public.subscriptions where user_id = pg_temp.u('e4') $$,
  $$ values ('past_due', '2027-01-12 23:00 Africa/Lagos'::timestamptz) $$,
  'on day 4, five days to pay: until 11pm on the fifth day (FEE-DEADLINE)');

-- X never opens the app: the week to Monday 11 closes.
select pg_temp.close_on(d::date::text) from generate_series(timestamp '2027-01-07', timestamp '2027-01-12', interval '1 day') d;
select is((select count(*) from public.day_results where user_id = pg_temp.u('e1') and day > '2027-01-02' and status = 'missed'), 0::bigint,
  'X, a week unopened: no day missed');
select is((select count(*) from public.miss_items where pg_temp.u('e1') in (owner_id, member_id)), 0::bigint, 'nothing owed for it');
select is(pg_temp.running('e1'), 0::bigint, 'no fee');
select is((select count(*) from private.rules_first where user_id = pg_temp.u('e1') and first_day is null), 1::bigint, 'and the rules still wait for her');

select * from finish();
rollback;
