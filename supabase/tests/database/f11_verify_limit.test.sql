-- F-11 (#264): payment verify on return (POST /v1/payments/verify) asks Paystack on every call. On
-- main nothing limits it per member. The payments Worker now counts each call with
-- payment_verify_hit, which refuses past private.rate_limit_rules' payment_verify_member with
-- SQLSTATE PT429 (HTTP 429). Synthetic ids only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(6);

select results_eq(
  $$ select max_hits, period_seconds from private.rate_limit_rules where name = 'payment_verify_member' $$,
  $$ values (20, 3600) $$,
  'F-11: payment verifies are limited to 20 an hour per member, kept in private.rate_limit_rules');

select ok(
  coalesce(not has_function_privilege('authenticated', to_regprocedure('public.payment_verify_hit(uuid)'), 'execute')
       and not has_function_privilege('anon', to_regprocedure('public.payment_verify_hit(uuid)'), 'execute'), false),
  'F-11: only the payments Worker (service role) can count a verify, not members or anon');

set local role service_role;
select lives_ok(
  $$ select public.payment_verify_hit('f1130000-0000-4000-8000-0000000000a1') from generate_series(1, 20) $$,
  'F-11: a member can verify 20 times in an hour');
select throws_ok(
  $$ select public.payment_verify_hit('f1130000-0000-4000-8000-0000000000a1') $$,
  'PT429', 'slow_down', 'F-11: the 21st verify in the hour is refused with 429');
select lives_ok(
  $$ select public.payment_verify_hit('f1130000-0000-4000-8000-0000000000a2') $$,
  'F-11: another member is not held back by the first');
select throws_ok(
  $$ select public.payment_verify_hit(null) $$,
  '22004', 'user_needed', 'F-11: a verify must name the member');

select * from finish();
rollback;
