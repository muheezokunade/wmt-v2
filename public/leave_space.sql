-- public.leave_space(p_space uuid, p_until timestamp with time zone)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222260000_leave_group.sql

CREATE OR REPLACE FUNCTION public.leave_space(p_space uuid, p_until timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  l jsonb;
  v_until timestamptz;
  v_sub uuid;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  -- One leave at a time for a person: two at once, from their last two groups, would leave them with none.
  perform pg_advisory_xact_lock(hashtext('leave_space'), hashtext(v_user::text));
  perform pg_advisory_xact_lock(hashtext('cancel_membership'), hashtext(v_user::text || p_space::text));
  perform 1 from public.subscriptions where space_id = p_space and user_id = v_user and status not in ('cancelled', 'ended') for update;
  l := private.leaving(p_space, v_user);
  if l ->> 'why' is not null then raise exception '%', l ->> 'why' using errcode = 'P0001'; end if;
  v_until := (l ->> 'until')::timestamptz;
  if v_until is distinct from p_until then raise exception 'date_changed' using errcode = 'P0001'; end if;

  if v_until is null then
    update public.subscriptions set status = 'ended', ended_at = v_now, cancelled_at = coalesce(cancelled_at, v_now), cancel_at_period_end = true, next_charge_at = null
     where space_id = p_space and user_id = v_user and status not in ('cancelled', 'ended');
    perform private.left_group(p_space, v_user);
  else
    update public.subscriptions set status = 'cancelled', cancel_at_period_end = true, cancelled_at = v_now, next_charge_at = null
     where space_id = p_space and user_id = v_user and status not in ('cancelled', 'ended') returning id into v_sub;
    insert into public.membership_exits (space_id, user_id, subscription_id, cancelled_at, access_until, in_trial, days_remaining, amount_kobo, voice_notes, left_group)
    values (p_space, v_user, v_sub, v_now, v_until, false,
            greatest(0, (v_until at time zone private.member_time_zone(p_space, v_user))::date - private.member_date(p_space, v_user)), 0, 0, true);
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, 'membership.leave', 'spaces', p_space, jsonb_build_object('until', v_until));
  return l;
end;
$function$;
