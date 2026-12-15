-- AP-08 (#296): payment_queue_age reports how long the oldest due item of each payments job has waited.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(9);

select ok(to_regprocedure('public.payment_queue_age(text)') is not null, 'AP-08: payment_queue_age exists');
select ok(coalesce(to_regprocedure('public.payment_queue_age(text)') is not null
             and not has_function_privilege('anon', 'public.payment_queue_age(text)', 'execute')
             and not has_function_privilege('authenticated', 'public.payment_queue_age(text)', 'execute')
             and has_function_privilege('service_role', 'public.payment_queue_age(text)', 'execute'), false),
  'AP-08: only the service role (the Worker) can call it');

insert into auth.users (id, email) values ('a0800000-0000-4000-8000-0000000000e1', 'ap08@example.test');
insert into public.spaces (id, slug, name) values ('a0800000-0000-4000-8000-0000000000a1', 'ap08-age', 'Age');
insert into public.space_settings (space_id) values ('a0800000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id) values ('a0800000-0000-4000-8000-0000000000a1', 'a0800000-0000-4000-8000-0000000000e1');
insert into public.member_plans (id, space_id, name, amount_kobo) values
  ('a0800000-0000-4000-8000-0000000000b1', 'a0800000-0000-4000-8000-0000000000a1', 'Monthly', 500000);

-- The rules clock in a quiet past moment, so nothing else in the database is due then.
select set_config('wmt.test_now', '2025-01-01 12:00+00', true);
-- plpgsql, so the test still runs (and fails each check) on a database without the function.
create function pg_temp.age(p_job text) returns integer language plpgsql as $$
begin
  return public.payment_queue_age(p_job);
exception when undefined_function then
  return -1;
end $$;

select is(pg_temp.age('sweep'), null, 'AP-08: nothing due, no age');

insert into public.payments (space_id, user_id, reference, amount_kobo, currency, kind, status, created_at)
select 'a0800000-0000-4000-8000-0000000000a1', 'a0800000-0000-4000-8000-0000000000e1', ref, 500000, 'NGN', 'membership', st::public.payment_status, at::timestamptz
  from (values ('ap08_just_now', 'pending', '2025-01-01 11:59+00'), ('ap08_ten_min', 'pending', '2025-01-01 11:50+00'),
               ('ap08_hour_ago', 'pending', '2025-01-01 11:00+00'), ('ap08_failed', 'failed', '2025-01-01 11:40+00')) v(ref, st, at);
select is(pg_temp.age('sweep'), 600, 'AP-08: sweep, the oldest payment the sweep would verify (10 minutes), not one outside its window');

insert into public.subscriptions (id, space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at) values
  ('a0800000-0000-4000-8000-0000000000f1', 'a0800000-0000-4000-8000-0000000000a1', 'a0800000-0000-4000-8000-0000000000e1',
   'a0800000-0000-4000-8000-0000000000b1', 'active', '2024-12-01 09:00+00', '2025-01-01 09:00+00', '2025-01-01 09:00+00');
-- ap08_ten_min is a pending membership payment that isn't ours (no wmt_r): it holds the renewal for an hour.
select is(pg_temp.age('renewals'), null, 'AP-08: renewals, one held back by a recent payment is not counted, as in claim_renewals');
select set_config('wmt.test_now', '2025-01-01 13:00+00', true);
select is(pg_temp.age('renewals'), 14400, 'AP-08: renewals, the oldest due renewal (4 hours)');

select is(pg_temp.age('retries'), null, 'AP-08: retries, nothing due');
insert into public.webhook_events (event, event_key, signature_ok, payload, result, attempts, retry_after) values
  ('charge.success', 'charge.success:ap08-1', true, '{}', 'verify_failed', 1, now() - interval '10 minutes'),
  ('charge.success', 'charge.success:ap08-2', true, '{}', 'applied', 1, now() - interval '1 hour'),
  ('charge.success', 'charge.success:ap08-3', true, '{}', 'verify_failed', 5, now() - interval '1 hour');
select is(pg_temp.age('retries'), 600, 'AP-08: retries, the oldest event due a retry (not a final one, not one out of attempts)');

select throws_ok($$ select public.payment_queue_age('everything') $$, '22023', 'unknown_job', 'AP-08: an unknown job is refused');

select * from finish();
rollback;
