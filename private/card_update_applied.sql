-- private.card_update_applied()
-- Can run it: only other database functions
-- Trigger: payments_card_update on payments
-- Migrations that create or patch it:
--   20270220110000_update_card.sql
--   20270222700000_card_change_only.sql

CREATE OR REPLACE FUNCTION private.card_update_applied()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_method uuid;
begin
  select m.id into v_method
    from public.payment_methods m join public.billing_customers c on c.id = m.customer_id
   where c.space_id = new.space_id and c.user_id = new.user_id and m.is_default and m.disabled_at is null
   order by m.created_at desc limit 1;
  if v_method is null then return null; end if;
  update public.subscriptions set payment_method_id = v_method, updated_at = now()
   where space_id = new.space_id and user_id = new.user_id and status in ('trialing', 'active', 'past_due', 'blocked');
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (new.space_id, new.user_id, 'card.updated', 'payments', new.id, jsonb_build_object('payment_method', v_method));
  return null;
end;
$function$;
