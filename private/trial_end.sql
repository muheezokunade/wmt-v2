-- private.trial_end(s subscriptions)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222255000_free_days.sql

CREATE OR REPLACE FUNCTION private.trial_end(s subscriptions)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$ select private.unpark(s.trial_ends_at, interval '0') $function$;
