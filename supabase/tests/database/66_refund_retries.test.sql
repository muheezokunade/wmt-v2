-- PAY-03/PAY-08 (audit, 6 Dec): a refund or lost dispute that didn't finish is retried like a charge.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(2);

-- Due long ago, so they come first even when the database already holds other due events (the staging dry run).

insert into public.webhook_events (event, event_key, signature_ok, payload, result, attempts, retry_after) values
  ('refund.processed', 'refund.processed:r66-1', true, '{}', 'not_reversed', 1, '2000-01-01 00:00+00'),
  ('charge.dispute.resolve', 'charge.dispute.resolve:r66-2', true, '{}', 'verify_failed', 1, '2000-01-01 00:00+00'),
  ('refund.processed', 'refund.processed:r66-3', true, '{}', 'applied', 1, '2000-01-01 00:00+00'),
  ('charge.dispute.create', 'charge.dispute.create:r66-4', true, '{}', 'verify_failed', 1, '2000-01-01 00:00+00');

create temp table mine as select id, event_key from public.webhook_events where event_key like '%:r66-%';
select results_eq($$ select m.event_key from public.due_webhook_retries(100) d join mine m using (id) order by 1 $$,
  $$ values ('charge.dispute.resolve:r66-2'::text), ('refund.processed:r66-1'::text) $$,
  'an unfinished refund and a lost dispute are retried; a finished one and other events are not');
select is((select count(*)::int from public.due_webhook_retries(100) d join mine m using (id)), 0,
  'and not again until their next retry time');

select * from finish();
rollback;
