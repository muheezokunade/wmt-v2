-- private.pause_cancels_request()
-- Can run it: only other database functions
-- Trigger: pauses_cancel_request on pauses
-- Migrations that create or patch it:
--   20270221900000_pause_requests.sql

CREATE OR REPLACE FUNCTION private.pause_cancels_request()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update public.pause_requests set status = 'cancelled' where pause_id = new.id and status = 'approved';
  return null;
end;
$function$;
