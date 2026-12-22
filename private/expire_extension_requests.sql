-- private.expire_extension_requests()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270220097000_extension_requests.sql

CREATE OR REPLACE FUNCTION private.expire_extension_requests()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r record;
  n integer := 0;
begin
  for r in select * from public.extension_requests
            where status = 'pending' and deadline <= private.rules_now()
            for update skip locked loop
    update public.extension_requests set status = 'expired', decided_at = private.rules_now() where id = r.id;
    perform private.queue_notification(r.space_id, r.user_id, 'system', 'No answer on your request for more time',
      'Your ' || private.extension_label(r.kind) || ' was due ' || private.extension_day(r.deadline, r.user_id) || ', as before.',
      case r.kind when 'donation' then '/today/item/' || r.miss_item_id else '/you/membership' end, 'extension-decided:' || r.id, true);
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (r.space_id, null, 'extension.expired', 'extension_requests', r.id, jsonb_build_object('kind', r.kind, 'deadline', r.deadline));
    n := n + 1;
  end loop;
  return n;
end;
$function$;
