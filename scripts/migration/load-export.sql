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
\copy migration.old_goals from 'old_goals.csv' csv header
\copy migration.old_checkins from 'old_checkins.csv' csv header

-- Slice 2 (history) and slice 3 (records), once they're on staging.
select to_regclass('migration.old_coin_transactions') is not null as has_history,
       to_regclass('migration.old_membership_payments') is not null as has_records \gset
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
commit;
\echo 'Loaded. Members in the export:'
select count(*) as old_members from migration.old_users;
