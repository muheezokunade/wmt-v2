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
-- GOAL-REF: each action's goal and daily target, last, in the same order as migration.old_goals.
\copy (select id, user_id, pillar, text, schedule, start_date, end_date, reminder_time, non_negotiable, pause_dates, created_at, goal_ref, daily_target from public.goals) to 'old_goals.csv' csv header
\copy (select id, goal_id, user_id, date, completed, updated_at from public.checkins) to 'old_checkins.csv' csv header
\copy (select id, user_id, amount, reason, ref_date, created_at from public.coin_transactions) to 'old_coin_transactions.csv' csv header
\copy (select id, user_id, to_belt, evaluation_date, created_at from public.member_belt_history) to 'old_belt_history.csv' csv header
\copy (select id, user_id, date, kind, settled_at from public.penalties) to 'old_penalties.csv' csv header
\copy (select id, user_id, leave_date, status, booked_at, cancelled_at from public.member_leave_bookings) to 'old_leave_bookings.csv' csv header
-- Free days: the old app had no table for them; they are a date list written into its check-in rules
-- (migrations 20260515, 20260527, 20261101 in the old repo), so read that list from the function itself.
\copy (select distinct d[1]::date as day, 'Free day (moved from old app)' as reason from (select pg_get_functiondef(to_regprocedure('public.get_member_status_range_base(uuid,date,date)')) as def) f cross join lateral regexp_matches(f.def, 'date ''\d{4}-\d{2}-\d{2}''(?:\s*,\s*date ''\d{4}-\d{2}-\d{2}'')+', 'g') as r(run) cross join lateral regexp_matches(r.run[1], '\d{4}-\d{2}-\d{2}', 'g') as d where r.run[1] like '%2026-05-16%' order by 1) to 'old_free_days.csv' csv header
\copy (select id, user_id, month_start, amount, confirmed, confirmed_at from public.membership_payments) to 'old_membership_payments.csv' csv header
\copy (select id, user_id, entry_date, mood, went_well, challenge, gratitude, tomorrow_commitment, body, image_paths, audio_path, audio_duration_seconds, audio_mime_type from public.journal_entries) to 'old_journal_entries.csv' csv header
\copy (select id, entry_id, shared_with_user_id, share_type from public.journal_entry_shares) to 'old_journal_shares.csv' csv header

-- Pardons, comeback plans and support plans (MG-01, D-06). The read-only role was first granted
-- the 16 tables above; until these are granted too, each writes an empty file with its header, so
-- the dry run carries on and simply moves none.
select has_table_privilege('public.pardon_requests', 'select') and has_table_privilege('public.pardon_request_reviewers', 'select')
       and has_table_privilege('public.pardon_votes', 'select') as can_pardons,
       has_table_privilege('public.comeback_plans', 'select') as can_comebacks,
       has_table_privilege('public.pip_plans', 'select') as can_pip \gset
\if :can_pardons
  \copy (select id, user_id, date, reason, requested_by, sponsor_user_id, decision_processed_at, created_at from public.pardon_requests) to 'old_pardon_requests.csv' csv header
  \copy (select request_id, user_id from public.pardon_request_reviewers) to 'old_pardon_reviewers.csv' csv header
  \copy (select request_id, user_id, vote from public.pardon_votes) to 'old_pardon_votes.csv' csv header
\else
  \echo 'pardons: not readable by this role yet (empty files)'
  \copy (select null::uuid as id, null::uuid as user_id, null::date as date, null::text as reason, null::uuid as requested_by, null::uuid as sponsor_user_id, null::timestamptz as decision_processed_at, null::timestamptz as created_at where false) to 'old_pardon_requests.csv' csv header
  \copy (select null::uuid as request_id, null::uuid as user_id where false) to 'old_pardon_reviewers.csv' csv header
  \copy (select null::uuid as request_id, null::uuid as user_id, null::text as vote where false) to 'old_pardon_votes.csv' csv header
\endif
\if :can_comebacks
  \copy (select id, user_id, goal_ids, starts_on, ends_on, status from public.comeback_plans) to 'old_comeback_plans.csv' csv header
\else
  \echo 'comeback plans: not readable by this role yet (empty file)'
  \copy (select null::uuid as id, null::uuid as user_id, null::uuid[] as goal_ids, null::date as starts_on, null::date as ends_on, null::text as status where false) to 'old_comeback_plans.csv' csv header
\endif
\if :can_pip
  \copy (select id, member_id, start_date, assigned_lead_id, status, created_at from public.pip_plans) to 'old_pip_plans.csv' csv header
\else
  \echo 'support plans: not readable by this role yet (empty file)'
  \copy (select null::uuid as id, null::uuid as member_id, null::date as start_date, null::uuid as assigned_lead_id, null::text as status, null::timestamptz as created_at where false) to 'old_pip_plans.csv' csv header
\endif

-- Dec-53: rants (the read-only role was granted select on 6 Dec). Empty file if not readable.
select has_table_privilege('public.rants', 'select') as can_rants \gset
\if :can_rants
  \copy (select id, user_id, text, is_anonymous, repost_of, status, created_at, audio_path, audio_duration_seconds, audio_mime_type, image_paths from public.rants) to 'old_rants.csv' csv header
\else
  \echo 'rants: not readable by this role yet (empty file)'
  \copy (select null::uuid as id, null::uuid as user_id, null::text as text, null::boolean as is_anonymous, null::uuid as repost_of, null::text as status, null::timestamptz as created_at, null::text as audio_path, null::smallint as audio_duration_seconds, null::text as audio_mime_type, null::text[] as image_paths where false) to 'old_rants.csv' csv header
\endif

-- MG-02: each member's current streak as the old app's own scoreboard shows it, for the compare. The
-- scoreboard is the old app's public.get_member_scoreboard (read-only, stable), as of yesterday (Lagos),
-- so today's open day counts on neither side. Only active members appear; it is keyed by username, so
-- the user id comes from public.users. Empty file if the role can't run it.
select case when to_regprocedure('public.get_member_scoreboard(date)') is null then false
            else has_function_privilege('public.get_member_scoreboard(date)', 'execute') end as can_scoreboard \gset
\if :can_scoreboard
  \copy (select distinct on (u.id) u.id as user_id, s.streak_days, (timezone('Africa/Lagos', now())::date - 1) as as_of from public.get_member_scoreboard(timezone('Africa/Lagos', now())::date - 1) s join public.users u on u.username = s.username order by u.id) to 'old_streaks.csv' csv header
\else
  \echo 'streaks: the old scoreboard is not readable by this role (empty file)'
  \copy (select null::uuid as user_id, null::integer as streak_days, null::date as as_of where false) to 'old_streaks.csv' csv header
\endif
