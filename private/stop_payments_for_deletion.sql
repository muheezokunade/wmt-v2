-- private.stop_payments_for_deletion(p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222230000_delete_stops_payments.sql

CREATE OR REPLACE FUNCTION private.stop_payments_for_deletion(p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s record;
begin
  for s in
    update public.subscriptions
       set status = 'ended', cancelled_at = coalesce(cancelled_at, private.rules_now()), ended_at = private.rules_now(), next_charge_at = null
     where user_id = p_user and status <> 'ended'
    returning id, space_id
  loop
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (s.space_id, p_user, 'subscription.stopped_by_deletion', 'subscriptions', s.id, '{}'::jsonb);
  end loop;
  update public.payment_methods m set disabled_at = private.rules_now()
    from public.billing_customers c
   where c.id = m.customer_id and c.user_id = p_user and m.disabled_at is null;
end;
$function$;
