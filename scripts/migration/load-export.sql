-- MG-02: loads the export (CSV files in the current directory) into the SCRATCH database's private
-- migration schema, replacing the last load. Tables a slice hasn't added yet are skipped.
--   psql "$SCRATCH_DB_URL" -f scripts/migration/load-export.sql
\set ON_ERROR_STOP on
begin;
truncate migration.old_users, migration.old_user_profiles, migration.old_onboarding_profiles, migration.old_families,
         migration.old_family_members, migration.old_buddy_relationships, migration.old_support_connections,
         migration.old_goals, migration.old_checkins;
\copy migration.old_users from 'old_users.csv' csv header
\copy migration.old_user_profiles from 'old_user_profiles.csv' csv header
\copy migration.old_onboarding_profiles from 'old_onboarding_profiles.csv' csv header
\copy migration.old_families from 'old_families.csv' csv header
\copy migration.old_family_members from 'old_family_members.csv' csv header
\copy migration.old_buddy_relationships from 'old_buddy_relationships.csv' csv header
\copy migration.old_support_connections from 'old_support_connections.csv' csv header
-- GOAL-REF: the export now ends with goal_ref and daily_target. They're loaded where migration.old_goals has the
-- columns (migration 20270221810000) and left out where it doesn't yet, so the move works in either order.
create temp table old_goals_csv (id uuid, user_id uuid, pillar text, text text, schedule smallint[], start_date date,
  end_date date, reminder_time time, non_negotiable boolean, pause_dates date[], created_at timestamptz,
  goal_ref text, daily_target text) on commit drop;
\copy old_goals_csv from 'old_goals.csv' csv header
select exists (select 1 from information_schema.columns where table_schema = 'migration' and table_name = 'old_goals'
                and column_name = 'daily_target') as has_goal_ref \gset
\if :has_goal_ref
  insert into migration.old_goals (id, user_id, pillar, text, schedule, start_date, end_date, reminder_time, non_negotiable,
                                   pause_dates, created_at, goal_ref, daily_target)
  select id, user_id, pillar, text, schedule, start_date, end_date, reminder_time, non_negotiable, pause_dates, created_at,
         goal_ref, daily_target from old_goals_csv;
\else
  insert into migration.old_goals (id, user_id, pillar, text, schedule, start_date, end_date, reminder_time, non_negotiable,
                                   pause_dates, created_at)
  select id, user_id, pillar, text, schedule, start_date, end_date, reminder_time, non_negotiable, pause_dates, created_at
    from old_goals_csv;
\endif
\copy migration.old_checkins from 'old_checkins.csv' csv header

-- Slice 2 (history) and slice 3 (records), once they're on staging.
select to_regclass('migration.old_coin_transactions') is not null as has_history,
       to_regclass('migration.old_membership_payments') is not null as has_records,
       to_regclass('migration.old_pardon_requests') is not null as has_grace,
       to_regclass('migration.old_rants') is not null as has_rants \gset
\if :has_history
  truncate migration.old_coin_transactions, migration.old_belt_history, migration.old_penalties, migration.old_leave_bookings,
           migration.old_free_days;
  \copy migration.old_coin_transactions from 'old_coin_transactions.csv' csv header
  \copy migration.old_belt_history from 'old_belt_history.csv' csv header
  \copy migration.old_penalties from 'old_penalties.csv' csv header
  \copy migration.old_leave_bookings from 'old_leave_bookings.csv' csv header
  \copy migration.old_free_days from 'old_free_days.csv' csv header
\endif
\if :has_records
  truncate migration.old_membership_payments, migration.old_journal_entries, migration.old_journal_shares;
  \copy migration.old_membership_payments from 'old_membership_payments.csv' csv header
  \copy migration.old_journal_entries from 'old_journal_entries.csv' csv header
  \copy migration.old_journal_shares from 'old_journal_shares.csv' csv header
\endif
\if :has_grace
  truncate migration.old_pardon_requests, migration.old_pardon_reviewers, migration.old_pardon_votes,
           migration.old_comeback_plans, migration.old_pip_plans;
  \copy migration.old_pardon_requests from 'old_pardon_requests.csv' csv header
  \copy migration.old_pardon_reviewers from 'old_pardon_reviewers.csv' csv header
  \copy migration.old_pardon_votes from 'old_pardon_votes.csv' csv header
  \copy migration.old_comeback_plans from 'old_comeback_plans.csv' csv header
  \copy migration.old_pip_plans from 'old_pip_plans.csv' csv header
\endif
\if :has_rants
  truncate migration.old_rants;
  \copy migration.old_rants from 'old_rants.csv' csv header
\endif
-- MG-02: the old app's current streaks (export-old.sql), once migration.old_streaks exists.
select to_regclass('migration.old_streaks') is not null as has_streaks \gset
\if :has_streaks
  truncate migration.old_streaks;
  \copy migration.old_streaks from 'old_streaks.csv' csv header
\endif
commit;
\echo 'Loaded. Members in the export:'
select count(*) as old_members from migration.old_users;
