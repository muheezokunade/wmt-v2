-- private.pause_fee_days(p_space uuid, p_sub uuid, p_pause uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222996000_pause_keeps_fee_date.sql

CREATE OR REPLACE FUNCTION private.pause_fee_days(p_space uuid, p_sub uuid, p_pause uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select coalesce(sum(case when a.action = 'subscription.paused_fee_moved' then 1 else -1 end * (a.details ->> 'days')::integer), 0)::integer
    from public.audit_log a
   where a.space_id = p_space and a.target_id = p_sub and a.details ->> 'pause' = p_pause::text
     and a.action in ('subscription.paused_fee_moved', 'subscription.pause_cancelled_fee_moved_back')
$function$;
