-- private.give_price_notice(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221540000_mt05_platform_console.sql

CREATE OR REPLACE FUNCTION private.give_price_notice(p_space uuid, p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_plan public.member_plans;
  v_sub public.subscriptions;
  v_name text := (select name from public.spaces where id = p_space);
  v_days integer := (select price_notice_days from public.space_settings where space_id = p_space);
begin
  if exists (select 1 from public.subscriptions where space_id = p_space and user_id = p_user and status not in ('cancelled', 'ended')) then return; end if;
  select * into v_plan from public.member_plans where space_id = p_space and active order by created_at desc limit 1;
  if v_plan.id is null or v_plan.amount_kobo = 0 then return; end if;
  insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at, under_notice)
  values (p_space, p_user, v_plan.id, 'trialing', private.lock_at(p_space, p_user, private.member_date(p_space, p_user) + v_days), true)
  returning * into v_sub;
  perform private.queue_notification(p_space, p_user, 'system', v_name || ' is getting a price',
    'It’s ' || private.money_text(v_plan.amount_kobo, v_plan.currency) || ' a month after ' || to_char(v_sub.trial_ends_at at time zone private.member_time_zone(p_space, p_user), 'FMDay FMDD FMMonth')
      || '. It’s free for you until then. Pay or leave from Membership: you’re never charged unless you pay.',
    '/you/membership', 'price-notice:' || v_sub.id);
end;
$function$;
