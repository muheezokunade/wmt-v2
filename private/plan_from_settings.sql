-- private.plan_from_settings()
-- Can run it: only other database functions
-- Trigger: space_settings_plan on space_settings
-- Migrations that create or patch it:
--   20270203090000_trial.sql
--   20270221123000_f20_space_plan.sql

CREATE OR REPLACE FUNCTION private.plan_from_settings()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_last public.member_plans;
begin
  if tg_op = 'UPDATE' and new.membership_fee_kobo is not distinct from old.membership_fee_kobo
     and new.trial_days is not distinct from old.trial_days then
    return new;
  end if;
  select * into v_last from public.member_plans where space_id = new.space_id order by created_at desc limit 1;
  -- A new Space with no fee sells nothing yet: no plan until the owner sets one.
  if tg_op = 'INSERT' and (new.membership_fee_kobo = 0 or v_last.id is not null) then
    return new;
  end if;
  update public.member_plans set active = false where space_id = new.space_id and active;
  insert into public.member_plans (space_id, name, amount_kobo, currency, interval_months, trial_days)
  values (new.space_id, coalesce(v_last.name, 'Membership'), new.membership_fee_kobo, coalesce(v_last.currency, 'NGN'), 1,
          new.trial_days);
  return new;
end;
$function$;
