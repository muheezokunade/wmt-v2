-- public.platform_open_space(p_space uuid, p_reason text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221540000_mt05_platform_console.sql

CREATE OR REPLACE FUNCTION public.platform_open_space(p_space uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.spaces := private.platform_space(p_space, p_reason);
  v_now timestamptz := private.rules_now();
  v_closed interval;
  v_requests uuid[];
  v_from date;
  v_to date;
begin
  if s.status <> 'suspended' then raise exception 'not_paused' using errcode = 'P0001'; end if;
  -- In hours, for the same reason as the parking.
  v_closed := make_interval(secs => extract(epoch from v_now - coalesce(s.paused_at, v_now)));
  update public.spaces set status = 'active', paused_at = null where id = p_space;

  -- Every day that was still open when it closed, up to today, wherever each member is: free, like Eid.
  select min(case when private.lock_at(p_space, m.user_id, d.day - 1) > s.paused_at then d.day - 1 else d.day end), max((v_now at time zone d.tz)::date) into v_from, v_to
    from public.memberships m
    cross join lateral (select z.tz, (coalesce(s.paused_at, v_now) at time zone z.tz)::date as day from (select private.member_time_zone(p_space, m.user_id) as tz) z) d
   where m.space_id = p_space and m.status = 'active';
  insert into public.free_days (space_id, day, reason, created_by)
  select p_space, x::date, 'Space paused', private.current_user_id() from generate_series(v_from, v_to, interval '1 day') x
  on conflict do nothing;

  select coalesce(array_agg(id), '{}') into v_requests from public.extension_requests where space_id = p_space and status = 'pending';
  update public.subscriptions
     set trial_ends_at = private.unpark(trial_ends_at, v_closed), next_charge_at = private.unpark(next_charge_at, v_closed), grace_ends_at = private.unpark(grace_ends_at, v_closed),
         current_period_end = current_period_end + v_closed
   where space_id = p_space and status not in ('ended', 'blocked');
  update public.membership_exits set access_until = private.unpark(access_until, v_closed) where space_id = p_space and ended_at is null;
  update public.miss_items set due_at = due_at + v_closed where space_id = p_space and status = 'open';
  -- A longer paid period normally means the fee was paid, which closes a request for more time (D-20). Not here.
  update public.extension_requests set status = 'pending', decided_at = null, deadline = private.unpark(deadline, v_closed) where id = any (v_requests);
  update public.pardon_requests set created_at = private.unpark(created_at, v_closed) where space_id = p_space and status = 'open';

  perform private.platform_did(p_space, 'platform.opened', p_reason, 'Your Space is open again',
    s.name || ' is open again. The days it was paused don’t count for anyone, and every open deadline has moved on by the same time.',
    jsonb_build_object('paused_at', s.paused_at, 'free_from', v_from, 'free_to', v_to));
  return public.platform_spaces();
end;
$function$;
