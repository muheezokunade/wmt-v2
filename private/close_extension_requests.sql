-- private.close_extension_requests()
-- Can run it: only other database functions
-- Trigger: miss_items_close_extension on miss_items, subscriptions_close_extension on subscriptions
-- Migrations that create or patch it:
--   20270221453000_d20_request_follows_item.sql

CREATE OR REPLACE FUNCTION private.close_extension_requests()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  with done as (
    update public.extension_requests set status = 'closed', decided_at = private.rules_now()
     where status = 'pending' and coalesce(miss_item_id, subscription_id) = new.id
    returning id, space_id, kind, deadline)
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  select space_id, null, 'extension.closed', 'extension_requests', id, jsonb_build_object('kind', kind, 'deadline', deadline) from done;
  return null;
end;
$function$;
