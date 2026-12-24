-- private.end_cancelled_memberships()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270131090000_cancel_membership.sql
--   20270222260000_leave_group.sql
--   20270222285000_money_after_stopping.sql

CREATE OR REPLACE FUNCTION private.end_cancelled_memberships()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  e record;
  v_count integer := 0;
begin
  for e in
    select x.id, x.space_id, x.user_id, x.subscription_id, x.left_group
      from public.membership_exits x
      join public.subscriptions s on s.id = x.subscription_id and s.status = 'cancelled'
     where x.ended_at is null and x.access_until <= private.rules_now()
     for update of x
  loop
    update public.subscriptions set status = 'ended' where id = e.subscription_id;
    if exists (select 1 from public.subscriptions s where s.space_id = e.space_id and s.user_id = e.user_id
                  and s.status not in ('cancelled', 'ended')) then
      null;   -- paid again since: they stay
    elsif e.left_group then
      perform private.left_group(e.space_id, e.user_id);
    else
      update public.memberships set status = 'left', updated_at = now()
       where space_id = e.space_id and user_id = e.user_id and status = 'active' and role = 'member';
    end if;
    update public.membership_exits set ended_at = private.rules_now() where id = e.id;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (e.space_id, null, 'subscription.ended', 'subscriptions', e.subscription_id, jsonb_build_object('exit_id', e.id));
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$function$;
