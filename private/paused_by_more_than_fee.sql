-- private.paused_by_more_than_fee(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222940000_fee_deadline.sql

CREATE OR REPLACE FUNCTION private.paused_by_more_than_fee(p_space uuid, p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from private.overdue_items(p_space, p_user, private.rules_now()) o
                  where not exists (select 1 from public.subscriptions s where s.id = o.id))
$function$;
