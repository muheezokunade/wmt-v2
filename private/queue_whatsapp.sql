-- private.queue_whatsapp()
-- Can run it: only other database functions
-- Trigger: notifications_queue_whatsapp on notifications
-- Migrations that create or patch it:
--   20270221490000_mt07_whatsapp.sql

CREATE OR REPLACE FUNCTION private.queue_whatsapp()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.kind in ('deadline', 'last_call') and private.whatsapp_on()
     and exists (select 1 from public.whatsapp_contacts c where c.user_id = new.user_id and c.verified_at is not null and c.stopped_at is null) then
    insert into public.whatsapp_messages (user_id, notification_id, template, fields, send_after, expires_at)
    values (new.user_id, new.id, 'reminder', array[new.title, new.body, 'https://app.wemovetomorrow.com' || new.url], new.send_after, new.send_after + interval '3 hours')
    on conflict (notification_id) do nothing;
  end if;
  return new;
end;
$function$;
