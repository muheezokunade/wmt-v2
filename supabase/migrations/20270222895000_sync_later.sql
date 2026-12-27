-- SYNC-LATER part A (Muheez and Reviewer, #830, 27 Dec): ticks reach us later, as the old app allowed. A tick made before a
-- day's lock counts if it reaches us within 14 days of that lock (it was 2 hours). Database only; nothing on screen changes.
--
-- 1. private.task_days_lock: 2 hours become 14 days, for ticks made before the lock only. A tick made after the lock is
--    refused as before. (The phone's own clock is part B; until then the time the phone sends is believed, as in the old app.)
-- 2. set_task_done: something overdue no longer refuses a late tick for a day that has already locked, or the tick that would
--    clear that missed day could never get in. Today's ticks are still blocked as before, and a day that was blocked at its
--    own lock still closes as missed (DEC-21), so nothing slips past.
-- 3. When late ticks turn a missed day into one that counts, the later days that were missed only because that day blocked
--    them are put right as "Undo a missed day" does it: private.undo_day's two steps are now shared, not copied.
-- 4. What was owed: the close already cancels open and submitted items and refunds a bail-out when the day counts; anything
--    confirmed stays. The member and the buddy get the two notices "Undo a missed day" sends.
-- 5. A late change never costs anyone (Reviewer, c598): if a change that reaches us after the lock would turn a met or perfect
--    day into a missed one, it's refused with day_locked and the day stays as it was (raised after the close, so nothing
--    half-lands). This holds from the first minute after the lock.
--
-- Bodies patched from the live ones (20270221454000 for the lock, 20270222060000 and later for undo and set_task_done).
-- Undo by itself: scripts/oneoff/2026-12-27-sync-later-undo.sql puts the four bodies back as they were.

-- 1 ---------------------------------------------------------------------------------------------------------------------------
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
  -- cutoff (the old app's rule). Older days reopen only through I slept off.
  if v_now >= v_lock and (new.ticked_at >= v_lock or v_now >= v_lock + interval '14 days')
     and not private.slept_off_open(new.space_id, new.owner_id, new.day, v_now) then
    raise exception 'day_locked' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;

-- 3, shared: which later days this day blocked (worked out before its items are cancelled) --------------------------------
create or replace function private.days_blocked_by(p_space uuid, p_user uuid, p_day date)
 returns jsonb
 language sql
 stable security definer
 set search_path to ''
as $function$
  -- Whoever owed something for it (the member, and the buddy for the buddy note), on a missed day whose lock found that
  -- item overdue.
  select coalesce(jsonb_agg(jsonb_build_object('user', r.user_id, 'day', r.day) order by r.day, r.user_id), '[]'::jsonb)
    from (select distinct owner_id from public.miss_items where space_id = p_space and member_id = p_user and day = p_day) o
    join public.day_results r on r.space_id = p_space and r.user_id = o.owner_id and r.day > p_day and r.status = 'missed' and r.blocked
   where exists (select 1 from private.overdue_items(p_space, r.user_id, private.lock_at(p_space, r.user_id, r.day)) i
                   join public.miss_items m on m.id = i.id
                  where m.member_id = p_user and m.day = p_day);
$function$;

-- 3, shared: put those days right, unless something else still blocks them ---------------------------------------------------
create or replace function private.follow_blocked(p_space uuid, p_blocked jsonb, p_reason text, p_by uuid, p_batch uuid)
 returns date[]
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_next record;
  v_kept date[] := '{}';
begin
  for v_next in select (x ->> 'user')::uuid as user_id, (x ->> 'day')::date as day from jsonb_array_elements(p_blocked) x loop
    -- Already undone on the way here, still blocked by something else, or with the pardon panel: left alone.
    continue when not exists (select 1 from public.day_results where space_id = p_space and user_id = v_next.user_id and day = v_next.day and status = 'missed')
      or exists (select 1 from private.overdue_items(p_space, v_next.user_id, private.lock_at(p_space, v_next.user_id, v_next.day)))
      or exists (select 1 from public.pardon_requests where space_id = p_space and member_id = v_next.user_id and day = v_next.day and status = 'open');
    if v_next.user_id = p_by then
      v_kept := v_kept || v_next.day;                        -- nobody undoes their own, not even this way
    else
      v_kept := v_kept || private.undo_day(p_space, v_next.user_id, v_next.day, p_reason, p_by, p_batch, true);
    end if;
  end loop;
  return v_kept;
end;
$function$;

create or replace function private.undo_day(p_space uuid, p_user uuid, p_day date, p_reason text, p_by uuid, p_batch uuid, p_followed boolean)
 returns date[]
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_blocked jsonb := private.days_blocked_by(p_space, p_user, p_day);   -- before its items are cancelled
begin
  insert into public.missed_day_undos (space_id, user_id, day, undone_at, batch, followed)
  values (p_space, p_user, p_day, private.rules_now(), p_batch, p_followed);
  perform private.close_member_day(p_space, p_user, p_day);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, p_by, 'missed_day.undone', 'day_results', p_user,
          jsonb_build_object('day', p_day, 'followed', p_followed, 'batch', p_batch)
            || case when p_followed then '{}'::jsonb else jsonb_build_object('reason', p_reason) end);
  return private.follow_blocked(p_space, v_blocked, p_reason, p_by, p_batch);
end;
$function$;

-- 4, shared: the two notices "Undo a missed day" sends, for a list of {user, day} ----------------------------------------------
create or replace function private.tell_days_cleared(p_space uuid, p_days jsonb, p_owed uuid[], p_key text)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  -- One notice each, however many days.
  perform private.queue_notification(p_space, d.user_id, 'system', 'A missed day was undone',
            left(case when d.n = 1 then to_char(d.first_day, 'Dy FMDD Mon') || ' no longer counts as missed'
                      else d.n || ' days from ' || to_char(d.first_day, 'Dy FMDD Mon') || ' no longer count as missed' end
                 || '. Your streak is kept, and what was owed for ' || case when d.n = 1 then 'it' else 'them' end || ' is cancelled.', 200),
            '/today', 'miss-undone:' || p_key || ':' || d.user_id, true)
     from (select (x ->> 'user')::uuid as user_id, count(distinct (x ->> 'day')::date) as n, min((x ->> 'day')::date) as first_day
             from jsonb_array_elements(p_days) x group by 1) d;

  -- UNDO-TELLS-BUDDY: and whoever still owed a voice note for one of those days.
  perform private.queue_notification(p_space, d.owner_id, 'system',
            case when d.n = 1 then 'Voice note cleared for ' || to_char(d.first_day, 'Dy FMDD Mon') else d.n || ' voice notes cleared' end,
            case when d.n = 1 then 'You no longer owe it. It was for your buddy''s missed day.'
                 else 'You no longer owe them. They were for missed days from ' || to_char(d.first_day, 'Dy FMDD Mon') || '.' end,
            '/today', 'miss-undone-note:' || p_key || ':' || d.owner_id)
     from (select i.owner_id, count(*) as n, min(i.day) as first_day
             from public.miss_items i
            where i.id = any (p_owed) and i.status = 'void' and i.submitted_at is null
            group by i.owner_id) d;
end;
$function$;

create or replace function public.undo_missed_day(p_space uuid, p_user uuid, p_day date, p_reason text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_admin uuid := private.current_user_id();
  v_reason text := btrim(coalesce(p_reason, ''));
  v_batch uuid := gen_random_uuid();
  v_kept date[];
  v_owed uuid[];
begin
  perform private.require_admin(p_space);
  if p_user = v_admin then raise exception 'own_day' using errcode = '42501'; end if;
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if char_length(v_reason) < 10 then raise exception 'reason_too_short' using errcode = '22023'; end if;
  if char_length(v_reason) > 500 then raise exception 'reason_too_long' using errcode = '22023'; end if;
  perform private.lock_member_day(p_space, p_user, p_day);
  if not exists (select 1 from public.day_results where space_id = p_space and user_id = p_user and day = p_day and status = 'missed') then
    raise exception 'not_missed' using errcode = 'P0001';
  end if;
  if p_day < private.member_date(p_space, p_user) - 31 then raise exception 'too_old' using errcode = 'P0001'; end if;
  if exists (select 1 from public.pardon_requests where space_id = p_space and member_id = p_user and day = p_day and status = 'open') then
    raise exception 'pardon_open' using errcode = 'P0001';
  end if;

  -- UNDO-TELLS-BUDDY: the buddy notes nobody had sent yet, for this day and the ones that may come undone with it.
  select coalesce(array_agg(i.id), '{}') into v_owed from public.miss_items i
   where i.space_id = p_space and i.day >= p_day and i.kind = 'buddy_note' and i.status = 'open';

  v_kept := private.undo_day(p_space, p_user, p_day, v_reason, v_admin, v_batch, false);

  perform private.tell_days_cleared(p_space,
    (select coalesce(jsonb_agg(jsonb_build_object('user', u.user_id, 'day', u.day)), '[]'::jsonb)
       from public.missed_day_undos u where u.space_id = p_space and u.batch = v_batch),
    v_owed, v_batch::text);

  return jsonb_build_object('kept_own', (select coalesce(jsonb_agg(distinct k), '[]'::jsonb) from unnest(v_kept) k), 'undone', (
    select jsonb_agg(jsonb_build_object('user_id', u.user_id, 'first_name', p.first_name, 'day', u.day, 'followed', u.followed) order by u.followed, u.day, p.first_name)
      from public.missed_day_undos u join public.profiles p on p.id = u.user_id
     where u.space_id = p_space and u.batch = v_batch));
end;
$function$;

-- 2 and 3 ---------------------------------------------------------------------------------------------------------------------
create or replace function public.set_task_done(p_task uuid, p_day date, p_done boolean, p_mutation uuid, p_ticked_at timestamp with time zone default null::timestamp with time zone)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_user uuid := private.current_user_id();
  v_task public.tasks;
  v_at timestamptz := least(coalesce(p_ticked_at, private.rules_now()), private.rules_now());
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
  return jsonb_build_object('day', p_day, 'done', v_done, 'total', v_total,
                            'pct', case when v_total = 0 then 0 else floor(v_done * 100.0 / v_total) end);
end;
$function$;

revoke all on function private.days_blocked_by(uuid, uuid, date) from public, anon, authenticated;
revoke all on function private.follow_blocked(uuid, jsonb, text, uuid, uuid) from public, anon, authenticated;
revoke all on function private.tell_days_cleared(uuid, jsonb, uuid[], text) from public, anon, authenticated;
