-- private.days_left_after_cancel(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222285000_money_after_stopping.sql

CREATE OR REPLACE FUNCTION private.days_left_after_cancel(p_space uuid, p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.membership_exits x
                   join public.subscriptions s on s.id = x.subscription_id and s.status = 'cancelled'
                  where x.space_id = p_space and x.user_id = p_user and x.ended_at is null and x.access_until > private.rules_now())
$function$;
