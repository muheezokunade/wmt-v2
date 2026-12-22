-- private.audit_log_is_append_only()
-- Can run it: only other database functions
-- Trigger: audit_log_no_truncate on audit_log, audit_log_no_update on audit_log
-- Migrations that create or patch it:
--   20261201130000_spaces_core.sql

CREATE OR REPLACE FUNCTION private.audit_log_is_append_only()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  raise exception 'audit_log is append-only' using errcode = '42501';
end;
$function$;
