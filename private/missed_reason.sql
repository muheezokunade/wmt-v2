-- private.missed_reason(r day_results)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221950000_miss_reason.sql

CREATE OR REPLACE FUNCTION private.missed_reason(r day_results)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case
    when r.status <> 'missed' then null
    when r.blocked then 'overdue'
    when r.must_missed and coalesce((select s.non_negotiable_miss_is_missed_day from public.space_settings s
                                      where s.space_id = r.space_id), true) then 'must'
    else 'under'
  end
$function$;
