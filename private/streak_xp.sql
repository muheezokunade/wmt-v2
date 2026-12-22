-- private.streak_xp()
-- Can run it: only other database functions
-- Trigger: member_stats_streak_xp on member_stats
-- Migrations that create or patch it:
--   20270109090000_rewards_engine.sql

CREATE OR REPLACE FUNCTION private.streak_xp()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  n integer;
begin
  foreach n in array array[7, 30, 100, 365] loop
    if new.streak >= n and coalesce(old.streak, 0) < n then
      perform private.award_xp(new.space_id, new.user_id, 'streak_' || n,
        format('streak-%s:%s', n, coalesce(new.last_closed_day, private.member_date(new.space_id, new.user_id)) - (new.streak - 1)),
        new.last_closed_day);
    end if;
  end loop;
  return null;
end;
$function$;
