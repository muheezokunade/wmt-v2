-- private.end_membership_fee(p_space uuid, p_user uuid, p_actor uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222930000_no_fee.sql

CREATE OR REPLACE FUNCTION private.end_membership_fee(p_space uuid, p_user uuid, p_actor uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s record;
begin
  for s in
    update public.subscriptions set status = 'ended', cancel_at_period_end = true, next_charge_at = null,
           cancelled_at = coalesce(cancelled_at, private.rules_now())
     where space_id = p_space and user_id = p_user and status not in ('cancelled', 'ended')
    returning id
  loop
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, p_actor, 'subscription.ended_exempt', 'subscriptions', s.id, jsonb_build_object('no_fee', true));
  end loop;
  update public.invoices set status = 'void'
   where space_id = p_space and user_id = p_user and kind = 'membership' and status = 'open';
  update public.extension_requests set status = 'closed'
   where space_id = p_space and user_id = p_user and status = 'pending' and subscription_id is not null;
end;
$function$;
