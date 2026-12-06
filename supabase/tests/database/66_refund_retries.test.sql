-- PAY-03/PAY-08 (audit, 6 Dec): a refund or lost dispute that didn't finish is retried like a charge.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(2);

insert into public.webhook_events (event, event_key, signature_ok, payload, result, attempts, retry_after) values
  ('refund.processed', 'refund.processed:r66-1', true, '{}', 'not_reversed', 1, now() - interval '1 minute'),
  ('charge.dispute.resolve', 'charge.dispute.resolve:r66-2', true, '{}', 'verify_failed', 1, now() - interval '1 minute'),
  ('refund.processed', 'refund.processed:r66-3', true, '{}', 'applied', 1, now() - interval '1 minute'),
  ('charge.dispute.create', 'charge.dispute.create:r66-4', true, '{}', 'verify_failed', 1, now() - interval '1 minute');

select results_eq($$ select event_key from public.due_webhook_retries(100) where event_key like '%:r66-%' order by event_key $$,
  $$ values ('charge.dispute.resolve:r66-2'::text), ('refund.processed:r66-1'::text) $$,
  'an unfinished refund and a lost dispute are retried; a finished one and other events are not');
select is((select count(*)::int from public.due_webhook_retries(100) where event_key like '%:r66-%'), 0,
  'and not again until their next retry time');

select * from finish();
rollback;
