-- private.queue_weekly_review_reminder(p_space uuid, p_user uuid, p_now timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221560000_gwr_weekly_review.sql

CREATE OR REPLACE FUNCTION private.queue_weekly_review_reminder(p_space uuid, p_user uuid, p_now timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_local timestamp := p_now at time zone private.member_time_zone(p_space, p_user);
  v_week date := v_local::date - 6;
begin
  if not coalesce((select weekly_review from public.space_settings where space_id = p_space), false) then return 0; end if;
  if extract(isodow from v_local) <> 7 or v_local::time < time '20:00' or v_local::time >= time '21:00' then return 0; end if;
  if exists (select 1 from public.weekly_reviews where space_id = p_space and user_id = p_user and week = v_week) then return 0; end if;
  if not exists (select 1 from public.goals g where g.space_id = p_space and g.owner_id = p_user
                   and g.month in (date_trunc('month', v_week)::date, date_trunc('month', v_local::date)::date)) then return 0; end if;
  perform private.queue_notification(p_space, p_user, 'nudge', 'Your weekly review',
    'Two minutes on your week, and your aims for next week.', '/goals/week', 'weekly-review:' || v_week);
  return 1;
end;
$function$;
