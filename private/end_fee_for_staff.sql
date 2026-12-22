-- private.end_fee_for_staff()
-- Can run it: only other database functions
-- Trigger: memberships_fee_exempt on memberships
-- Migrations that create or patch it:
--   20270220092000_fee_exempt_roles.sql

CREATE OR REPLACE FUNCTION private.end_fee_for_staff()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s record;
begin
  if new.role not in ('owner', 'admin') or new.status <> 'active' then return new; end if;
  for s in
    update public.subscriptions set status = 'ended', cancel_at_period_end = true, next_charge_at = null,
           cancelled_at = coalesce(cancelled_at, private.rules_now())
     where space_id = new.space_id and user_id = new.user_id and status not in ('cancelled', 'ended')
    returning id
  loop
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (new.space_id, null, 'subscription.ended_exempt', 'subscriptions', s.id, jsonb_build_object('role', new.role));
  end loop;
  return new;
end;
$function$;
