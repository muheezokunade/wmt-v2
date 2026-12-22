-- private.notify_buddy_note()
-- Can run it: only other database functions
-- Trigger: miss_items_notify_buddy_note on miss_items
-- Migrations that create or patch it:
--   20270221720000_notif_123.sql

CREATE OR REPLACE FUNCTION private.notify_buddy_note()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_name text;
begin
  if new.kind = 'buddy_note' and new.status = 'submitted' and old.status is distinct from 'submitted'
     and new.submitted_via = 'app' and new.member_id is distinct from new.owner_id then
    select nullif(btrim(first_name), '') into v_name from public.profiles where id = new.owner_id;
    perform private.queue_notification(new.space_id, new.member_id, 'system',
      left(format('%s sent you a voice note', coalesce(v_name, 'Your buddy')), 80),
      'Listen to it in Community, Voice notes.', '/community?tab=voices', 'buddy-note:' || new.id, false, 'buddy');
  end if;
  return new;
end;
$function$;
