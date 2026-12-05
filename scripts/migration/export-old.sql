-- MG-02: read-only export of the frozen old app, for the dry run of the move (docs/migration-map.md).
-- Run against the OLD app's database with a read-only role:
--   psql "$OLD_APP_DB_URL" -f scripts/migration/export-old.sql
-- Writes one CSV per table into the current directory (the runner's temp folder). The files hold
-- members' data: they never leave the runner and are never committed or uploaded.
\set ON_ERROR_STOP on
set default_transaction_read_only = on;

\copy (select id, email, is_active, is_admin, created_at from public.users) to 'old_users.csv' csv header
\copy (select user_id, display_name, gender, timezone from public.user_profiles) to 'old_user_profiles.csv' csv header
\copy (select user_id, preferred_name, gender from public.member_onboarding_profiles) to 'old_onboarding_profiles.csv' csv header
\copy (select id, name from public.wmt_families) to 'old_families.csv' csv header
\copy (select user_id, family_id, assigned_at from public.wmt_family_members) to 'old_family_members.csv' csv header
\copy (select id, user_one_id, user_two_id, status, started_at, ended_at from public.buddy_relationships) to 'old_buddy_relationships.csv' csv header
\copy (select host_id, member_id, created_at from public.buddy_support_connections) to 'old_support_connections.csv' csv header
\copy (select id, user_id, pillar, text, schedule, start_date, end_date, reminder_time, non_negotiable, pause_dates, created_at from public.goals) to 'old_goals.csv' csv header
\copy (select id, goal_id, user_id, date, completed, updated_at from public.checkins) to 'old_checkins.csv' csv header
\copy (select id, user_id, amount, reason, ref_date, created_at from public.coin_transactions) to 'old_coin_transactions.csv' csv header
\copy (select id, user_id, to_belt, evaluation_date, created_at from public.member_belt_history) to 'old_belt_history.csv' csv header
\copy (select id, user_id, date, kind, settled_at from public.penalties) to 'old_penalties.csv' csv header
\copy (select id, user_id, leave_date, status, booked_at, cancelled_at from public.member_leave_bookings) to 'old_leave_bookings.csv' csv header
-- Free days: the old app had no table for them; they are a date list written into its check-in rules
-- (migrations 20260515, 20260527, 20261101 in the old repo), so read that list from the function itself.
\copy (select distinct d[1]::date as day, 'Free day (moved from old app)' as reason from (select pg_get_functiondef(to_regprocedure('public.get_member_status_range_base(uuid,date,date)')) as def) f cross join lateral regexp_matches(f.def, 'date ''\d{4}-\d{2}-\d{2}''(?:\s*,\s*date ''\d{4}-\d{2}-\d{2}'')+', 'g') as r(run) cross join lateral regexp_matches(r.run[1], '\d{4}-\d{2}-\d{2}', 'g') as d where r.run[1] like '%2026-05-16%' order by 1) to 'old_free_days.csv' csv header
\copy (select id, user_id, month_start, amount, confirmed, confirmed_at from public.membership_payments) to 'old_membership_payments.csv' csv header
\copy (select id, user_id, entry_date, mood, went_well, challenge, gratitude, tomorrow_commitment, body, image_paths from public.journal_entries) to 'old_journal_entries.csv' csv header
\copy (select id, entry_id, shared_with_user_id, share_type from public.journal_entry_shares) to 'old_journal_shares.csv' csv header
