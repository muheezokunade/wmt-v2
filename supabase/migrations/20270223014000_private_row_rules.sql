-- PRIVATE-ROW-RULES (Reviewer, #830 28 Dec 14:05, from WHO-CAN-CALL): row rules on for every private table that had them off,
-- with no policies. Nothing reads these but the database's own functions, its jobs and the service role, and every one of those
-- passes row rules: the tables' owner (postgres, without FORCE) and the service role (bypassrls). So nothing changes today. It's
-- so that a grant added to one of them by mistake would show nothing, not everything. For after 11 January.
-- private_row_rules.test.sql keeps every private table so, the ones made later too. Undo: scripts/oneoff/2027-01-private-row-rules-undo.sql.
do $$
declare t text;
begin
  foreach t in array array['checkout_access', 'day_close_queue', 'day_lock_marks', 'excused_settings', 'excused_switches', 'fee_free', 'job_expectations', 'job_runs', 'payment_sweep_leases', 'prayer_days', 'prayer_wanted', 'producer_progress', 'profile_names', 'rate_limit_hits', 'rate_limit_rules', 'reply_notification_people', 'salah_queue_days', 'salah_queued'] loop
    if to_regclass('private.' || t) is null then raise exception 'PRIVATE-ROW-RULES: private.% is gone; update this migration', t; end if;
    execute format('alter table private.%I enable row level security', t);
  end loop;
end $$;
