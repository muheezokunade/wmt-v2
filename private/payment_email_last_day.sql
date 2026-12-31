-- private.payment_email_last_day(p_space uuid, p_user uuid, p_until timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222997595_payment_email.sql

CREATE OR REPLACE FUNCTION private.payment_email_last_day(p_space uuid, p_user uuid, p_until timestamp with time zone)
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case when private.lock_at(p_space, p_user, x.d) <= p_until then x.d
              when private.lock_at(p_space, p_user, x.d - 1) <= p_until then x.d - 1
              else x.d - 2 end
    from (select (p_until at time zone private.member_time_zone(p_space, p_user))::date as d) x
$function$;
