-- private.away_days_keep_fee(p_space uuid, p_user uuid, p_from date, p_until date, p_deactivation uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222996000_pause_keeps_fee_date.sql

CREATE OR REPLACE FUNCTION private.away_days_keep_fee(p_space uuid, p_user uuid, p_from date, p_until date, p_deactivation uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_sub public.subscriptions;
  v_days integer;
begin
  select * into v_sub from public.subscriptions
   where space_id = p_space and user_id = p_user and status in ('active', 'trialing')
   order by created_at desc limit 1
   for update;
  if v_sub.id is null then return; end if;
  select count(*) into v_days
    from generate_series(p_from, p_until, interval '1 day') d
   where (v_sub.status <> 'trialing' or v_sub.free_from is null or d::date >= v_sub.free_from)
     and exists (select 1 from public.pauses z where z.space_id = p_space and z.user_id = p_user and z.cancelled_at is null
                    and d::date between z.start_day and z.end_day and private.pause_fee_days(p_space, v_sub.id, z.id) <= 0);
  if v_days = 0 then return; end if;
  update public.subscriptions
     set current_period_end = current_period_end + make_interval(days => v_days),
         next_charge_at = next_charge_at + make_interval(days => v_days),
         trial_ends_at = case when status = 'trialing' then trial_ends_at + make_interval(days => v_days) else trial_ends_at end,
         updated_at = now()
   where id = v_sub.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, p_user, 'subscription.away_days_added', 'subscriptions', v_sub.id, jsonb_build_object('days', v_days, 'deactivation', p_deactivation));
end;
$function$;
