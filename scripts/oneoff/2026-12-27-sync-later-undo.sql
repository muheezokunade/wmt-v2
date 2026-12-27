-- Undo SYNC-LATER part A (20270222895000) by itself: the four bodies as they were before it, and its three helpers gone.
-- Run as one new migration with a higher number. Ticks that arrived late and counted stay counted; nothing is deleted.
begin;
CREATE OR REPLACE FUNCTION private.task_days_lock()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  -- AUD-01: a tick that says it was made before the cutoff is believed only if it reaches us within
  -- 2 hours of the cutoff. Older days reopen only through I slept off.
  if v_now >= v_lock and (new.ticked_at >= v_lock or v_now >= v_lock + interval '2 hours')
     and not private.slept_off_open(new.space_id, new.owner_id, new.day, v_now) then
    raise exception 'day_locked' using errcode = 'P0001';
  end if;
  return new;
end;
$function$

;

CREATE OR REPLACE FUNCTION private.undo_day(p_space uuid, p_user uuid, p_day date, p_reason text, p_by uuid, p_batch uuid, p_followed boolean)
 RETURNS date[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_next record;
  v_blocked jsonb;
  v_kept date[] := '{}';
begin
  -- Which days this one blocked, before its items are cancelled: whoever owed something for it (the member, and the
  -- buddy for the buddy note), on a missed day whose lock found that item overdue.
  select coalesce(jsonb_agg(jsonb_build_object('user', r.user_id, 'day', r.day) order by r.day, r.user_id), '[]'::jsonb) into v_blocked
    from (select distinct owner_id from public.miss_items where space_id = p_space and member_id = p_user and day = p_day) o
    join public.day_results r on r.space_id = p_space and r.user_id = o.owner_id and r.day > p_day and r.status = 'missed' and r.blocked
   where exists (select 1 from private.overdue_items(p_space, r.user_id, private.lock_at(p_space, r.user_id, r.day)) i
                   join public.miss_items m on m.id = i.id
                  where m.member_id = p_user and m.day = p_day);

  insert into public.missed_day_undos (space_id, user_id, day, undone_at, batch, followed)
  values (p_space, p_user, p_day, private.rules_now(), p_batch, p_followed);
  perform private.close_member_day(p_space, p_user, p_day);
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, p_by, 'missed_day.undone', 'day_results', p_user,
          jsonb_build_object('day', p_day, 'followed', p_followed, 'batch', p_batch)
            || case when p_followed then '{}'::jsonb else jsonb_build_object('reason', p_reason) end);

  for v_next in select (x ->> 'user')::uuid as user_id, (x ->> 'day')::date as day from jsonb_array_elements(v_blocked) x loop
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
$function$

;

CREATE OR REPLACE FUNCTION public.undo_missed_day(p_space uuid, p_user uuid, p_day date, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

  -- One notice each, however many days.
  perform private.queue_notification(p_space, d.user_id, 'system', 'A missed day was undone',
            left(case when d.n = 1 then to_char(d.first_day, 'Dy FMDD Mon') || ' no longer counts as missed'
                      else d.n || ' days from ' || to_char(d.first_day, 'Dy FMDD Mon') || ' no longer count as missed' end
                 || '. Your streak is kept, and what was owed for ' || case when d.n = 1 then 'it' else 'them' end || ' is cancelled.', 200),
            '/today', 'miss-undone:' || v_batch || ':' || d.user_id, true)
     from (select u.user_id, count(*) as n, min(u.day) as first_day from public.missed_day_undos u
            where u.space_id = p_space and u.batch = v_batch group by u.user_id) d;

  -- UNDO-TELLS-BUDDY: and whoever still owed a voice note for one of those days.
  perform private.queue_notification(p_space, d.owner_id, 'system',
            case when d.n = 1 then 'Voice note cleared for ' || to_char(d.first_day, 'Dy FMDD Mon') else d.n || ' voice notes cleared' end,
            case when d.n = 1 then 'You no longer owe it. It was for your buddy''s missed day.'
                 else 'You no longer owe them. They were for missed days from ' || to_char(d.first_day, 'Dy FMDD Mon') || '.' end,
            '/today', 'miss-undone-note:' || v_batch || ':' || d.owner_id)
     from (select i.owner_id, count(*) as n, min(i.day) as first_day
             from public.miss_items i
            where i.id = any (v_owed) and i.status = 'void' and i.submitted_at is null
            group by i.owner_id) d;

  return jsonb_build_object('kept_own', (select coalesce(jsonb_agg(distinct k), '[]'::jsonb) from unnest(v_kept) k), 'undone', (
    select jsonb_agg(jsonb_build_object('user_id', u.user_id, 'first_name', p.first_name, 'day', u.day, 'followed', u.followed) order by u.followed, u.day, p.first_name)
      from public.missed_day_undos u join public.profiles p on p.id = u.user_id
     where u.space_id = p_space and u.batch = v_batch));
end;
$function$

;

CREATE OR REPLACE FUNCTION public.set_task_done(p_task uuid, p_day date, p_done boolean, p_mutation uuid, p_ticked_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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

  v_lock_at := private.effective_lock_at(v_task.space_id, v_user, p_day);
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
$function$

;

drop function private.tell_days_cleared(uuid, jsonb, uuid[], text);
drop function private.follow_blocked(uuid, jsonb, text, uuid, uuid);
drop function private.days_blocked_by(uuid, uuid, date);
commit;
