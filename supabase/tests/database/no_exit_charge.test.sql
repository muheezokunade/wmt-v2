-- NO-EXIT-CHARGE (Muheez, 22 Dec). Done when: leaving costs nothing on a 1, 3, 6 or 12-month plan, on trial, paid during
-- the trial and under notice; access, card renewals and unpaid renewals work as before; and a charge recorded before
-- today is untouched and can still be settled. Synthetic data; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(29);

create function pg_temp.sp() returns uuid language sql as $$ select 'e1170000-0000-4000-8000-000000000001'::uuid $$;
create function pg_temp.u(n int) returns uuid language sql as $$ select ('e1170000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

insert into auth.users (id, email) select pg_temp.u(n), 'no-exit-' || n || '@example.test' from generate_series(1, 10) n;
insert into public.spaces (id, slug, name) values (pg_temp.sp(), 'no-exit-charge', 'No exit charge');
insert into public.space_settings (space_id) values (pg_temp.sp());
insert into public.memberships (space_id, user_id, role) select pg_temp.sp(), pg_temp.u(n), case when n = 10 then 'owner' else 'member' end::public.space_role from generate_series(1, 10) n;
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days, interval_months)
select ('e1170000-0000-4000-8000-0000000001' || lpad(m::text, 2, '0'))::uuid, pg_temp.sp(), m || ' months', 500000 * m, 10, m from unnest(array[1, 3, 6, 12]) m;

-- 1 to 4: paid, on 1, 3, 6 and 12 months. 5: on trial. 6: paid during the trial. 7: under notice, not paid yet.
-- 8: past due. 9: left before today and owes.
insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at, current_period_start, current_period_end, next_charge_at, free_until, under_notice)
select pg_temp.sp(), pg_temp.u(n), ('e1170000-0000-4000-8000-0000000001' || lpad(m::text, 2, '0'))::uuid, st::public.subscription_status, tr, cs, ce, ce, fr, un
  from (values
    (1, 1, 'active', null::timestamptz, '2027-02-10 10:00+00'::timestamptz, '2027-03-10 10:00+00'::timestamptz, null::timestamptz, false),
    (2, 3, 'active', null, '2027-02-10 10:00+00', '2027-05-10 10:00+00', null, false),
    (3, 6, 'active', null, '2027-02-10 10:00+00', '2027-08-10 10:00+00', null, false),
    (4, 12, 'active', null, '2027-02-10 10:00+00', '2028-02-10 10:00+00', null, false),
    (5, 1, 'trialing', '2027-03-05 10:00+00', null, null, null, false),
    (6, 1, 'active', null, '2027-03-05 10:00+00', '2027-04-05 10:00+00', '2027-03-05 10:00+00', false),
    (7, 1, 'trialing', '2027-03-20 10:00+00', null, null, null, true),
    (8, 1, 'past_due', null, '2027-01-28 10:00+00', '2027-02-28 10:00+00', null, false),
    (9, 1, 'cancelled', null, '2027-02-20 10:00+00', '2027-03-20 10:00+00', null, false)) x(n, m, st, tr, cs, ce, fr, un);
insert into public.membership_exits (space_id, user_id, subscription_id, cancelled_at, access_until, in_trial, days_remaining, amount_kobo, voice_notes)
select pg_temp.sp(), pg_temp.u(9), id, '2027-02-26 10:00+00', '2027-03-20 10:00+00', false, 22, 11000000, 22 from public.subscriptions where user_id = pg_temp.u(9);
create temp table old_charge as select * from public.membership_exits where user_id = pg_temp.u(9);
grant select on old_charge to authenticated;

select set_config('wmt.test_now', '2027-03-01 09:00+00', true);

-- What each is shown, and what cancelling records: nothing owed, access to the same date as before.
create temp table kinds (n int, what text, until timestamptz);
insert into kinds values (1, 'monthly', '2027-03-10 10:00+00'), (2, '3 months', '2027-05-10 10:00+00'), (3, '6 months', '2027-08-10 10:00+00'),
  (4, '12 months', '2028-02-10 10:00+00'), (5, 'on trial', '2027-03-05 10:00+00'), (6, 'paid during the trial', '2027-04-05 10:00+00'),
  (7, 'under notice', '2027-03-20 10:00+00');
grant select on kinds to authenticated;
create temp table shown (n int, q jsonb);
create temp table done (n int, q jsonb);
grant insert, select on shown, done to authenticated;
do $$
begin
  for i in 1..7 loop
    perform pg_temp.act_as(pg_temp.u(i));
    insert into shown select i, public.membership_exit_quote('e1170000-0000-4000-8000-000000000001');
    begin insert into done select i, public.cancel_membership('e1170000-0000-4000-8000-000000000001', 0);
    exception when raise_exception then null; end;
    reset role;
  end loop;
end $$;
select is((select (q ->> 'amount_kobo') || '/' || (q ->> 'fee_kobo') || '/' || (q ->> 'voice_notes') || '/' || ((q ->> 'access_until')::timestamptz = k.until)
             from shown where shown.n = k.n), '0/0/0/true', k.what || ': shown nothing to pay, no voice notes, and access to the same date') from kinds k order by k.n;
select is((select e.amount_kobo || '/' || e.voice_notes || '/' || (e.access_until = k.until) from public.membership_exits e where e.user_id = pg_temp.u(k.n)),
  '0/0/true', k.what || ': cancelling records nothing owed') from kinds k order by k.n;
select is((select status || '/' || cancel_at_period_end || '/' || coalesce(next_charge_at::text, 'no more payments') from public.subscriptions where user_id = pg_temp.u(k.n)),
  'cancelled/true/no more payments', k.what || ': the card isn''t charged again') from kinds k order by k.n;
select is((select count(*)::int from public.payments where space_id = pg_temp.sp()), 0, 'no payment and no refund is made by itself');

-- An unpaid renewal still comes first; an amount other than 0 is refused.
select pg_temp.act_as(pg_temp.u(8));
select throws_ok($$ select public.cancel_membership(pg_temp.sp(), 0) $$, 'P0001', 'not_cancellable', 'past due: the unpaid renewal still comes first');
reset role;

-- Access ends when it did before.
select set_config('wmt.test_now', '2027-03-10 09:59+00', true);
select private.end_cancelled_memberships();
select is((select status from public.memberships where user_id = pg_temp.u(1)), 'active', 'monthly: still a member a minute before the paid month ends');
select set_config('wmt.test_now', '2027-03-10 10:01+00', true);
select private.end_cancelled_memberships();
select is((select status from public.memberships where user_id = pg_temp.u(1)), 'left', 'and has left a minute after');

-- The charge recorded before today.
select results_eq('select * from public.membership_exits where user_id = pg_temp.u(9)', 'select * from old_charge', 'an old charge is exactly as it was');
select pg_temp.act_as(pg_temp.u(10));
select is((select (x ->> 'amount')::bigint || '/' || (x ->> 'voice_notes') from jsonb_array_elements(public.admin_payment_overview(pg_temp.sp()) -> 'exits') x
            where (x ->> 'user')::uuid = pg_temp.u(9)), '11000000/22', 'admins still see it');
select lives_ok($$ select public.admin_settle_membership_exit(pg_temp.sp(), (select id from old_charge), 'waived', 'Made up') $$, 'and the owner can still settle it');
reset role;
select ok(not has_function_privilege('authenticated', 'private.exit_quote(uuid, uuid)', 'execute') and not has_function_privilege('anon', 'private.exit_quote(uuid, uuid)', 'execute'),
  'exit_quote still can''t be called from outside');

select * from finish();
rollback;
