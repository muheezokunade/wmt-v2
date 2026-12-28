-- Undo PRIVATE-ROW-RULES (20270223014000) by itself: psql -v ON_ERROR_STOP=1 -1 -f, then remove its row from
-- supabase_migrations.schema_migrations. Turns row rules off again on exactly the tables it turned them on for.
do $$
declare t text;
begin
  foreach t in array array['checkout_access', 'day_close_queue', 'day_lock_marks', 'excused_settings', 'excused_switches', 'fee_free', 'job_expectations', 'job_runs', 'payment_sweep_leases', 'prayer_days', 'prayer_wanted', 'producer_progress', 'profile_names', 'rate_limit_hits', 'rate_limit_rules', 'reply_notification_people', 'salah_queue_days', 'salah_queued'] loop
    execute format('alter table private.%I disable row level security', t);
  end loop;
end $$;
