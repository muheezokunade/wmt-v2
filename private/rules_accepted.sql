-- private.rules_accepted()
-- Can run it: only other database functions
-- Trigger: covenant_acceptances_day_one on covenant_acceptances
-- Migrations that create or patch it:
--   20270222167000_rules_first.sql

CREATE OR REPLACE FUNCTION private.rules_accepted()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update private.rules_first set first_day = private.member_date(new.space_id, new.user_id) + 1
   where space_id = new.space_id and user_id = new.user_id and first_day is null;
  return null;
end;
$function$;
