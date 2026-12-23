-- Trial only. Refunded before the first check-in: the free days still start at that check-in, however late it comes.
do $$ declare d text := pg_get_functiondef('private.start_kept_free_days(uuid,uuid,date)'::regprocedure); o text := '  v_was := coalesce('; begin
if (length(d)-length(replace(d,o,'')))<>length(o) then raise exception 'changed'; end if;
execute replace(d,o,$n$  if not exists (select 1 from public.payments p join public.invoices i on i.id = p.invoice_id
                  where i.subscription_id = v_sub.id and p.status in ('success', 'pending')) and v_days > 0 then
    update public.subscriptions set status = 'trialing', trial_ends_at = private.lock_at(p_space, p_user, p_day + v_days - 1),
           free_waits = false, free_until = null, current_period_start = null, current_period_end = null, next_charge_at = null, grace_ends_at = null
     where id = v_sub.id;
    return;
  end if;
$n$||o); end $$;
