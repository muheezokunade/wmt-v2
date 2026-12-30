-- private.my_missed_reason(r day_results)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222997500_prayers_apart.sql

CREATE OR REPLACE FUNCTION private.my_missed_reason(r day_results)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case
    when r.status = 'missed' and not r.blocked and exists (
           select 1 from private.day_prayers x
            where x.space_id = r.space_id and x.user_id = r.user_id and x.day = r.day
              and x.compulsory and cardinality(x.left_prayers) > 0) then 'prayer'
    else private.missed_reason(r)
  end
$function$;
