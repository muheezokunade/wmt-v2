-- private.fee_deadline(p_space uuid, p_user uuid, p_due timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222940000_fee_deadline.sql

CREATE OR REPLACE FUNCTION private.fee_deadline(p_space uuid, p_user uuid, p_due timestamp with time zone)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.lock_at(p_space, p_user, (p_due at time zone private.member_time_zone(p_space, p_user))::date + 5)
$function$;
