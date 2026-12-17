-- AUD-01 (re-audit, 17 Dec): backdated ticks.
-- set_task_done trusted the phone's ticked_at, and the referee let a pre-cutoff time through for 14 days,
-- so a tick sent 3 days later and stamped 21:00 turned a missed day perfect. From here:
--   1. A tick stamped before the cutoff counts only if it syncs within 2 hours of that day's lock.
--   2. "Overdue" is judged at rules_now(), when the tick reaches us, not at the claimed time.
--   3. Older days reopen only through I slept off (D-21), as before.
-- Both functions are otherwise as 20270221440000 (task_days_lock) and 20270221220000 (set_task_done) left them.

create or replace function private.task_days_lock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := private.rules_now();
  v_lock timestamptz := private.lock_at(new.space_id, new.owner_id, new.day);
begin
  if new.ticked_at > v_now then
    new.ticked_at := v_now;                       -- a phone's clock can't tick in the future
  end if;
  if new.day > (v_now at time zone private.member_time_zone(new.space_id, new.owner_id))::date then
    raise exception 'day_not_started' using errcode = 'P0001';
  end if;
  -- AUD-01: a tick that says it was made before the cutoff is believed only if it reaches us within
  -- 2 hours of the cutoff. Older days reopen only through I slept off.
  if v_now >= v_lock and (new.ticked_at >= v_lock or v_now >= v_lock + interval '2 hours')
     and not private.slept_off_open(new.space_id, new.owner_id, new.day, v_now) then
    raise exception 'day_locked' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function public.set_task_done(p_task uuid, p_day date, p_done boolean, p_mutation uuid,
                                     p_ticked_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_task public.tasks;
  v_at timestamptz := least(coalesce(p_ticked_at, private.rules_now()), private.rules_now());
  v_lock_at timestamptz;
  v_total integer;
  v_done integer;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into v_task from public.tasks where id = p_task and owner_id = v_user;
  if v_task.id is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  -- C5: while a missed-day item is overdue, ticking is blocked. AUD-01: judged when the tick reaches us,
  -- not at the time the phone claims, so a tick stamped before a deadline can't slip past it.
  if exists (select 1 from private.overdue_items(v_task.space_id, v_user, private.rules_now())) then
    raise exception 'ticking_blocked' using errcode = 'P0001';
  end if;
  if not exists (select 1 from private.tasks_on(v_task.space_id, v_user, p_day) t where t.id = p_task)
     and not exists (select 1 from private.bonus_on(v_task.space_id, v_user, p_day) t where t.id = p_task) then
    raise exception 'task_not_on_day' using errcode = 'P0001';
  end if;

  v_lock_at := private.lock_at(v_task.space_id, v_user, p_day);
  perform private.lock_member_day(v_task.space_id, v_user, p_day);
  if not exists (select 1 from public.task_days where mutation_id = p_mutation) then
    insert into public.task_days as d (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
    values (v_task.space_id, p_task, v_user, p_day, p_done, v_at, p_mutation)
    on conflict (task_id, day) do update
      set done = excluded.done, ticked_at = excluded.ticked_at, synced_at = now(), mutation_id = excluded.mutation_id
      where d.ticked_at <= excluded.ticked_at;
    -- Re-evaluate a legitimate offline tick even if the scheduled closer has
    -- not yet produced a visible result. Ignore stale writes and duplicate mutations.
    if found and ((v_at < v_lock_at and private.rules_now() >= v_lock_at)
      or exists (select 1 from public.day_results
                 where space_id = v_task.space_id and user_id = v_user and day = p_day)) then
      perform private.close_member_day(v_task.space_id, v_user, p_day);
    end if;
  end if;

  select count(*), count(*) filter (where d.done) into v_total, v_done
    from private.tasks_on(v_task.space_id, v_user, p_day) t
    left join public.task_days d on d.task_id = t.id and d.day = p_day;
  return jsonb_build_object('day', p_day, 'done', v_done, 'total', v_total,
                            'pct', case when v_total = 0 then 0 else floor(v_done * 100.0 / v_total) end);
end;
$$;
