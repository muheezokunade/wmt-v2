-- private.leaving_for_good(p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222285000_money_after_stopping.sql

CREATE OR REPLACE FUNCTION private.leaving_for_good(p_user uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_asked timestamptz;
begin
  select deletion_requested_at into v_asked from public.profiles where id = p_user for share;
  return v_asked is not null;
end $function$;
