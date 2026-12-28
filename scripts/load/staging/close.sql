-- LOAD-STAGING: the 11pm close for the made-up Space ONLY (Reviewer, #830 26 Dec 10:26). It never calls close_due_days,
-- which would touch every Space: it queues and closes this Space's days through the close's own Space-scoped steps, as the
-- job does, 500 at a time, and prints how long each call took. On the rules' clock: 23:01 Lagos on 10 March 2027.
--   psql "$DB_URL" -v run=<tag> -f scripts/load/staging/close.sql
\set ON_ERROR_STOP on
\pset pager off
select :'run' ~ '^[a-z0-9]{4,24}$' as ok_tag \gset
\if :ok_tag
\else
  do $$ begin raise exception 'LOAD-STAGING: -v run=<tag> is needed'; end $$;
\endif
select set_config('load.space', md5('load-space-' || :'run')::text, false) \g /dev/null
do $$
declare
  v_space uuid := current_setting('load.space')::uuid;
  v_queued integer; v_report jsonb; t0 timestamptz; v_calls integer := 0; v_closed integer := 0; v_max numeric := 0; v_ms numeric;
begin
  if not exists (select 1 from public.spaces where id = v_space and slug like 'load-%') then
    raise exception 'LOAD-STAGING: no load Space for this tag';
  end if;
  perform set_config('wmt.test_now', '2027-03-10 22:01+00', true);
  loop
    t0 := clock_timestamp();
    v_queued := private.enqueue_day_closes(private.rules_now(), 60, 500, v_space);
    v_report := private.process_day_close_batch(private.rules_now(), 500, v_space, clock_timestamp() + interval '45 seconds');
    v_ms := round(extract(epoch from clock_timestamp() - t0) * 1000, 1);
    v_calls := v_calls + 1; v_max := greatest(v_max, v_ms);
    v_closed := v_closed + coalesce((v_report->>'closed')::integer, 0);
    exit when coalesce((v_report->>'closed')::integer, 0) + coalesce((v_report->>'failed')::integer, 0) + coalesce((v_report->>'skipped')::integer, 0) = 0
           or v_calls >= 60;
  end loop;
  raise notice 'LOAD-STAGING close: % days closed in % calls, slowest call % ms', v_closed, v_calls, v_max;
end $$;
