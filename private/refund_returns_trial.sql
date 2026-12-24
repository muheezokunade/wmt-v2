-- private.refund_returns_trial()
-- Can run it: only other database functions
-- Trigger: refund_returns_trial on subscriptions
-- Migrations that create or patch it:
--   20270222255000_free_days.sql

CREATE OR REPLACE FUNCTION private.refund_returns_trial()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if old.free_until > private.rules_now() and new.current_period_end <= old.free_until then
    new.status := 'trialing';
    new.trial_ends_at := old.free_until;
    new.free_until := null;
    new.current_period_start := null;
    new.current_period_end := null;
    new.next_charge_at := null;
    new.grace_ends_at := null;
  end if;
  return new;
end;
$function$;
