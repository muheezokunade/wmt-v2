-- AP-08 (#297): the pending-payment sweep is a durable, fair claim: oldest first, a lease so
-- overlapping runs get different payments, and claimable again once the lease runs out.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(12);

select ok(to_regprocedure('public.claim_pending_payments(integer)') is not null, 'AP-08: claim_pending_payments exists');
select ok(coalesce(to_regprocedure('public.claim_pending_payments(integer)') is not null
             and not has_function_privilege('anon', 'public.claim_pending_payments(integer)', 'execute')
             and not has_function_privilege('authenticated', 'public.claim_pending_payments(integer)', 'execute')
             and has_function_privilege('service_role', 'public.claim_pending_payments(integer)', 'execute'), false),
  'AP-08: only the service role (the Worker) can claim');

insert into auth.users (id, email) values ('a0897000-0000-4000-8000-0000000000e1', 'ap08-claim@example.test');
insert into public.spaces (id, slug, name) values ('a0897000-0000-4000-8000-0000000000a1', 'ap08-claim', 'Claim');
insert into public.space_settings (space_id) values ('a0897000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id) values ('a0897000-0000-4000-8000-0000000000a1', 'a0897000-0000-4000-8000-0000000000e1');
-- The rules clock in a quiet past moment, so nothing else in the database is in the window.
select set_config('wmt.test_now', '2025-02-01 12:00+00', true);
insert into public.payments (space_id, user_id, reference, amount_kobo, currency, kind, status, created_at)
select 'a0897000-0000-4000-8000-0000000000a1', 'a0897000-0000-4000-8000-0000000000e1', ref, 500000, 'NGN', 'membership', st::public.payment_status, at::timestamptz
  from (values ('ap08c_29', 'pending', '2025-02-01 11:31+00'), ('ap08c_20', 'pending', '2025-02-01 11:40+00'),
               ('ap08c_10', 'pending', '2025-02-01 11:50+00'), ('ap08c_05', 'pending', '2025-02-01 11:55+00'),
               ('ap08c_01', 'pending', '2025-02-01 11:59+00'), ('ap08c_45', 'pending', '2025-02-01 11:15+00'),
               ('ap08c_failed', 'failed', '2025-02-01 11:45+00')) v(ref, st, at);

-- plpgsql, so the test still runs (and fails each check) on a database without the function.
create function pg_temp.claim(p_limit integer) returns setof text language plpgsql as $$
begin
  return query select c.reference from public.claim_pending_payments(p_limit) c;
exception when undefined_function then
  return;
end $$;

select results_eq($$ select pg_temp.claim(2) $$, $$ values ('ap08c_29'::text), ('ap08c_20') $$,
  'AP-08: the oldest eligible payments first (not one just started, one past 30 minutes, or a failed one)');
select results_eq($$ select pg_temp.claim(2) $$, $$ values ('ap08c_10'::text), ('ap08c_05') $$,
  'AP-08: an overlapping run gets the next payments, never the ones already leased');
select is((select count(*)::int from pg_temp.claim(20)), 0, 'AP-08: with every eligible payment leased, nothing is handed out twice');

select is((select count(*)::int from private.payment_sweep_leases l join public.payments p on p.id = l.payment_id
            where p.reference like 'ap08c_%' and l.lease_until > now() and l.lease_until <= now() + interval '2 minutes'), 4,
  'AP-08: each payment handed out has a 2-minute lease');

-- The run that held ap08c_29 died: its lease runs out, and the next run takes it again.
update private.payment_sweep_leases set lease_until = now() - interval '1 second'
 where payment_id = (select id from public.payments where reference = 'ap08c_29');
select results_eq($$ select c.reference, c.attempts from public.claim_pending_payments(20) c $$,
  $$ values ('ap08c_29'::text, 2) $$, 'AP-08: once a lease runs out the payment is claimable again, and its attempts count up');

-- A payment that's no longer pending is never handed out, lease or not.
update private.payment_sweep_leases set lease_until = now() - interval '1 second';
update public.payments set status = 'abandoned' where reference in ('ap08c_29', 'ap08c_20');
select results_eq($$ select pg_temp.claim(20) $$, $$ values ('ap08c_10'::text), ('ap08c_05') $$,
  'AP-08: a payment that''s no longer pending is never claimed');

select ok(coalesce(to_regprocedure('public.pending_payments_to_verify(integer)') is not null, false),
  'AP-08: the old read stays, for the Worker that is live during the rollout');
select ok(coalesce(to_regclass('private.payment_sweep_leases') is not null
             and not has_table_privilege('authenticated', 'private.payment_sweep_leases', 'select'), false),
  'AP-08: members can''t read the leases');

-- The sweep queue's age (#355, payment_queue_age) uses the claim's condition: a leased payment isn't waiting.
create function pg_temp.sweep_age() returns integer language plpgsql as $$
begin
  return public.payment_queue_age('sweep');
exception when undefined_function or undefined_table then
  return -1;
end $$;
select is(pg_temp.sweep_age(), null::integer, 'AP-08: with every eligible payment leased, the sweep queue has no wait');
update private.payment_sweep_leases set lease_until = now() - interval '1 second'
 where payment_id = (select id from public.payments where reference = 'ap08c_05');
select is(pg_temp.sweep_age(), 300, 'AP-08: once its lease runs out, the payment''s wait counts again (5 minutes)');

select * from finish();
rollback;
