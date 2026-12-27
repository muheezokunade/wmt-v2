-- private.end_pause_steps(p_request uuid, p_mistake boolean, p_by uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222899000_end_pause.sql

CREATE OR REPLACE FUNCTION private.end_pause_steps(p_request uuid, p_mistake boolean, p_by uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$;
