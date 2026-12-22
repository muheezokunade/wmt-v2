-- private.slept_off_open(p_space uuid, p_user uuid, p_day date, p_at timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221440000_d21_slept_off.sql

CREATE OR REPLACE FUNCTION private.slept_off_open(p_space uuid, p_user uuid, p_day date, p_at timestamp with time zone)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.slept_off_uses u
                  where u.space_id = p_space and u.user_id = p_user and u.day = p_day
                    and u.used_at <= p_at and p_at < u.open_until)
$function$;
