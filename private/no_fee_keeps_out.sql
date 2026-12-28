-- private.no_fee_keeps_out()
-- Can run it: only other database functions
-- Trigger: subscriptions_no_fee on subscriptions
-- Migrations that create or patch it:
--   20270222930000_no_fee.sql

CREATE OR REPLACE FUNCTION private.no_fee_keeps_out()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists (select 1 from private.fee_free f where f.space_id = new.space_id and f.user_id = new.user_id) then return new; end if;
  if tg_op = 'INSERT' then
    if new.status in ('cancelled', 'ended') then return new; end if;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (new.space_id, null, 'subscription.not_started_no_fee', 'profiles', new.user_id, jsonb_build_object('status', new.status));
    return null;
  end if;
  if old.status in ('cancelled', 'ended') and new.status not in ('cancelled', 'ended') then
    new.status := old.status;
    new.next_charge_at := null;
  end if;
  return new;
end;
$function$;
