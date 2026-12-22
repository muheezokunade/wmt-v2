-- private.webhook_final(p_result text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261230090000_payment_webhooks.sql

CREATE OR REPLACE FUNCTION private.webhook_final(p_result text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$ select coalesce(p_result in ('applied', 'already', 'mismatch', 'ignored', 'unknown'), false) $function$;
