-- private.reward_defaults()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270109090000_rewards_engine.sql

CREATE OR REPLACE FUNCTION private.reward_defaults()
 RETURNS TABLE(rule text, xp integer, capped boolean)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  values ('day_met', 10, false), ('day_perfect', 20, false),
         ('close_day', 5, true), ('buddy_checkin', 5, true), ('quiet_check', 10, true), ('family_on_track', 15, true),
         ('weekly_review', 25, false), ('perfect_week', 50, false), ('month_review', 50, false), ('goal_hit', 100, false),
         ('streak_7', 50, false), ('streak_30', 150, false), ('streak_100', 300, false), ('streak_365', 500, false),
         ('invite_trial', 100, false), ('daily_cap_other', 30, false)
$function$;
