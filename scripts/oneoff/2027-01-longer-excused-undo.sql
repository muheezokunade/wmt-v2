-- Undo LONGER-EXCUSED (20270222997600) by itself, after its app code is reverted. Run as a one-off.
-- It refuses, changing nothing, if any period runs longer than 15 days (they were made with the longer choice): end or
-- shorten those first, with the member. Periods whose end was put back keep their days; only the flag goes.
-- Afterwards the functions (set_task_done included), grants, the table's check and the notice sweep are as before 997600.
\set ON_ERROR_STOP on
begin;
do $$
begin
  if exists (select 1 from public.excused_periods where ends_on > starts_on + 15) then
    raise exception 'LONGER-EXCUSED undo: a period runs longer than 15 days; end or shorten it first';
  end if;
end $$;
-- set_task_done as before: its own steps again, not the shared ones.
CREATE OR REPLACE FUNCTION public.set_task_done(p_task uuid, p_day date, p_done boolean, p_mutation uuid, p_ticked_at timestamp with time zone DEFAULT NULL::timestamp with time zone, p_phone_now timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_task public.tasks;
  -- SYNC-LATER part B: the phone says what its clock reads now, so its tick time is moved by the same difference. A wrong
  -- clock then neither loses an honest tick nor lets in a late one.
  v_at timestamptz := least(coalesce(p_ticked_at + case when abs(extract(epoch from private.rules_now() - p_phone_now)) > 300
                                                          then private.rules_now() - p_phone_now else interval '0' end,
                                       private.rules_now()), private.rules_now());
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
    left join public.task_days d on d.task_id = t.id and d.day = p_day
   where t.builtin is null or not private.prayers_apart_on(v_task.space_id, p_day);   -- PRAYERS-APART
  -- SYNC-LATER part B: and the day as it now stands, once it has closed, for the phone to say "The day counts now".
  return jsonb_build_object('day', p_day, 'done', v_done, 'total', v_total,
                            'pct', case when v_total = 0 then 0 else floor(v_done * 100.0 / v_total) end,
                            'status', (select status from public.day_results where space_id = v_task.space_id and user_id = v_user and day = p_day));
end;
$function$
;
drop function private.late_change_after(uuid, uuid, date, jsonb, text, text);
drop function private.late_change_before(uuid, uuid, date);
drop function public.decline_reopen_excused();
drop function public.my_excused_options();
drop function public.reopen_excused(date);
drop function private.excused_reopenable(uuid, date);
drop function public.extend_excused(date, boolean);
drop function public.start_excused(date, boolean);
create function public.start_excused(p_back_on date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_today date;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if (select gender from public.profiles where id = v_user) is distinct from 'sister' then
    raise exception 'sisters_only' using errcode = '42501';
  end if;
  v_today := private.member_today(v_user);
  if p_back_on is null or p_back_on <= v_today or p_back_on > v_today + 15 then
    raise exception 'bad_back_date' using errcode = '22023';
  end if;
  -- EXCUSED-OVERLAP: one start or end at a time per account, so the check below sees every other one.
  perform private.lock_excused(v_user);
  if private.is_excused(v_user, v_today) then
    raise exception 'already_excused' using errcode = 'P0001';
  end if;
  begin
    insert into public.excused_periods (user_id, starts_on, ends_on) values (v_user, v_today, p_back_on);
  exception when exclusion_violation then
    -- A period that starts later than her today (she moved to a zone where it's still the day before).
    raise exception 'already_excused' using errcode = 'P0001';
  end;
  return jsonb_build_object('ends_on', p_back_on);
end;
$function$

;
revoke all on function public.start_excused(date) from public, anon;
grant execute on function public.start_excused(date) to authenticated, service_role;
drop trigger excused_periods_length on public.excused_periods;
drop function private.excused_length_check();
alter table public.excused_periods drop constraint excused_periods_check;
alter table public.excused_periods add constraint excused_periods_check check (ends_on > starts_on and ends_on <= starts_on + 15);
alter table public.excused_periods drop column long, drop column reopened, drop column reopen_declined;
drop function private.excused_most_days(boolean);
drop table private.excused_settings;
do $$
declare
  f regprocedure := 'private.queue_due_notifications()'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_from integer := position('    -- LONGER-EXCUSED: the last day of her excused days' in v_old);
  v_to integer := position('    -- NEWCOMERS: "Save and finish later" and never back.' in v_old);
begin
  if v_from = 0 or v_to <= v_from then raise exception 'LONGER-EXCUSED undo: the notice sweep has changed; take its reminder out by hand'; end if;
  execute substr(v_old, 1, v_from - 1) || substr(v_old, v_to);
end $$;
commit;
