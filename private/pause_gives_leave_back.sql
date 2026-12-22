-- private.pause_gives_leave_back()
-- Can run it: only other database functions
-- Trigger: pauses_give_leave_back on pauses
-- Migrations that create or patch it:
--   20270222111000_pause_gives_leave_back.sql

CREATE OR REPLACE FUNCTION private.pause_gives_leave_back()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  update public.leave_days
     set status = 'cancelled', cancelled_at = now(), given_back_by = new.id
   where space_id = new.space_id and user_id = new.user_id and status = 'booked'
     and day between new.start_day and new.end_day
     and day > private.member_date(new.space_id, new.user_id);   -- a leave day already taken stays taken
  return null;
end;
$function$;
