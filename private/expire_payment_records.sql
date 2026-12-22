-- private.expire_payment_records(p_delete boolean)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261208090000_you_account.sql

CREATE OR REPLACE FUNCTION private.expire_payment_records(p_delete boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_cutoff timestamptz := private.rules_now() - interval '6 years';
  v_payments uuid[];
  v_invoices uuid[];
  v_subscriptions uuid[];
  v_refunds integer;
begin
  select coalesce(array_agg(id), '{}') into v_payments
    from public.payments where coalesce(paid_at, created_at) < v_cutoff;
  select coalesce(array_agg(i.id), '{}') into v_invoices
    from public.invoices i
   where coalesce(i.paid_at, i.created_at) < v_cutoff
     and not exists (select 1 from public.payments p where p.invoice_id = i.id and p.id <> all (v_payments));
  select coalesce(array_agg(s.id), '{}') into v_subscriptions
    from public.subscriptions s
   where s.status in ('cancelled', 'ended') and coalesce(s.ended_at, s.cancelled_at, s.updated_at) < v_cutoff
     and not exists (select 1 from public.invoices i where i.subscription_id = s.id and i.id <> all (v_invoices));
  select count(*) into v_refunds from public.refunds where payment_id = any (v_payments);

  if p_delete then
    delete from public.refunds where payment_id = any (v_payments);
    delete from public.payments where id = any (v_payments);
    delete from public.invoices where id = any (v_invoices);
    delete from public.subscriptions where id = any (v_subscriptions);
    if cardinality(v_payments) + cardinality(v_invoices) + cardinality(v_subscriptions) > 0 then
      insert into public.audit_log (space_id, actor_id, action, target_table, details)
      values (null, null, 'payments.expired', 'payments',
              jsonb_build_object('payments', cardinality(v_payments), 'refunds', v_refunds,
                                 'invoices', cardinality(v_invoices), 'subscriptions', cardinality(v_subscriptions)));
    end if;
  end if;
  return jsonb_build_object('payments', cardinality(v_payments), 'refunds', v_refunds,
                            'invoices', cardinality(v_invoices), 'subscriptions', cardinality(v_subscriptions),
                            'deleted', p_delete);
end;
$function$;
