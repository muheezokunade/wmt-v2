-- END-PAUSE (Reviewer, #830 26 Dec 23:21; the plan in docs/design/end-pause-plan.md). An admin can start a pause for a
-- member, but nobody could end one that had started. Now an admin can:
--   * before it starts: cancel it, as if it never was (the existing cancel path moves the fee back, books the leave days
--     it gave back again, and marks the request cancelled);
--   * once it has started: end it at the end of the member's today. Today stays paused (it ran as one: no morning plan,
--     no nudge, no last call), and their actions count again from tomorrow. Days already closed as paused stay paused.
--     Their fee date moves back by the days they won't use, never before the day after the pause ends, and the leave
--     days the pause gave back after that are booked again where the month still has room.
-- The member is told; nobody else is. Audit-logged. A partial pause (some actions) ends the same way, with no fee.
-- (Number to be confirmed by the Reviewer: 004000 is the next free one he gave on 26 Dec at 23:21.)

-- The busy tables this update changes, taken together first (docs/engineering/busy-tables.md).
do $$
declare
  v_before text := current_setting('lock_timeout');
  v_until timestamptz := clock_timestamp() + interval '60 seconds';
begin
  loop
    begin
      perform set_config('lock_timeout', '2s', true);
      lock table public.pauses in access exclusive mode;
      lock table public.subscriptions in access exclusive mode nowait;
      exit;
    exception when lock_not_available then
      if clock_timestamp() > v_until then raise exception 'END-PAUSE: the tables stayed in use too long; run this update again'; end if;
      perform pg_sleep(0.1);
    end;
  end loop;
  perform set_config('lock_timeout', v_before, true);
end $$;

-- 1. What the request remembers -------------------------------------------------------------------------------------------
alter table public.pause_requests
  add column ended_early_on date,
  add column ended_from date,
  add column ended_by uuid references public.profiles (id) on delete set null;
comment on column public.pause_requests.ended_early_on is 'END-PAUSE: the day an admin ended it early (end_day is then that day); null otherwise.';
comment on column public.pause_requests.ended_from is 'END-PAUSE: the end it had before an admin ended it early.';

-- 2. Leave days a pause gave back, booked again from a day on -------------------------------------------------------------
-- Was the body of pause_cancelled_leave_returns; that trigger now calls this, and so does ending a pause early.
create function private.return_given_back_leave(p_pause uuid, p_from date)
returns void language plpgsql security definer set search_path = '' as $$
declare
  p public.pauses;
  l public.leave_days;
  v_admin boolean := coalesce(current_setting('wmt.pause_by_admin', true), '') = 'true';
begin
  select * into p from public.pauses where id = p_pause;
  if p.id is null or not exists (select 1 from public.memberships
                                  where space_id = p.space_id and user_id = p.user_id and status = 'active') then
    return;
  end if;
  -- The same lock as book_leave, so the allowance can't be used twice at the same moment.
  perform pg_advisory_xact_lock(hashtextextended('wmt.leave:' || p.space_id || ':' || p.user_id, 0));
  for l in select * from public.leave_days
            where given_back_by = p.id and status = 'cancelled' and day >= p_from
            order by day for update
  loop
    -- Nothing to do for a day that already doesn't count, or that they have booked again since.
    continue when exists (select 1 from public.free_days where space_id = l.space_id and day = l.day)
      or exists (select 1 from public.leave_days where space_id = l.space_id and user_id = l.user_id and day = l.day and status = 'booked')
      or exists (select 1 from public.pauses where space_id = l.space_id and user_id = l.user_id and cancelled_at is null
                   and l.day between start_day and end_day);
    if private.leave_left(l.space_id, l.user_id, date_trunc('month', l.day)::date) >= 1 then
      update public.leave_days set status = 'booked', cancelled_at = null, given_back_by = null where id = l.id;
    else
      perform private.queue_notification(l.space_id, l.user_id, 'system', to_char(l.day, 'FMDy FMDD FMMon') || ' counts again',
        case when v_admin then 'Your pause ended early, and your leave for that day couldn''t be booked again: no leave days are left that month.'
             else 'You cancelled your pause, and your leave for that day couldn''t be booked again: no leave days are left that month.' end,
        '/you/grace', 'leave-not-returned:' || l.id);
    end if;
  end loop;
end $$;
revoke execute on function private.return_given_back_leave(uuid, date) from public, anon, authenticated;

create or replace function private.pause_cancelled_leave_returns()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.return_given_back_leave(new.id, private.member_date(new.space_id, new.user_id));
  return null;
end $$;

-- 3. The fee date moves back when a pause is ended early ---------------------------------------------------------------
-- As pause_moves_fee: the active or trialing subscription, row-locked; for a trial with free days, only the days from
-- free_from count. Never before the day after the pause now ends.
create function private.pause_end_moves_fee()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_sub public.subscriptions;
  v_days integer;
  v_shift interval;
  v_floor timestamptz;
begin
  if new.cancelled_at is not null or new.end_day >= old.end_day then return null; end if;
  select * into v_sub from public.subscriptions
   where space_id = new.space_id and user_id = new.user_id and status in ('active', 'trialing')
   order by created_at desc limit 1
   for update;
  if v_sub.id is null then return null; end if;
  v_days := old.end_day - new.end_day;
  if v_sub.status = 'trialing' and v_sub.free_from is not null then
    v_days := greatest(0, old.end_day - greatest(new.end_day, v_sub.free_from - 1));
  end if;
  if v_days = 0 then return null; end if;
  v_shift := make_interval(days => v_days);
  v_floor := (new.end_day + 1)::timestamp at time zone private.member_time_zone(new.space_id, new.user_id);
  update public.subscriptions
     set current_period_end = greatest(current_period_end - v_shift, v_floor),
         next_charge_at = greatest(next_charge_at - v_shift, v_floor),
         trial_ends_at = case when status = 'trialing' then greatest(trial_ends_at - v_shift, v_floor) else trial_ends_at end,
         updated_at = now()
   where id = v_sub.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (new.space_id, coalesce(private.current_user_id(), new.user_id), 'subscription.pause_ended_fee_moved_back', 'subscriptions', v_sub.id,
          jsonb_build_object('days', v_days, 'pause', new.id));
  return null;
end $$;
revoke execute on function private.pause_end_moves_fee() from public, anon, authenticated;
create trigger pauses_end_moves_fee after update of end_day on public.pauses
  for each row when (new.end_day < old.end_day) execute function private.pause_end_moves_fee();

-- 4. Ending one ------------------------------------------------------------------------------------------------------------
create function public.admin_end_pause(p_request uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_admin uuid := private.current_user_id();
  r public.pause_requests;
  v_today date;
  v_start date;
begin
  select * into r from public.pause_requests where id = p_request;
  if r.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform private.require_admin(r.space_id);
  perform private.lock_pauses(r.space_id, r.user_id);
  select * into r from public.pause_requests where id = p_request for update;
  v_today := private.member_date(r.space_id, r.user_id);
  v_start := coalesce(r.effective_from, r.start_day);
  -- Nothing to end once it ends today anyway (tomorrow counts either way), or once it has ended.
  if r.status <> 'approved' or (v_start <= v_today and r.end_day <= v_today) then raise exception 'not_running' using errcode = 'P0001'; end if;
  perform set_config('wmt.pause_by_admin', 'true', true);

  if v_start > v_today then
    -- Not started: cancelled, as if it never was. The cancel path moves the fee back and books the leave days again.
    if r.pause_id is not null then
      update public.pauses set cancelled_at = now() where id = r.pause_id and cancelled_at is null;
    end if;
    update public.pause_requests set status = 'cancelled', ended_by = v_admin, ended_from = r.end_day where id = r.id;
    perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your pause is cancelled',
      'An admin cancelled it before it started. Your actions count as normal.', '/you/grace/pause', 'pause-ended:' || r.id);
  else
    -- Started: ends with today. Tomorrow counts.
    update public.pause_requests set end_day = v_today, ended_early_on = v_today, ended_from = r.end_day, ended_by = v_admin where id = r.id;
    if r.pause_id is not null then
      update public.pauses set end_day = v_today where id = r.pause_id and cancelled_at is null;
      perform private.return_given_back_leave(r.pause_id, v_today + 1);
    end if;
    perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your pause has ended',
      left('An admin ended it. Your actions count again from tomorrow, ' || to_char(v_today + 1, 'FMDy FMDD FMMon')
           || '. Days already paused stay paused.', 200),
      '/you/grace/pause', 'pause-ended:' || r.id);
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, v_admin, case when v_start > v_today then 'pause.cancelled_by_admin' else 'pause.ended_by_admin' end, 'pause_requests', r.id,
          jsonb_build_object('member', r.user_id, 'from', v_start, 'end_was', r.end_day, 'end', least(r.end_day, v_today)));
end $$;
revoke execute on function public.admin_end_pause(uuid) from public, anon;
grant execute on function public.admin_end_pause(uuid) to authenticated;

-- 5. What the admins' list says, so the sheet can say it first ---------------------------------------------------------
do $$
declare
  f regprocedure := 'public.pause_requests_for_admin(uuid)'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_new text;
begin
  v_new := replace(v_old, $o$'member', jsonb_build_object('id', r.user_id, 'first_name', pr.first_name, 'time_zone', pr.time_zone),$o$,
$n$'member', jsonb_build_object('id', r.user_id, 'first_name', pr.first_name, 'time_zone', pr.time_zone, 'gender', pr.gender),
             -- END-PAUSE: for an approved pause that hasn't ended, the member's today and their fee date now and after ending.
             'ending', case when r.status = 'approved' and r.end_day > private.member_date(r.space_id, r.user_id) then (
               select jsonb_build_object('today', x.today,
                        'fee_now', (s.next_charge_at at time zone x.tz)::date,
                        'fee_after', (greatest(s.next_charge_at - make_interval(days =>
                                        case when coalesce(r.effective_from, r.start_day) > x.today then r.end_day - coalesce(r.effective_from, r.start_day) + 1
                                             else r.end_day - x.today end),
                                      (least(r.end_day, x.today) + 1)::timestamp at time zone x.tz) at time zone x.tz)::date)
                 from (select private.member_date(r.space_id, r.user_id) as today, private.member_time_zone(r.space_id, r.user_id) as tz) x
                 left join lateral (select s0.next_charge_at from public.subscriptions s0
                                     where s0.space_id = r.space_id and s0.user_id = r.user_id and s0.status = 'active' and r.all_actions
                                     order by s0.created_at desc limit 1) s on true) end,
             'ended_early_on', r.ended_early_on,$n$);
  if v_new = v_old then raise exception 'pause_requests_for_admin has changed: add ending by hand'; end if;
  execute v_new;
end $$;
