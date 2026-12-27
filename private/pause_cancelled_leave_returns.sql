-- private.pause_cancelled_leave_returns()
-- Can run it: only other database functions
-- Trigger: pauses_cancelled_leave_returns on pauses
-- Migrations that create or patch it:
--   20270222111000_pause_gives_leave_back.sql
--   20270222899000_end_pause.sql

CREATE OR REPLACE FUNCTION private.pause_cancelled_leave_returns()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  l public.leave_days;
begin
  if not exists (select 1 from public.memberships
                  where space_id = new.space_id and user_id = new.user_id and status = 'active') then
    return null;
  end if;
  -- The same lock as book_leave, so the allowance can't be used twice at the same moment.
  perform pg_advisory_xact_lock(hashtextextended('wmt.leave:' || new.space_id || ':' || new.user_id, 0));
  for l in select * from public.leave_days
            where given_back_by = new.id and status = 'cancelled' and day >= greatest(private.member_date(new.space_id, new.user_id),   -- END-PAUSE: after the days kept paused
                                 coalesce(nullif(current_setting('wmt.pause_kept_until', true), '')::date + 1, '-infinity'::date))
            order by day for update
  loop
    -- Nothing to do for a day that already doesn't count, or that they have booked again since.
    continue when exists (select 1 from public.free_days where space_id = l.space_id and day = l.day)
      or exists (select 1 from public.leave_days where space_id = l.space_id and user_id = l.user_id and day = l.day and status = 'booked')
      or exists (select 1 from public.pauses where space_id = l.space_id and user_id = l.user_id and cancelled_at is null
                   and l.day between start_day and end_day);
    if private.leave_left(l.space_id, l.user_id, date_trunc('month', l.day)::date) >= 1 then
      update public.leave_days set status = 'booked', cancelled_at = null, given_back_by = null where id = l.id;
    else
      perform private.queue_notification(l.space_id, l.user_id, 'system', to_char(l.day, 'FMDy FMDD FMMon') || ' counts again',
        case when coalesce(current_setting('wmt.pause_kept_until', true), '') <> ''
             then 'An admin ended your pause, and your leave for that day couldn''t be booked again: no leave days are left that month.'
             else 'You cancelled your pause, and your leave for that day couldn''t be booked again: no leave days are left that month.' end,
        '/you/grace', 'leave-not-returned:' || l.id);
    end if;
  end loop;
  return null;
end;
$function$;
