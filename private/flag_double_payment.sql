-- private.flag_double_payment()
-- Can run it: only other database functions
-- Trigger: payments_flag_double on payments
-- Migrations that create or patch it:
--   20270117090000_payment_reversals.sql

CREATE OR REPLACE FUNCTION private.flag_double_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.status = 'success' and old.status is distinct from 'success' and new.kind = 'membership'
     and exists (select 1 from public.payments o
                  where o.space_id = new.space_id and o.user_id = new.user_id and o.id <> new.id and o.kind = 'membership'
                    and o.status = 'success' and o.paid_at > coalesce(new.paid_at, private.rules_now()) - interval '1 day') then
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (new.space_id, null, 'payment.possible_double', 'payments', new.id,
            jsonb_build_object('reference', new.reference, 'amount_kobo', new.amount_kobo));
  end if;
  return null;
end;
$function$;
