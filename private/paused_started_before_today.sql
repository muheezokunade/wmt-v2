-- private.paused_started_before_today(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222940000_fee_deadline.sql

CREATE OR REPLACE FUNCTION private.paused_started_before_today(p_space uuid, p_user uuid, p_day date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- Told on an earlier day that it paused, with nothing since that let her tick again.
  select exists (select 1 from public.notifications n
                  where n.space_id = p_space and n.user_id = p_user and n.title = 'Ticking is paused'
                    and (coalesce(n.send_after, n.created_at) at time zone private.member_time_zone(p_space, p_user))::date < p_day
                    and coalesce(n.send_after, n.created_at) >= (select min(o.due_at) from private.overdue_items(p_space, p_user, private.rules_now()) o))
$function$;
