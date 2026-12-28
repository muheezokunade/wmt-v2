-- private.joined_priced_space()
-- Can run it: only other database functions
-- Trigger: memberships_priced_space on memberships
-- Migrations that create or patch it:
--   20270221540000_mt05_platform_console.sql
--   20270222940000_fee_deadline.sql
--   20270222950000_fee_words.sql

CREATE OR REPLACE FUNCTION private.joined_priced_space()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_plan public.member_plans;
  v_id uuid;
begin
  if new.status <> 'active' or new.role in ('owner', 'admin') then return null; end if;
  if not exists (select 1 from public.spaces where id = new.space_id and priced_at is not null) then return null; end if;
  if tg_op = 'UPDATE' and old.status = 'active' then
    if old.role in ('owner', 'admin') then perform private.give_price_notice(new.space_id, new.user_id); end if;
    return null;
  end if;
  if exists (select 1 from public.subscriptions where space_id = new.space_id and user_id = new.user_id and status not in ('cancelled', 'ended')) then return null; end if;
  select * into v_plan from public.member_plans where space_id = new.space_id and active order by created_at desc limit 1;
  if v_plan.id is null or v_plan.amount_kobo = 0 then return null; end if;
  if v_plan.trial_days > 0 and not exists (select 1 from public.subscriptions where space_id = new.space_id and user_id = new.user_id) then return null; end if;
  insert into public.subscriptions (space_id, user_id, plan_id, status, grace_ends_at)
  values (new.space_id, new.user_id, v_plan.id, 'past_due', private.rules_now() - interval '1 millisecond') returning id into v_id;
  perform private.queue_notification(new.space_id, new.user_id, 'system', 'Welcome to ' || (select name from public.spaces where id = new.space_id),
    'There’s an administrative fee of ' || private.money_text(v_plan.amount_kobo, v_plan.currency) || ' a month to keep the platform and community running. Pay from Membership to start ticking.',
    '/you/membership', 'join-pay:' || v_id);
  return null;
end;
$function$;
