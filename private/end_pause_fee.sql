-- private.end_pause_fee(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222899000_end_pause.sql

CREATE OR REPLACE FUNCTION private.end_pause_fee(p_space uuid, p_user uuid)
 RETURNS date
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select (s.next_charge_at at time zone private.member_time_zone(p_space, p_user))::date from public.subscriptions s
   where s.space_id = p_space and s.user_id = p_user and s.status in ('active', 'trialing')
   order by s.created_at desc limit 1
$function$;
