-- private.task_days_lock()
-- Can run it: only other database functions
-- Trigger: task_days_lock on task_days
-- Migrations that create or patch it:
--   20261209090000_day_engine.sql
--   20270221440000_d21_slept_off.sql
--   20270221454000_aud01_backdated_ticks.sql
--   20270222895000_sync_later.sql

CREATE OR REPLACE FUNCTION private.task_days_lock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_now timestamptz := private.rules_now();
  v_lock timestamptz := private.effective_lock_at(new.space_id, new.owner_id, new.day);
begin
  if new.ticked_at > v_now then
    new.ticked_at := v_now;                       -- a phone's clock can't tick in the future
  end if;
  if new.day > (v_now at time zone private.member_time_zone(new.space_id, new.owner_id))::date then
    raise exception 'day_not_started' using errcode = 'P0001';
  end if;
  -- AUD-01, SYNC-LATER: a tick that says it was made before the cutoff is believed if it reaches us within 14 days of the
  -- cutoff (the old app's rule). Older days reopen only through I slept off.
  if v_now >= v_lock and (new.ticked_at >= v_lock or v_now >= v_lock + interval '14 days')
     and not private.slept_off_open(new.space_id, new.owner_id, new.day, v_now) then
    raise exception 'day_locked' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;
