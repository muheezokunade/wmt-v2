-- SYNC-LATER part B (#830, 27 Dec, c584 points 5 to 7): the phone's clock, and what admins see.
-- 5. set_task_done takes p_phone_now, the phone's clock when it sends. The tick's time is moved by the difference from ours,
--    so a wrong clock neither loses an honest tick nor lets in a late one. Only such a tick gets part A's 14 days; an app
--    that doesn't send it (an older version) keeps the 2 hours. It also returns the day's status once closed.
-- 7. missed_days_for_admin adds "late": ticks that reached us after their day's lock, by member and day, for 90 days: how
--    many, made at (first and last) and arrived at. Worked out from task_days (synced_at is when a tick reached us), so
--    there's no new table to prune; the member's own download already has task_days.
-- Needs 20270222895000 first. Undo by itself: scripts/oneoff/2026-12-27-sync-later-b-undo.sql.

drop function public.set_task_done(uuid, date, boolean, uuid, timestamp with time zone);

create function public.set_task_done(p_task uuid, p_day date, p_done boolean, p_mutation uuid, p_ticked_at timestamp with time zone default null::timestamp with time zone, p_phone_now timestamp with time zone default null::timestamp with time zone)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_user uuid := private.current_user_id();
  v_task public.tasks;
  -- SYNC-LATER part B: the phone says what its clock reads now, so its tick time is moved by the same difference. A wrong
  -- clock then neither loses an honest tick nor lets in a late one.
  v_at timestamptz := least(coalesce(p_ticked_at + coalesce(private.rules_now() - p_phone_now, interval '0'), private.rules_now()), private.rules_now());
  v_lock_at timestamptz;
  v_total integer;
  v_done integer;
  v_was_missed boolean := false;
  v_blocked jsonb;
  v_owed uuid[];
  v_status public.day_status;
  v_before public.day_status;
  v_batch uuid;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into v_task from public.tasks where id = p_task and owner_id = v_user;
  if v_task.id is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  -- SYNC-LATER part B: only a tick whose time has been checked against the phone's clock gets 14 days; the lock trigger reads this.
  perform set_config('wmt.tick_clock', case when p_phone_now is null then '' else 'checked' end, true);
  v_lock_at := private.effective_lock_at(v_task.space_id, v_user, p_day);
  -- C5: while a missed-day item is overdue, ticking is blocked. AUD-01: judged when the tick reaches us, not at the time the
  -- phone claims. SYNC-LATER: only for a day that hasn't locked yet. A late tick for a locked day gets in; that day still
  -- closes as missed if it was blocked at its own lock (DEC-21).
  if private.rules_now() < v_lock_at
     and exists (select 1 from private.overdue_items(v_task.space_id, v_user, private.rules_now())) then
    raise exception 'ticking_blocked' using errcode = 'P0001';
  end if;
  if not exists (select 1 from private.tasks_on(v_task.space_id, v_user, p_day) t where t.id = p_task)
     and not exists (select 1 from private.bonus_on(v_task.space_id, v_user, p_day) t where t.id = p_task) then
    raise exception 'task_not_on_day' using errcode = 'P0001';
  end if;

  perform private.lock_member_day(v_task.space_id, v_user, p_day);
  -- SYNC-LATER: after the lock, the day as it stands before this change (closed now if the closer hasn't reached it yet).
  if private.rules_now() >= v_lock_at then
    select status into v_before from public.day_results where space_id = v_task.space_id and user_id = v_user and day = p_day;
    if not found then
      v_before := private.close_member_day(v_task.space_id, v_user, p_day);
    end if;
  end if;
  -- A missed day that late ticks may turn round: what it blocked, and the buddy notes still owed, are read before the close
  -- cancels its items.
  if v_before = 'missed' then
    v_was_missed := true;
    v_blocked := private.days_blocked_by(v_task.space_id, v_user, p_day);
    select coalesce(array_agg(i.id), '{}') into v_owed from public.miss_items i
     where i.space_id = v_task.space_id and i.day >= p_day and i.kind = 'buddy_note' and i.status = 'open';
  end if;

  if not exists (select 1 from public.task_days where mutation_id = p_mutation) then
    -- SYNC-LATER part B: synced_at is when it reached us, by the rules' own clock (what admins' "arrived at" reads).
    insert into public.task_days as d (space_id, task_id, owner_id, day, done, ticked_at, mutation_id, synced_at)
    values (v_task.space_id, p_task, v_user, p_day, p_done, v_at, p_mutation, private.rules_now())
    on conflict (task_id, day) do update
      set done = excluded.done, ticked_at = excluded.ticked_at, synced_at = excluded.synced_at, mutation_id = excluded.mutation_id
      where d.ticked_at <= excluded.ticked_at;
    -- Re-evaluate a legitimate offline tick even if the scheduled closer has
    -- not yet produced a visible result. Ignore stale writes and duplicate mutations.
    if found and ((v_at < v_lock_at and private.rules_now() >= v_lock_at)
      or exists (select 1 from public.day_results
                 where space_id = v_task.space_id and user_id = v_user and day = p_day)) then
      v_status := private.close_member_day(v_task.space_id, v_user, p_day);
      -- SYNC-LATER 5: a change that reaches us after the lock never turns a day that counted into a missed one. Raised here,
      -- it undoes this whole call: the tick, the close and anything the close did.
      -- (A day reopened by I slept off is open again, so it isn't held here.)
      if v_before in ('met', 'perfect') and v_status = 'missed'
         and not private.slept_off_open(v_task.space_id, v_user, p_day, private.rules_now()) then
        raise exception 'day_locked' using errcode = 'P0001';
      end if;
      -- SYNC-LATER: the day counts now, so the days it blocked are put right, and the member and the buddy hear it.
      if v_was_missed and v_status in ('met', 'perfect') then
        v_batch := gen_random_uuid();
        perform private.follow_blocked(v_task.space_id, v_blocked, 'Late ticks reached us', null, v_batch);
        perform private.tell_days_cleared(v_task.space_id,
          jsonb_build_array(jsonb_build_object('user', v_user, 'day', p_day))
            || (select coalesce(jsonb_agg(jsonb_build_object('user', u.user_id, 'day', u.day)), '[]'::jsonb)
                  from public.missed_day_undos u where u.space_id = v_task.space_id and u.batch = v_batch),
          v_owed, v_batch::text);
        insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
        values (v_task.space_id, null, 'day.counted_late', 'day_results', v_user,
                jsonb_build_object('day', p_day, 'to', v_status, 'batch', v_batch));
      end if;
    end if;
  end if;

  select count(*), count(*) filter (where d.done) into v_total, v_done
    from private.tasks_on(v_task.space_id, v_user, p_day) t
    left join public.task_days d on d.task_id = t.id and d.day = p_day;
  perform set_config('wmt.tick_clock', '', true);
  -- SYNC-LATER part B: and the day as it now stands, once it has closed, for the phone to say "The day counts now".
  return jsonb_build_object('day', p_day, 'done', v_done, 'total', v_total,
                            'pct', case when v_total = 0 then 0 else floor(v_done * 100.0 / v_total) end,
                            'status', (select status from public.day_results where space_id = v_task.space_id and user_id = v_user and day = p_day));
end;
$function$;

revoke all on function public.set_task_done(uuid, date, boolean, uuid, timestamp with time zone, timestamp with time zone) from public, anon;
grant execute on function public.set_task_done(uuid, date, boolean, uuid, timestamp with time zone, timestamp with time zone) to authenticated, service_role;

create or replace function private.task_days_lock()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_now timestamptz := private.rules_now();
  v_lock timestamptz := private.effective_lock_at(new.space_id, new.owner_id, new.day);
begin
  if new.ticked_at > v_now then
    new.ticked_at := v_now;                       -- a phone's clock can't tick in the future
  end if;
  if new.day > (v_now at time zone private.member_time_zone(new.space_id, new.owner_id))::date then
    raise exception 'day_not_started' using errcode = 'P0001';
  end if;
  -- AUD-01, SYNC-LATER: a tick that says it was made before the cutoff is believed if it reaches us within 14 days of the
  -- cutoff (the old app's rule). Part B: only when its time was checked against the phone's clock (set_task_done with
  -- p_phone_now); an app that doesn't send it keeps the 2 hours. Older days reopen only through I slept off.
  if v_now >= v_lock and (new.ticked_at >= v_lock
       or v_now >= v_lock + case when current_setting('wmt.tick_clock', true) = 'checked' then interval '14 days' else interval '2 hours' end)
     and not private.slept_off_open(new.space_id, new.owner_id, new.day, v_now) then
    raise exception 'day_locked' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;

-- 7 ---------------------------------------------------------------------------------------------------------------------------
create or replace function public.missed_days_for_admin(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform private.require_admin(p_space);
  return jsonb_build_object(
    'missed', (select coalesce(jsonb_agg(jsonb_build_object(
                 'day', r.day, 'pct', r.pct, 'blocked', r.blocked, 'must_missed', r.must_missed, 'reason', private.missed_reason(r),
                 'pardon_open', exists (select 1 from public.pardon_requests q where q.space_id = r.space_id and q.member_id = r.user_id and q.day = r.day and q.status = 'open'),
                 'own', r.user_id = private.current_user_id(),
                 'member', jsonb_build_object('id', r.user_id, 'first_name', p.first_name)) order by r.day desc, p.first_name, r.user_id), '[]'::jsonb)
               from public.day_results r join public.profiles p on p.id = r.user_id
              where r.space_id = p_space and r.status = 'missed' and r.day >= private.member_date(r.space_id, r.user_id) - 31),
    'undone', (with why as (select a.details ->> 'batch' as batch, a.details ->> 'reason' as reason, a.actor_id from public.audit_log a
                             where a.space_id = p_space and a.action = 'missed_day.undone' and a.details ? 'reason' and a.created_at > now() - interval '32 days')
              select coalesce(jsonb_agg(jsonb_build_object('day', u.day, 'reason', w.reason, 'followed', u.followed, 'undone_at', u.undone_at,
                 'by', a.first_name, 'member', jsonb_build_object('id', u.user_id, 'first_name', p.first_name)) order by u.undone_at desc, u.followed, u.day), '[]'::jsonb)
               from public.missed_day_undos u join public.profiles p on p.id = u.user_id left join why w on w.batch = u.batch::text left join public.profiles a on a.id = w.actor_id
              where u.space_id = p_space and u.undone_at > private.rules_now() - interval '31 days'),
    -- SYNC-LATER part B: ticks that reached us after their day's lock, by member and day, for 90 days.
    'late', (select coalesce(jsonb_agg(jsonb_build_object('day', l.day, 'ticks', l.n, 'made_from', l.made_from, 'made_to', l.made_to,
                 'arrived', l.arrived, 'status', r.status, 'member', jsonb_build_object('id', l.owner_id, 'first_name', p.first_name))
                 order by l.arrived desc, p.first_name), '[]'::jsonb)
               from (select t.owner_id, t.day, count(*)::int as n, min(t.ticked_at) as made_from, max(t.ticked_at) as made_to, max(t.synced_at) as arrived
                       from public.task_days t
                      where t.space_id = p_space and t.synced_at > private.rules_now() - interval '90 days'
                        and t.synced_at > private.lock_at(t.space_id, t.owner_id, t.day)
                      group by t.owner_id, t.day) l
               join public.profiles p on p.id = l.owner_id
               left join public.day_results r on r.space_id = p_space and r.user_id = l.owner_id and r.day = l.day));
end;
$function$;
