-- private.feature_refuse(p_key text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221128000_f13_feature_flags.sql

CREATE OR REPLACE FUNCTION private.feature_refuse(p_key text)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  raise exception 'feature_paused' using errcode = 'PT503', detail = p_key,
    hint = 'Paused by the team for now. Please try again later.';
end $function$;
