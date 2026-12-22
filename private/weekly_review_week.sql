-- private.weekly_review_week(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221560000_gwr_weekly_review.sql

CREATE OR REPLACE FUNCTION private.weekly_review_week(p_space uuid, p_user uuid)
 RETURNS date
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_today date := private.member_date(p_space, p_user);
begin
  if extract(isodow from v_today) = 7 then return v_today - 6; end if;
  if extract(isodow from v_today) = 1 and private.rules_now() < private.lock_at(p_space, p_user, v_today) then return v_today - 7; end if;
  return null;
end;
$function$;
