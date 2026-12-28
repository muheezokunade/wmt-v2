-- private.unpark_space(p_space uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222270000_close_group.sql
--   20270222940000_fee_deadline.sql

CREATE OR REPLACE FUNCTION private.unpark_space(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.spaces;
  v_now timestamptz := private.rules_now();
  v_closed interval;
  v_requests uuid[];
  v_from date;
  v_to date;
begin
  select * into s from public.spaces where id = p_space;
  -- In hours, for the same reason as the parking.
  v_closed := make_interval(secs => extract(epoch from v_now - coalesce(s.paused_at, v_now)));
  update public.spaces set status = 'active', paused_at = null, closed_by_owner = false where id = p_space;

  -- Every day that was still open when it closed, up to today, wherever each member is: free, like Eid.
  select min(case when private.lock_at(p_space, m.user_id, d.day - 1) > s.paused_at then d.day - 1 else d.day end), max((v_now at time zone d.tz)::date) into v_from, v_to
    from public.memberships m
    cross join lateral (select z.tz, (coalesce(s.paused_at, v_now) at time zone z.tz)::date as day from (select private.member_time_zone(p_space, m.user_id) as tz) z) d
   where m.space_id = p_space and m.status = 'active';
  insert into public.free_days (space_id, day, reason, created_by)
  select p_space, x::date, 'Group paused', private.current_user_id() from generate_series(v_from, v_to, interval '1 day') x
  on conflict do nothing;

  select coalesce(array_agg(id), '{}') into v_requests from public.extension_requests where space_id = p_space and status = 'pending';
  update public.subscriptions
     set trial_ends_at = private.unpark(trial_ends_at, v_closed), next_charge_at = private.unpark(next_charge_at, v_closed), grace_ends_at = private.unpark(grace_ends_at, v_closed), unpaid_since = private.unpark(unpaid_since, v_closed),
         current_period_end = current_period_end + v_closed, free_until = free_until + v_closed
   where space_id = p_space and status not in ('ended', 'blocked');
  update public.membership_exits set access_until = private.unpark(access_until, v_closed) where space_id = p_space and ended_at is null;
  update public.miss_items set due_at = due_at + v_closed where space_id = p_space and status = 'open';
  -- A longer paid period normally means the fee was paid, which closes a request for more time (D-20). Not here.
  update public.extension_requests set status = 'pending', decided_at = null, deadline = private.unpark(deadline, v_closed) where id = any (v_requests);
  update public.pardon_requests set created_at = private.unpark(created_at, v_closed) where space_id = p_space and status = 'open';

  return jsonb_build_object('paused_at', s.paused_at, 'free_from', v_from, 'free_to', v_to);
end;
$function$;
