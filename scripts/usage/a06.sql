-- Aggregate only. Never return members, event contents, identifiers or audit records.
begin read only;
set local statement_timeout = '10s';
select json_build_object(
  'bytes', pg_database_size(current_database()),
  'notifications', (select count(*) from public.notifications
    where created_at < now() - interval '30 days' and email_status <> 'queued' and push_status not in ('queued','sending')),
  'payloads', (select count(*) from public.webhook_events
    where processed_at < now() - interval '90 days' and retry_after is null and payload <> '{}'::jsonb),
  'runs', (select count(*) from private.job_runs where finished_at < now() - interval '14 days')
);
commit;
