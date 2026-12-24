-- private.lock_names(p_a text, p_b text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222168000_unique_names.sql

CREATE OR REPLACE FUNCTION private.lock_names(p_a text, p_b text)
 RETURNS void
 LANGUAGE sql
 SET search_path TO ''
AS $function$
  select pg_advisory_xact_lock(hashtextextended('profile_name:' || k, 0))
    from (select distinct k from unnest(array[p_a, p_b]) k where k is not null order by k) keys
$function$;
