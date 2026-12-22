-- private.queue_whatsapp_waiting(p_space uuid, p_user uuid, p_now timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221720000_notif_123.sql

CREATE OR REPLACE FUNCTION private.queue_whatsapp_waiting(p_space uuid, p_user uuid, p_now timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_tz text;
  v_local timestamp;
  v_lock time;
  v_count integer;
begin
  if not exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = p_user
                   and m.status = 'active' and m.role in ('owner', 'admin')) then
    return 0;
  end if;
  select coalesce(c.default_time_zone, 'Africa/Lagos'), c.lock_time into v_tz, v_lock
    from public.space_settings c where c.space_id = p_space;
  v_local := p_now at time zone coalesce(v_tz, 'Africa/Lagos');
  -- From 21:00 in the Space's time, until midnight.
  if v_local::time < time '21:00' then return 0; end if;
  select count(*) into v_count from public.miss_items i
   where i.space_id = p_space and i.status = 'submitted' and i.submitted_via = 'whatsapp' and i.owner_id <> p_user;
  if v_count = 0 then return 0; end if;
  perform private.queue_notification(p_space, p_user, 'system',
    left(format('%s WhatsApp voice note%s waiting', v_count, case when v_count = 1 then ' is' else 's are' end), 80),
    format('Waiting for you to confirm before %s.', lower(to_char(coalesce(v_lock, time '23:00'), 'FMHH12am'))),
    '/admin/missed-days', 'wa-waiting:' || v_local::date, false, 'voice_notes_waiting');
  return 1;
end;
$function$;
