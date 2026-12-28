-- EXCUSED-ANYTIME (Reviewer, #830 25 Dec 18:57, 19:26 and 20:41; Muheez's yes before it's merged): a sister sets "Skip on
-- excused days" on one of her own actions at any time, from her today, without an admin.
--
-- * No copy is split and nothing moves: no task, tick, reaction or request. The dates sit beside the action, as an approved
--   pause's do: private.excused_switches, one row per change, by series_id, with from_day and to_day (empty while it holds)
--   and is_on. On: a row from her today. Off: also a row, so off wins from that day even over the month's own mark.
--   Changing it again the same day replaces that day's row; a row that began earlier ends yesterday. Days already closed
--   never change: a row only ever starts on her today.
-- * private.excused_mark(series, t.excused, day) is the one place that says whether an action is set aside on her excused
--   days: the switch for that day if there is one, else the action's own mark (tasks.excused). set_aside_reason reads it,
--   so Today, the day's close, Close your day and why_missed all follow, and my_excused_actions() shows the switch as it is.
-- * Both set: the month's change window keeps writing tasks.excused (save_goal) as it does now. A copy starts from the
--   mark as it stands on its first day (task_copy), so a switch she set carries into the next month. When the window
--   writes the mark, that is her newest word: any switch from that copy's first day (or from her today, if later) is
--   closed, so the window's choice holds from then on and the past is left as it was.
-- * Nobody but her can tell: the table is in private (no grant to anyone), only these functions read it, and nothing an
--   admin or her family sees mentions it. A tick made earlier today stays saved; switched off, it counts again.
-- * Brothers can't: refused, as tasks_excused_check refuses the mark.
-- * Once her day has closed (after the lock, before midnight), a switch starts tomorrow; it returns its first day.
-- * Her excused days are asked first, so on other days, and for brothers, nothing more is read than before.
-- * In "Download my data"; removed with her account.

create table private.excused_switches (
  series_id uuid not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  space_id uuid not null references public.spaces (id) on delete cascade,
  is_on boolean not null,
  from_day date not null,
  to_day date,
  created_at timestamptz not null default now(),
  primary key (series_id, from_day),
  check (to_day is null or to_day >= from_day)
);
create index excused_switches_user_idx on private.excused_switches (user_id);
revoke all on private.excused_switches from public, anon, authenticated;

-- The mark on a day: the switch that covers it, else the action's own.
create function private.excused_mark(p_series uuid, p_excused boolean, p_day date)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select coalesce(
    (select s.is_on from private.excused_switches s
      where s.series_id = p_series and s.from_day <= p_day and (s.to_day is null or p_day <= s.to_day)
      order by s.from_day desc limit 1),
    p_excused)
$$;
revoke all on function private.excused_mark(uuid, boolean, date) from public, anon, authenticated;

create or replace function private.set_aside_reason(p_space uuid, p_user uuid, p_series uuid, p_excused boolean, p_day date)
returns text
language sql
stable security definer
set search_path = ''
as $$
  -- Her excused days first (Reviewer, 21:16): on any other day, and for every brother, the mark is never asked for.
  select case
           when case when private.is_excused(p_user, p_day) then private.excused_mark(p_series, p_excused, p_day) else false end
             then 'excused'  -- EXCUSED-ANYTIME
           when private.action_paused(p_space, p_user, p_series, p_day) then 'paused'
         end
$$;
revoke all on function private.set_aside_reason(uuid, uuid, uuid, boolean, date) from public, anon, authenticated;

-- missed_day_page (why_missed) hides, from an admin, the actions excused days could have set aside; it reads the same mark.
-- Written against the function as PRAYERS-APART (997500) and its reads (997900) leave it (Reviewer, #830 28 Dec 11:35): the
-- line has brackets now, and the prayers' own line follows it. The piece must be found exactly once.
do $$
declare
  def text := pg_get_functiondef('public.missed_day_page(uuid, date, uuid)'::regprocedure);
  old constant text := 'where (v_own or v_rows = r.tasks_total or not k.excused)';
  v_n integer := (length(def) - length(replace(def, old, ''))) / length(old);
begin
  if v_n <> 1 then raise exception 'EXCUSED-ANYTIME: missed_day_page has changed (found % times); update this migration', v_n; end if;
  execute replace(def, old, 'where (v_own or v_rows = r.tasks_total or not private.excused_mark(k.series_id, k.excused, p_day))');
end $$;

-- Her own marks, as they stand on her today (for a copy that starts later, on its first day).
create or replace function public.my_excused_actions()
returns setof uuid
language sql
stable security definer
set search_path = ''
as $$
  select t.id from public.tasks t
    left join public.goals g on g.id = t.goal_id
   where t.owner_id = private.current_user_id()
     and private.excused_mark(t.series_id, t.excused, greatest(t.effective_from, private.member_today(t.owner_id)))
     and (t.effective_to is null
          or (g.id is not null and t.effective_to >= (g.month + interval '1 month - 1 day')::date))
$$;
revoke all on function public.my_excused_actions() from public, anon;
grant execute on function public.my_excused_actions() to authenticated;

-- The switch: one of her own actions that still runs today, from her today.
create function public.set_action_excused(p_task uuid, p_on boolean)
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_task public.tasks;
  v_today date;
  v_from date;   -- the first day the switch counts: her today, or tomorrow once today has closed
begin
  if v_user is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select * into v_task from public.tasks where id = p_task and owner_id = v_user and builtin is null;
  v_today := private.member_today(v_user);
  if v_task.id is null or coalesce(v_task.effective_to, v_today) < v_today then
    raise exception 'not found' using errcode = 'P0002';
  end if;
  if (select gender from public.profiles where id = v_user) is distinct from 'sister' then
    raise exception 'excused_not_sister' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('excused-switch:' || v_task.series_id, 0));
  -- Between the lock (11pm) and midnight her date is still today, but the day has closed: the close counted it with the
  -- mark it had, so the switch starts tomorrow and today stays as the close saw it (Reviewer, 21:16).
  v_from := case when private.rules_now() >= private.effective_lock_at(v_task.space_id, v_user, v_today)
                      and not private.slept_off_open(v_task.space_id, v_user, v_today, private.rules_now())
                 then v_today + 1 else v_today end;
  if v_task.effective_to is not null and v_task.effective_to < v_from then
    -- Its last day has closed (e.g. 31 December after the lock): there's no day left to change. Said as such, as a
    -- refresh can't help (Reviewer, 21:41).
    raise exception 'excused_ends_today' using errcode = 'P0001';
  end if;
  if private.excused_mark(v_task.series_id, v_task.excused, v_from) = p_on then
    return v_from;  -- already so: nothing to write
  end if;
  -- From v_from on is hers to change; a day that has closed never is.
  delete from private.excused_switches where series_id = v_task.series_id and from_day >= v_from;
  update private.excused_switches set to_day = v_from - 1
   where series_id = v_task.series_id and from_day < v_from and (to_day is null or to_day >= v_from);
  if private.excused_mark(v_task.series_id, v_task.excused, v_from) is distinct from p_on then
    insert into private.excused_switches (series_id, user_id, space_id, is_on, from_day)
    values (v_task.series_id, v_user, v_task.space_id, p_on, v_from);
  end if;
  return v_from;
end;
$$;
revoke all on function public.set_action_excused(uuid, boolean) from public, anon;
grant execute on function public.set_action_excused(uuid, boolean) to authenticated;

-- A copy for a new month or a change starts from the mark as it stands on its first day, so a switch she set carries on.
do $$
declare
  def text := pg_get_functiondef('private.task_copy(public.tasks, uuid, date, jsonb)'::regprocedure);
  old constant text := '''excused'', p_task.excused and exists (';
begin
  if position(old in def) = 0 then raise exception 'EXCUSED-ANYTIME: task_copy has changed; update this migration'; end if;
  execute replace(def, old, '''excused'', private.excused_mark(p_task.series_id, p_task.excused, p_from) and exists (');
end $$;

-- save_goal compares what the app sent with the mark as she sees it (the switch included), so turning a switch off in the
-- window is written, and closes the switch, even when the action's own mark already said off.
do $$
declare
  def text := pg_get_functiondef('public.save_goal(jsonb)'::regprocedure);
  old constant text := 'if v_action ? ''excused'' and v_old.excused is distinct from coalesce';
begin
  if position(old in def) = 0 then raise exception 'EXCUSED-ANYTIME: save_goal has changed; update this migration'; end if;
  execute replace(def, old, 'if v_action ? ''excused'' and private.excused_mark(v_old.series_id, v_old.excused, private.member_today(v_user)) is distinct from coalesce');
end $$;

-- The month's window writes tasks.excused: from that copy's first day (or her today, if later), its word holds.
create function private.excused_switch_yields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_from date;
begin
  -- Any write of the mark counts, even of the value it had: she may have turned off in the window a switch that was on.
  v_from := greatest(new.effective_from, private.member_today(new.owner_id));
  delete from private.excused_switches where series_id = new.series_id and from_day >= v_from;
  update private.excused_switches set to_day = v_from - 1
   where series_id = new.series_id and from_day < v_from and (to_day is null or to_day >= v_from);
  return new;
end;
$$;
revoke all on function private.excused_switch_yields() from public, anon, authenticated;
create trigger tasks_excused_switch_yields after insert or update of excused on public.tasks
  for each row when (new.builtin is null) execute function private.excused_switch_yields();

-- "Download my data": her switches are hers (Reviewer, 21:16). Leaving or deleting the account removes them (on delete cascade).
do $$
declare
  v_old text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  v_anchor constant text := '      from public.missed_day_undos u where u.user_id = v_user));';
  v_new text := replace(v_old, v_anchor, v_anchor || chr(10) || '  v_out := v_out || jsonb_build_object(''excused_switches'', (   -- EXCUSED-ANYTIME' || chr(10) ||
    '    select coalesce(jsonb_agg(jsonb_build_object(''series_id'', w.series_id, ''on'', w.is_on, ''from_day'', w.from_day, ''to_day'', w.to_day) order by w.from_day), ''[]''::jsonb)' || chr(10) ||
    '      from private.excused_switches w where w.user_id = v_user));');
begin
  -- The anchor must be found exactly once (after PRAYERS-APART's day_prayers, as 997500 leaves it).
  if (length(v_old) - length(replace(v_old, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception 'export_my_data has changed: add excused_switches to it by hand';
  end if;
  execute v_new;
end $$;
