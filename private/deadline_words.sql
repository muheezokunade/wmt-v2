-- private.deadline_words(p_space uuid, p_user uuid, p_at timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222940000_fee_deadline.sql

CREATE OR REPLACE FUNCTION private.deadline_words(p_space uuid, p_user uuid, p_at timestamp with time zone)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select lower(to_char(p_at at time zone private.member_time_zone(p_space, p_user),
                       case when extract(minute from p_at at time zone private.member_time_zone(p_space, p_user)) = 0 then 'FMHH12am' else 'FMHH12:MIam' end))
         || ' on ' || to_char(p_at at time zone private.member_time_zone(p_space, p_user), 'FMDay FMDD FMMonth')
$function$;
