-- REACTIVATE-FEE (Reviewer, #830 26 Dec 07:12). Synthetic people in their own group: owner O; X came over from the old
-- app switched off (as REST-MOVE leaves someone: in the move's map, deactivated, no membership); Y also came over, but
-- still has a membership running; Z never was in the old app. Each is reactivated; only X gets a membership, due on her
-- first counted day (tomorrow, Lagos midnight), with nothing charged. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(9);

create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('fee00000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid $$;
create function pg_temp.act_as(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.running(p text) returns bigint language sql as $$
  select count(*) from public.subscriptions where user_id = pg_temp.u(p) and status not in ('cancelled', 'ended') $$;

select set_config('wmt.test_now', '2027-01-04 10:00+00', true);   -- Monday 4 January, 11:00 Lagos
insert into auth.users (id, email) select pg_temp.u('e' || n), 'fee-' || n || '@example.test' from generate_series(0, 3) n;
update public.profiles set time_zone = 'Africa/Lagos', gender = 'sister' where id::text like 'fee00000-%';
insert into public.spaces (id, slug, name) values (pg_temp.u('a0'), 'reactivate-fee', 'Reactivate fee');
insert into public.member_plans (space_id, name, amount_kobo, interval_months) values (pg_temp.u('a0'), 'Monthly', 500000, 1);
insert into public.memberships (space_id, user_id, role, status)
select pg_temp.u('a0'), pg_temp.u('e' || n), (case when n = 0 then 'owner' else 'member' end)::public.space_role, case when n = 0 then 'active' else 'deactivated' end
  from generate_series(0, 3) n;
-- X (e1) and Y (e2) came over from the old app; Y still has a membership.
insert into migration.id_map (old_table, old_id, new_id) values ('users', 'fee-old-1', pg_temp.u('e1')), ('users', 'fee-old-2', pg_temp.u('e2'));
insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
select pg_temp.u('5b2'), pg_temp.u('a0'), pg_temp.u('e2'), id, 'paused', '2026-12-20', '2027-01-20', '2027-01-20' from public.member_plans where space_id = pg_temp.u('a0');
insert into public.member_deactivations (space_id, user_id, reason, deactivated_at, from_day, subscription_id, subscription_status) values
  (pg_temp.u('a0'), pg_temp.u('e1'), 'Came over from the old app, switched off', '2027-01-02 10:00+00', '2027-01-02', null, null),
  (pg_temp.u('a0'), pg_temp.u('e2'), 'Came over from the old app, switched off', '2027-01-02 10:00+00', '2027-01-02', pg_temp.u('5b2'), 'active'),
  (pg_temp.u('a0'), pg_temp.u('e3'), 'Asked for a break for two weeks.', '2027-01-02 10:00+00', '2027-01-02', null, null);

select pg_temp.act_as('e0');
select lives_ok($$ select public.reactivate_member(pg_temp.u('a0'), pg_temp.u('e1')) $$, 'the owner reactivates X, who came over from the old app');
reset role;
select is(pg_temp.running('e1'), 1::bigint, 'X has one membership now');
select results_eq($$ select status::text, next_charge_at, current_period_end, payment_method_id is null from public.subscriptions where user_id = pg_temp.u('e1') $$,
  $$ values ('active', '2027-01-05 00:00 Africa/Lagos'::timestamptz, '2027-01-05 00:00 Africa/Lagos'::timestamptz, true) $$,
  'due on her first counted day (tomorrow), Lagos midnight, with no card');
select is((select count(*) from public.payments where user_id = pg_temp.u('e1')), 0::bigint, 'and nothing was paid or charged for it');
select is((select status from public.memberships where user_id = pg_temp.u('e1')), 'active', 'X is active again');

select pg_temp.act_as('e0');
select lives_ok($$ select public.reactivate_member(pg_temp.u('a0'), pg_temp.u('e2')); select public.reactivate_member(pg_temp.u('a0'), pg_temp.u('e3')) $$,
  'the owner reactivates Y (old app, membership running) and Z (never in the old app)');
reset role;
select is((select count(*) from public.subscriptions where user_id = pg_temp.u('e2')), 1::bigint, 'Y keeps her own membership and gets no second one');
select is((select count(*) from public.subscriptions where user_id = pg_temp.u('e3')), 0::bigint, 'Z, never in the old app, is reactivated as before: no membership made');

-- When it falls due: no card, so the renew link and the usual five days to pay, as for any membership without one.
select set_config('wmt.test_now', '2027-01-05 01:00+00', true);
select public.claim_renewals(50);
select results_eq($$ select status::text, grace_ends_at from public.subscriptions where user_id = pg_temp.u('e1') $$,
  $$ values ('past_due', '2027-01-10 00:00 Africa/Lagos'::timestamptz) $$,
  'on the day it falls due, five days to pay, as for any membership with no card');

select * from finish();
rollback;
