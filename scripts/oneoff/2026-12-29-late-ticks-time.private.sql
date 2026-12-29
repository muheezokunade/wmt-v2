-- Read-only: how long the "late ticks" part of Admin → Missed days takes with today's data (SLOW-LIST, #830 29 Dec 15:45).
-- It works out each tick's lock time one by one, so it grows with every tick. The page is stopped at 8 seconds.
-- Totals and a time only, no names. PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem.
begin transaction read only;
set local statement_timeout = '30s';
select count(*) as ticks_90_days, count(*) filter (where done) as done, count(*) filter (where synced_at > now() - interval '7 days') as last_7_days
  from public.task_days where synced_at > now() - interval '90 days';
select set_config('wmt.t0', clock_timestamp()::text, true) is not null as started;
select count(*) as late
  from public.task_days t
 where t.synced_at > now() - interval '90 days' and t.done
   and t.ticked_at < private.lock_at(t.space_id, t.owner_id, t.day)
   and t.synced_at > private.lock_at(t.space_id, t.owner_id, t.day);
select round(extract(epoch from clock_timestamp() - current_setting('wmt.t0')::timestamptz)::numeric, 2) as seconds;
rollback;
