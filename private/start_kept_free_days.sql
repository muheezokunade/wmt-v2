-- private.start_kept_free_days(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222255000_free_days.sql

CREATE OR REPLACE FUNCTION private.start_kept_free_days(p_space uuid, p_user uuid, p_day date)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sub public.subscriptions;
  v_days integer;
  v_was timestamptz;
  v_more interval;
begin
  if p_day < private.member_date(p_space, p_user) - 1 then return; end if;
  select * into v_sub from public.subscriptions where space_id = p_space and user_id = p_user and free_waits and status not in ('cancelled', 'ended') for update;
  if v_sub.id is null then return; end if;
  select trial_days into v_days from public.member_plans where space_id = p_space and active order by created_at desc limit 1;
  -- Refunded, with nothing paid now: an ordinary free trial from this check-in, however late it comes, even if the days
  -- ran out by the calendar meanwhile and the membership was blocked.
  if v_days > 0 and not exists (select 1 from public.payments p join public.invoices i on i.id = p.invoice_id
                                 where i.subscription_id = v_sub.id and p.status = 'success') then
    update public.subscriptions
       set status = 'trialing', trial_ends_at = private.lock_at(p_space, p_user, p_day + v_days - 1), free_waits = false, free_until = null,
           current_period_start = null, current_period_end = null, next_charge_at = null, grace_ends_at = null
     where id = v_sub.id;
    return;
  end if;
  v_was := coalesce(v_sub.free_until, private.trial_end(v_sub));
  v_more := private.lock_at(p_space, p_user, p_day + v_days - 1) - v_was;
  -- As long as nothing after their first paid month has started. Past that, the dates stay.
  if v_more > interval '0' and coalesce(v_sub.current_period_end, v_was) > private.rules_now()
     and (coalesce(v_sub.current_period_start, v_was) <= v_was or v_sub.current_period_start > private.rules_now()) then
    update public.subscriptions
       set free_waits = false, free_until = free_until + v_more, trial_ends_at = trial_ends_at + v_more,
           current_period_start = current_period_start + v_more, current_period_end = current_period_end + v_more,
           next_charge_at = next_charge_at + v_more
     where id = v_sub.id;
    update public.invoices set period_start = period_start + v_more, period_end = period_end + v_more
     where subscription_id = v_sub.id and period_start >= v_was;
  else
    update public.subscriptions set free_waits = false where id = v_sub.id;
  end if;
end;
$function$;
