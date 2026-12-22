-- private.leave_outside_pause()
-- Can run it: only other database functions
-- Trigger: leave_outside_pause on leave_days
-- Migrations that create or patch it:
--   20270222111000_pause_gives_leave_back.sql

CREATE OR REPLACE FUNCTION private.leave_outside_pause()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if exists (select 1 from public.pauses
              where space_id = new.space_id and user_id = new.user_id and cancelled_at is null
                and new.day between start_day and end_day) then
    raise exception 'paused_day' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;
