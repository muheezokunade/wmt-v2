-- END-PAUSE (Reviewer, #830 27 Dec 06:31, c591; Muheez: a pause can't land on the wrong member again). Nothing in the app
-- could end a pause once it had started. Now the owner or an admin can, with a reason of 10 characters or more; it is
-- logged and the member is told.
--   * A booked pause (not started): cancelled, as if it never was.
--   * A running pause, "End it from today": today stays paused, and their actions count again from tomorrow.
--   * A running pause, "It was a mistake: count the days too": as above, and each past day of the pause is closed again
--     from what they ticked. A day that would come out missed stays paused, so nobody owes anything because of an
--     admin's mistake. A pause made today that started today is cancelled as if it never was, and today counts as normal
--     (Reviewer, #830 07:09: the admin most likely sees the mistake a minute later).
-- Only the app's own steps: the pause is cancelled (pauses_move_fee moves the fee date back, pauses_cancel_request marks
-- the request, the leave it gave back is booked again), past days are closed again with private.close_member_day, and the
-- days that stay paused (today included) are put back as pauses, so pauses_move_fee moves the fee for exactly those days.
-- Excused days, leave and a pause of some actions stay as they are. A pause of some actions can be ended from today too
-- (it has no fee and nothing to close again).
-- (Number 899000: the Reviewer's, #830 27 Dec 06:31.)

-- 1. What the request remembers -------------------------------------------------------------------------------------------
alter table public.pause_requests
  add column ended_early_on date,
  add column ended_from date,
  add column ended_by uuid references public.profiles (id) on delete set null,
  add column end_reason text check (end_reason is null or char_length(end_reason) <= 500),
  add column end_counted integer;
comment on column public.pause_requests.ended_early_on is 'END-PAUSE: the day an admin ended it (end_day is then that day); null otherwise.';
comment on column public.pause_requests.ended_from is 'END-PAUSE: the end it had before an admin ended or cancelled it.';
comment on column public.pause_requests.end_counted is 'END-PAUSE: past days counted again from their ticks ("it was a mistake").';

-- 2. The leave a cancelled pause gave back: booked again only after the days that stay paused, and the words say an admin
-- ended it when one did. Patched from the live body.
do $$
declare
  f regprocedure := 'private.pause_cancelled_leave_returns()'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_new text;
begin
  v_new := replace(replace(v_old,
    'and day >= private.member_date(new.space_id, new.user_id)',
    'and day >= greatest(private.member_date(new.space_id, new.user_id),   -- END-PAUSE: after the days kept paused
                                 coalesce(nullif(current_setting(''wmt.pause_kept_until'', true), '''')::date + 1, ''-infinity''::date))'),
    $o$'You cancelled your pause, and your leave for that day couldn''t be booked again: no leave days are left that month.',$o$,
    $n$case when coalesce(current_setting('wmt.pause_kept_until', true), '') <> ''
             then 'An admin ended your pause, and your leave for that day couldn''t be booked again: no leave days are left that month.'
             else 'You cancelled your pause, and your leave for that day couldn''t be booked again: no leave days are left that month.' end,$n$);
  if v_new = v_old or position('END-PAUSE' in v_new) = 0 or position('An admin ended your pause' in v_new) = 0 then
    raise exception 'END-PAUSE: private.pause_cancelled_leave_returns has changed; update this migration';
  end if;
  execute v_new;
end $$;

-- 3. The steps, for ending and for showing first what ending would do -----------------------------------------------------
-- Returns started, counted (past days now counting) and kept (past days staying paused). The caller has checked who may,
-- and holds lock_pauses.
create function private.end_pause_steps(p_request uuid, p_mistake boolean, p_by uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.pause_requests;
  v_today date;
  v_start date;
  d date;
  v_status public.day_status;
  v_kept date[] := '{}';
  v_counted integer := 0;
  v_run date;
  v_id uuid;
  v_today_pause uuid;
  v_same_day boolean;
begin
  select * into r from public.pause_requests where id = p_request for update;
  v_today := private.member_date(r.space_id, r.user_id);
  v_start := coalesce(r.effective_from, r.start_day);
  -- Made today and started today: a mistake seen the same day.
  v_same_day := v_start = v_today
    and (coalesce(r.decided_at, r.created_at) at time zone private.member_time_zone(r.space_id, r.user_id))::date = v_today;
  if r.status <> 'approved' or r.ended_early_on is not null or r.end_day < v_today
     or (v_start <= v_today and r.end_day = v_today and not (p_mistake and (v_start < v_today or v_same_day))) then
    raise exception 'not_running' using errcode = 'P0001';
  end if;
  if p_mistake and r.pause_id is null then raise exception 'not_for_some_actions' using errcode = 'P0001'; end if;
  if p_mistake and v_start = v_today and not v_same_day then raise exception 'not_running' using errcode = 'P0001'; end if;

  -- A mistake seen the same day: cancelled as if it never was, today included. Today counts as normal.
  if p_mistake and v_same_day then
    update public.pauses set cancelled_at = now() where id = r.pause_id and cancelled_at is null;
    update public.pause_requests set status = 'cancelled', ended_by = p_by, ended_from = r.end_day, end_counted = 0 where id = r.id;
    return jsonb_build_object('started', true, 'counted', 0, 'kept', 0, 'today_counts', true);
  end if;

  -- Booked: cancelled, as if it never was.
  if v_start > v_today then
    if r.pause_id is not null then
      update public.pauses set cancelled_at = now() where id = r.pause_id and cancelled_at is null;
    end if;
    update public.pause_requests set status = 'cancelled', ended_by = p_by, ended_from = r.end_day where id = r.id;
    return jsonb_build_object('started', false, 'counted', 0, 'kept', 0);
  end if;

  -- Some actions: ends with today.
  if r.pause_id is null then
    update public.pause_requests set end_day = v_today, ended_early_on = v_today, ended_from = r.end_day, ended_by = p_by where id = r.id;
    return jsonb_build_object('started', true, 'counted', 0, 'kept', v_today - v_start);
  end if;

  -- All actions: cancelled, the past days closed again if asked, and the days that stay paused put back.
  perform set_config('wmt.pause_kept_until', v_today::text, true);
  update public.pauses set cancelled_at = now() where id = r.pause_id and cancelled_at is null;
  for d in select generate_series(v_start, v_today - 1, interval '1 day')::date loop
    if not p_mistake then
      v_kept := v_kept || d;
      continue;
    end if;
    begin
      v_status := private.close_member_day(r.space_id, r.user_id, d);
      if v_status is null or v_status::text not in ('met', 'perfect', 'no_tasks', 'free', 'leave') then
        raise exception using errcode = 'P0001', message = 'wmt_keep_paused';   -- undoes this day's close
      end if;
      v_counted := v_counted + 1;
    exception when sqlstate 'P0001' then
      if sqlerrm <> 'wmt_keep_paused' then raise; end if;
      v_kept := v_kept || d;
    end;
  end loop;
  v_kept := v_kept || v_today;                                                -- today stays paused
  -- One pause for each run of days kept. The day results of past days kept still say paused.
  v_run := null;
  for i in 1 .. cardinality(v_kept) loop
    if v_run is null then v_run := v_kept[i]; end if;
    if i = cardinality(v_kept) or v_kept[i + 1] <> v_kept[i] + 1 then
      insert into public.pauses (space_id, user_id, start_day, end_day) values (r.space_id, r.user_id, v_run, v_kept[i])
      returning id into v_id;
      if v_kept[i] = v_today then v_today_pause := v_id; end if;
      v_run := null;
    end if;
  end loop;
  update public.pause_requests
     set status = 'approved', end_day = v_today, ended_early_on = v_today, ended_from = r.end_day, ended_by = p_by,
         pause_id = v_today_pause, end_counted = case when p_mistake then v_counted end
   where id = r.id;
  perform set_config('wmt.pause_kept_until', '', true);
  return jsonb_build_object('started', true, 'counted', v_counted, 'kept', cardinality(v_kept) - 1);
end;
$$;
revoke all on function private.end_pause_steps(uuid, boolean, uuid) from public, anon, authenticated;

create function private.end_pause_fee(p_space uuid, p_user uuid)
returns date
language sql
stable security definer
set search_path = ''
as $$
  select (s.next_charge_at at time zone private.member_time_zone(p_space, p_user))::date from public.subscriptions s
   where s.space_id = p_space and s.user_id = p_user and s.status in ('active', 'trialing')
   order by s.created_at desc limit 1
$$;
revoke all on function private.end_pause_fee(uuid, uuid) from public, anon, authenticated;

-- 4. What ending would do: each way is done and undone, so the sheet says exactly what will happen ------------------------
create function public.admin_end_pause_preview(p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.pause_requests;
  v_end jsonb;
  v_mistake jsonb;
  v_fee date;
begin
  select * into r from public.pause_requests where id = p_request;
  if r.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform private.require_admin(r.space_id);
  perform private.lock_pauses(r.space_id, r.user_id);
  v_fee := private.end_pause_fee(r.space_id, r.user_id);
  begin
    v_end := private.end_pause_steps(r.id, false, null);
    v_end := v_end || jsonb_build_object('fee_after', private.end_pause_fee(r.space_id, r.user_id));
    raise exception using errcode = 'P0001', message = 'wmt_preview_undo';
  exception when sqlstate 'P0001' then
    if sqlerrm = 'not_running' then v_end := null; elsif sqlerrm <> 'wmt_preview_undo' then raise; end if;
  end;
  if r.pause_id is not null and coalesce(r.effective_from, r.start_day) <= private.member_date(r.space_id, r.user_id) then
    begin
      v_mistake := private.end_pause_steps(r.id, true, null);
      v_mistake := v_mistake || jsonb_build_object('fee_after', private.end_pause_fee(r.space_id, r.user_id));
      raise exception using errcode = 'P0001', message = 'wmt_preview_undo';
    exception when sqlstate 'P0001' then
      if sqlerrm in ('not_running', 'not_for_some_actions') then v_mistake := null; elsif sqlerrm <> 'wmt_preview_undo' then raise; end if;
    end;
  end if;
  return jsonb_build_object('today', private.member_date(r.space_id, r.user_id), 'fee_now', v_fee,
                            'end', v_end, 'mistake', v_mistake);
end;
$$;
revoke all on function public.admin_end_pause_preview(uuid) from public, anon;
grant execute on function public.admin_end_pause_preview(uuid) to authenticated;

-- 5. Ending one ------------------------------------------------------------------------------------------------------------
create function public.admin_end_pause(p_request uuid, p_mistake boolean, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := private.current_user_id();
  r public.pause_requests;
  v_today date;
  v_done jsonb;
  v_counted integer;
  v_kept integer;
begin
  select * into r from public.pause_requests where id = p_request;
  if r.id is null then raise exception 'not_found' using errcode = 'P0002'; end if;
  perform private.require_admin(r.space_id);
  if char_length(btrim(coalesce(p_reason, ''))) < 10 then raise exception 'reason_too_short' using errcode = '22023'; end if;
  if char_length(btrim(p_reason)) > 500 then raise exception 'reason_too_long' using errcode = '22023'; end if;
  perform private.lock_pauses(r.space_id, r.user_id);
  v_today := private.member_date(r.space_id, r.user_id);
  v_done := private.end_pause_steps(r.id, coalesce(p_mistake, false), v_admin);
  v_counted := (v_done ->> 'counted')::integer;
  v_kept := (v_done ->> 'kept')::integer;
  update public.pause_requests set end_reason = btrim(p_reason) where id = r.id;

  if not (v_done ->> 'started')::boolean then
    perform private.queue_notification(r.space_id, r.user_id, 'system', 'Your pause is cancelled',
      'An admin cancelled it before it started. Your actions count as normal.', '/you/grace/pause', 'pause-ended:' || r.id);
  else
    perform private.queue_notification(r.space_id, r.user_id, 'system',
      case when (v_done ->> 'today_counts')::boolean then 'Your pause is cancelled' else 'Your pause has ended' end, left(
      case when (v_done ->> 'today_counts')::boolean then 'An admin cancelled it: it was a mistake. Today counts as normal.'
           when coalesce(p_mistake, false) then
             'An admin ended it: it was a mistake. ' ||
             case when v_counted = 0 then ''
                  else v_counted || case when v_counted = 1 then ' past day now counts' else ' past days now count' end || ', from what you ticked. ' end ||
             case when v_kept = 0 then '' else v_kept || case when v_kept = 1 then ' stays paused. ' else ' stay paused. ' end end
           else 'An admin ended it. Today stays paused. ' end
      || case when (v_done ->> 'today_counts')::boolean then ''
              else 'Your actions count again from tomorrow, ' || to_char(v_today + 1, 'FMDy FMDD FMMon') || '.' end, 200),
      '/you/grace/pause', 'pause-ended:' || r.id);
  end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, v_admin,
          case when not (v_done ->> 'started')::boolean then 'pause.cancelled_by_admin'
               when (v_done ->> 'today_counts')::boolean then 'pause.cancelled_as_mistake'
               when coalesce(p_mistake, false) then 'pause.ended_as_mistake' else 'pause.ended_by_admin' end,
          'pause_requests', r.id,
          jsonb_build_object('member', r.user_id, 'from', coalesce(r.effective_from, r.start_day), 'end_was', r.end_day,
                             'end', least(r.end_day, v_today), 'counted', v_counted, 'kept', v_kept, 'reason', btrim(p_reason)));
  return v_done;
end;
$$;
revoke all on function public.admin_end_pause(uuid, boolean, text) from public, anon;
grant execute on function public.admin_end_pause(uuid, boolean, text) to authenticated;

-- 6. The check before an admin's pause is saved: how many actions the member ticked today and yesterday (counts only) -----
create function public.admin_member_ticks(p_space uuid, p_member uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date;
begin
  perform private.require_admin(p_space);
  if not exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = p_member) then
    raise exception 'not_a_member' using errcode = '22023';
  end if;
  v_today := private.member_date(p_space, p_member);
  return (select jsonb_build_object('today', count(*) filter (where d.day = v_today), 'yesterday', count(*) filter (where d.day = v_today - 1))
            from public.task_days d
           where d.space_id = p_space and d.owner_id = p_member and d.done and d.day between v_today - 1 and v_today);
end;
$$;
revoke all on function public.admin_member_ticks(uuid, uuid) from public, anon;
grant execute on function public.admin_member_ticks(uuid, uuid) to authenticated;

-- 7. What the admins' list says: the member's pronoun, and whether a pause can still be ended ---------------------------
do $$
declare
  f regprocedure := 'public.pause_requests_for_admin(uuid)'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_new text;
begin
  v_new := replace(v_old, $o$'member', jsonb_build_object('id', r.user_id, 'first_name', pr.first_name, 'time_zone', pr.time_zone),$o$,
$n$'member', jsonb_build_object('id', r.user_id, 'first_name', pr.first_name, 'time_zone', pr.time_zone, 'gender', pr.gender),
             -- END-PAUSE: the member's today while it can still be ended (running, booked, or "a mistake" on its last day).
             'ending', case when r.status = 'approved' and r.ended_early_on is null
                                 and (r.end_day > private.member_date(r.space_id, r.user_id)
                                      or (r.end_day = private.member_date(r.space_id, r.user_id) and r.pause_id is not null
                                          and (coalesce(r.effective_from, r.start_day) < r.end_day
                                               or (coalesce(r.decided_at, r.created_at) at time zone private.member_time_zone(r.space_id, r.user_id))::date = r.end_day)))
                            then jsonb_build_object('today', private.member_date(r.space_id, r.user_id)) end,
             'ended_early_on', r.ended_early_on, 'end_counted', r.end_counted,$n$);
  if v_new = v_old then raise exception 'END-PAUSE: pause_requests_for_admin has changed; update this migration'; end if;
  execute v_new;
end $$;

-- 8. The prayers' first day, in the evening (Reviewer, #830 07:17, c602 point 2; here so that #949 doesn't restart).
do $$
declare
  f regprocedure := 'private.queue_due_notifications()'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_mark text := '      -- 8pm nudge if under 50%: 8pm to 9pm.';
  v_new text;
begin
  v_new := replace(v_old, v_mark, $b$      -- FIRST-PRAYERS (Reviewer, c602): on the prayers' first day the evening notices count only their own actions,
      -- so neither is sent once those are enough, and "You need 4 more" never counts a prayer.
      if v_local::time >= time '20:00' and private.is_first_prayer_day(m.space_id, m.user_id, v_day) then
        select count(*) filter (where t.builtin is null), count(*) filter (where t.builtin is null and d.done) into v_total, v_done
          from private.tasks_on(m.space_id, m.user_id, v_day) t
          left join public.task_days d on d.task_id = t.id and d.day = v_day;
        v_need := greatest(1, ceil(v_standard * v_total / 100.0)::int - v_done);
      end if;
$b$ || v_mark);
  if v_new = v_old then raise exception 'END-PAUSE: private.queue_due_notifications has changed; update this migration'; end if;
  execute v_new;
end $$;
