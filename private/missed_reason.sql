-- private.missed_reason(r day_results)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221950000_miss_reason.sql
--   20270222997500_prayers_apart.sql

CREATE OR REPLACE FUNCTION private.missed_reason(r day_results)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select case
    when r.status <> 'missed' then null
    when r.blocked then 'overdue'
    when r.must_missed and (coalesce((select s.non_negotiable_miss_is_missed_day from public.space_settings s
                                       where s.space_id = r.space_id), true)
                            or r.pct >= coalesce((select s.daily_standard_pct from public.space_settings s
                                                   where s.space_id = r.space_id), 80)) then 'must'   -- PRAYERS-APART
    else 'under'
  end
$function$;
