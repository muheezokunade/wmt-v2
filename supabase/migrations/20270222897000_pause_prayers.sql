-- PAUSE-PRAYERS (Reviewer, #830 27 Dec 05:46). A pause of some actions never touched the five daily prayers. When every
-- one of a member's own actions was paused, the day still counted the five prayers alone, so someone on an agreed break
-- got a missed day at 0 of 5. It happened to members whose pauses came across from the old app.
--
-- The rule: when an approved pause of some actions covers every action of the member's own that would count that day,
-- the five prayers (Jumu'ah on Fridays) are paused that day too. If even one action of their own still counts, the
-- prayers count as before.
--
-- * One place: private.action_paused, which private.set_aside_reason already asks for every action. So tasks_on (Today,
--   the day close, ticking, reminders, the family space, history) and set_aside_on all agree. A day with everything set
--   aside closes as no_tasks, as a fully set-aside day already did: the streak neither grows nor breaks.
-- * A member with no actions of their own is never paused by this.
-- * An action that isn't due that weekday isn't "still counting". On a weekday with nothing of theirs due, the prayers
--   are paused only if the pause covers every action of theirs that is current that day (whatever its weekdays), so
--   "This pauses the five daily prayers too" stays true on every day of the pause. Otherwise they count, as now.
-- * An action set aside for a sister's excused days counts as set aside, not as still counting; excused days alone never
--   pause the prayers, so at least one due action must be set aside by the pause itself.
-- * Paused prayers can't be ticked: they leave tasks_on like any paused action, and show under "Paused today".
-- * An admin's full pause replaces an approved pause of some actions on the days they share; days after it stay paused.
-- * Days already closed don't change.

-- 1. The rule -----------------------------------------------------------------------------------------------------
create function private.prayers_paused(p_space uuid, p_user uuid, p_day date)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  with covering as (
    select coalesce(array_agg(s), '{}') as series
      from public.pause_requests r, unnest(r.series_ids) s
     where r.space_id = p_space and r.user_id = p_user and r.status = 'approved' and not r.all_actions
       and p_day between r.effective_from and r.end_day
  ), own as (                                   -- the member's own actions that are current that day
    select t.series_id, t.series_id = any (c.series) as paused,
           t.excused and private.is_excused(p_user, p_day) as excused,
           case t.schedule
             when 'daily' then true
             when 'weekdays' then extract(isodow from p_day) between 1 and 5
             else extract(dow from p_day)::smallint = any (t.days)
           end as due
      from public.tasks t
      join public.goals g on g.id = t.goal_id
     cross join covering c
     where t.space_id = p_space and t.owner_id = p_user and t.builtin is null
       and g.month = date_trunc('month', p_day)::date and (g.dropped_from is null or p_day < g.dropped_from)
       and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
  )
  select case
           when cardinality((select series from covering)) = 0 then false
           when exists (select 1 from own where due)                       -- something of theirs is due today
             then not exists (select 1 from own where due and not paused and not excused)
                  and exists (select 1 from own where due and paused)
           else exists (select 1 from own) and not exists (select 1 from own where not paused)
         end
$$;
revoke all on function private.prayers_paused(uuid, uuid, date) from public, anon, authenticated;

-- 2. The one place: an action is paused if a pause names it, and a prayer is paused when the rule says so. The checks run
-- in order, so a member with no pause that day costs what it did before.
do $$
begin
  if position('p_series = any (r.series_ids))' in pg_get_functiondef('private.action_paused(uuid, uuid, uuid, date)'::regprocedure)) = 0 then
    raise exception 'PAUSE-PRAYERS: private.action_paused has changed; update this migration';
  end if;
end $$;

create or replace function private.action_paused(p_space uuid, p_user uuid, p_series uuid, p_day date)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select case
           when not exists (select 1 from public.pause_requests r
                             where r.space_id = p_space and r.user_id = p_user and r.status = 'approved' and not r.all_actions
                               and p_day between r.effective_from and r.end_day) then false
           when exists (select 1 from public.pause_requests r
                         where r.space_id = p_space and r.user_id = p_user and r.status = 'approved' and not r.all_actions
                           and p_day between r.effective_from and r.end_day and p_series = any (r.series_ids)) then true
           -- PAUSE-PRAYERS
           when not exists (select 1 from public.tasks t
                             where t.series_id = p_series and t.space_id = p_space and t.owner_id = p_user
                               and t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha')) then false
           else private.prayers_paused(p_space, p_user, p_day)
         end
$$;
revoke all on function private.action_paused(uuid, uuid, uuid, date) from public, anon, authenticated;

-- 3. "Paused today" lists the prayers first, named as Today names them (Jumu'ah on Fridays).
create function private.paused_prayers_on(p_space uuid, p_user uuid, p_day date)
returns jsonb
language sql
stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id,
           'title', case when t.builtin = 'dhuhr' and extract(isodow from p_day) = 5 then 'Jumu''ah or Dhuhr' else t.title end,
           'anchor', t.anchor, 'at_time', to_char(t.at_time, 'HH24:MI'), 'must', t.must, 'goal_id', null,
           'pillar', 'faith', 'builtin', t.builtin, 'why', 'paused')
           order by array_position(array['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'], t.builtin)), '[]'::jsonb)
    from public.tasks t
   where private.prayers_paused(p_space, p_user, p_day)
     and t.space_id = p_space and t.owner_id = p_user and t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha')
     and coalesce((select s.salah_built_in from public.space_settings s where s.space_id = p_space), false)
     and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
     and (select private.shows_on(p_space, p_user, p_day))
$$;
revoke all on function private.paused_prayers_on(uuid, uuid, date) from public, anon, authenticated;

do $$
declare
  f regprocedure := 'private.set_aside_on(uuid, uuid, date)'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_new text;
begin
  v_new := replace(v_old, '  select coalesce(jsonb_agg(jsonb_build_object(',
                          '  select private.paused_prayers_on(p_space, p_user, p_day) || coalesce(jsonb_agg(jsonb_build_object(  -- PAUSE-PRAYERS');
  if v_new = v_old then raise exception 'PAUSE-PRAYERS: private.set_aside_on has changed; update this migration'; end if;
  execute v_new;
end $$;

-- 4. The words. The admin's card says whether a request of some actions covers every one of the member's actions in its
-- dates (the same actions request_pause lets them choose from), so it can say the prayers are paused too.
create function private.pause_covers_all(p_space uuid, p_user uuid, p_series uuid[], p_start date, p_end date)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.tasks t join public.goals g on g.id = t.goal_id
                  where t.space_id = p_space and t.owner_id = p_user and t.builtin is null
                    and t.effective_from <= p_end and (t.effective_to is null or t.effective_to >= p_start)
                    and g.month between date_trunc('month', p_start)::date and date_trunc('month', p_end)::date
                    and (g.dropped_from is null or g.dropped_from > p_start))
     and not exists (select 1 from public.tasks t join public.goals g on g.id = t.goal_id
                      where t.space_id = p_space and t.owner_id = p_user and t.builtin is null
                        and t.effective_from <= p_end and (t.effective_to is null or t.effective_to >= p_start)
                        and g.month between date_trunc('month', p_start)::date and date_trunc('month', p_end)::date
                        and (g.dropped_from is null or g.dropped_from > p_start)
                        and not t.series_id = any (p_series))
$$;
revoke all on function private.pause_covers_all(uuid, uuid, uuid[], date, date) from public, anon, authenticated;

do $$
declare
  f regprocedure := 'public.pause_requests_for_admin(uuid)'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_new text;
begin
  v_new := replace(v_old, $o$'all_actions', r.all_actions, 'reason', r.reason,$o$,
    $n$'all_actions', r.all_actions,
             'prayers_too', r.all_actions or private.pause_covers_all(r.space_id, r.user_id, r.series_ids, r.start_day, r.end_day),  -- PAUSE-PRAYERS
             'reason', r.reason,$n$);
  if v_new = v_old then raise exception 'PAUSE-PRAYERS: pause_requests_for_admin has changed; update this migration'; end if;
  execute v_new;
end $$;

-- 5. Overlap: an admin's full pause replaces an approved pause of some actions on the days they share. One that hasn't
-- started by then is cancelled; one already running ends the day before. Days after the full pause stay paused, as a new
-- approved pause of the same actions with the same reason (Reviewer, #830 06:25), so nothing counts again unannounced.
-- Each change has its own line in audit_log. Anything else that overlaps still refuses.
create function private.full_pause_replaces_some(p_space uuid, p_user uuid, p_start date, p_end date, p_by uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.pause_requests;
  v_after uuid;
begin
  for r in select * from public.pause_requests
            where space_id = p_space and user_id = p_user and status = 'approved' and not all_actions
              and effective_from <= p_end and end_day >= p_start
            order by effective_from
            for update
  loop
    if r.end_day > p_end then
      insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, task_ids, series_ids, reason,
                                         photo_file_id, status, effective_from, created_by, decided_by, decided_at, note)
      values (r.space_id, r.user_id, p_end + 1, r.end_day, false, r.task_ids, r.series_ids, r.reason,
              r.photo_file_id, 'approved', p_end + 1, r.created_by, p_by, now(), r.note)
      returning id into v_after;
      insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
      values (p_space, p_by, 'pause.kept_after_full', 'pause_requests', v_after,
              jsonb_build_object('member', p_user, 'from_request', r.id, 'from', p_end + 1, 'end', r.end_day));
    end if;
    if r.effective_from >= p_start then
      update public.pause_requests set status = 'cancelled' where id = r.id;
    else
      update public.pause_requests set end_day = p_start - 1 where id = r.id;
    end if;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, p_by, 'pause.replaced_by_full', 'pause_requests', r.id,
            jsonb_build_object('member', p_user, 'from', p_start, 'was_end', r.end_day));
  end loop;
end;
$$;
revoke all on function private.full_pause_replaces_some(uuid, uuid, date, date, uuid) from public, anon, authenticated;

do $$
declare
  f regprocedure := 'public.admin_create_pause(uuid, uuid, date, date, boolean, uuid[], text)'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_mark text := '  perform private.lock_pauses(p_space, p_member);  -- PAUSE-OVERLAP' || chr(10);
  v_new text;
begin
  v_new := replace(v_old, v_mark, v_mark
    || '  if coalesce(p_all_actions, false) then perform private.full_pause_replaces_some(p_space, p_member, p_start, p_end, v_admin); end if;  -- PAUSE-PRAYERS'
    || chr(10));
  if v_new = v_old then raise exception 'PAUSE-PRAYERS: admin_create_pause has changed; update this migration'; end if;
  execute v_new;
end $$;
