-- private.gratitude_streak(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261216120000_evening_close.sql

CREATE OR REPLACE FUNCTION private.gratitude_streak(p_space uuid, p_user uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with days as (
    select day, day - (row_number() over (order by day))::int as run
      from public.journal_entries
     where space_id = p_space and user_id = p_user and coalesce(btrim(gratitude), '') <> ''
  ),
  latest as (select run from days order by day desc limit 1)
  select coalesce((select count(*)::int from days where run = (select run from latest)), 0)
$function$;
