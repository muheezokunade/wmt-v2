-- private.pause_moves_fee()
-- Can run it: only other database functions
-- Trigger: pauses_move_fee on pauses
-- Migrations that create or patch it:
--   20270220103000_pause_fee.sql
--   20270222891000_free_days_from_first_day.sql

CREATE OR REPLACE FUNCTION private.pause_moves_fee()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_days integer := new.end_day - new.start_day + 1;
  v_shift interval;
  v_sub public.subscriptions;
begin
  if not (tg_op = 'INSERT' and new.cancelled_at is null)
     and not (tg_op = 'UPDATE' and old.cancelled_at is null and new.cancelled_at is not null) then
    return null;
  end if;
  select * into v_sub from public.subscriptions
   where space_id = new.space_id and user_id = new.user_id and status in ('active', 'trialing')
   order by created_at desc limit 1
   for update;
  if v_sub.id is null then return null; end if;
  if v_sub.status = 'trialing' and v_sub.free_from is not null then
    v_days := greatest(0, new.end_day - greatest(new.start_day, v_sub.free_from) + 1);
    if v_days = 0 then return null; end if;
  end if;
  v_shift := make_interval(days => case when tg_op = 'INSERT' then v_days else -v_days end);
  update public.subscriptions
     set current_period_end = current_period_end + v_shift,
         next_charge_at = next_charge_at + v_shift,
         trial_ends_at = case when status = 'trialing' then trial_ends_at + v_shift else trial_ends_at end,
         updated_at = now()
   where id = v_sub.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (new.space_id, new.user_id, case when v_shift > interval '0' then 'subscription.paused_fee_moved' else 'subscription.pause_cancelled_fee_moved_back' end,
          'subscriptions', v_sub.id, jsonb_build_object('days', v_days, 'pause', new.id));
  return null;
end;
$function$;
