-- D-01: goals and their daily actions (07 App Spec C1, C7; 01 Engineering Design 6).
--
-- A goal belongs to one member, one Space and one month, in one pillar. Its daily actions
-- (tasks) are versioned by date, so the day engine (D-03) always scores a day on the actions
-- that were set for it. Earlier versions of a goal are kept in goal_revisions (C7).
--
-- When goals can change (DEC-29, 07 C7): only from noon on the last day of a month to noon on
-- the 1st, member's own time (DEC-19). Edits on the last day start the next day (the 1st);
-- edits on the 1st start that day. That window belongs to the month that starts on that 1st.
-- Two things are allowed outside it, because nothing has started yet:
--   - a member's first goals for the current month (a new member joining mid-month); they
--     start tomorrow;
--   - changing or dropping a goal none of whose actions has started yet.
--
-- A task counts on a day only inside its goal's month and between its effective dates (the day
-- engine, D-03, reads it that way); a dropped goal counts until the day before dropped_from.
-- Families see each other's goals and actions once the owner has consented (DEC-15, D-07).
-- Members write only through save_goal, drop_goal and confirm_month_plan.

create type public.pillar as enum ('faith', 'health', 'learning', 'work');
create type public.task_schedule as enum ('daily', 'weekdays', 'days');
create type public.time_anchor as enum (
  'morning', 'after_fajr', 'after_zuhr', 'after_asr', 'after_maghrib', 'after_isha', 'evening', 'any_time', 'at_time'
);

create table public.goals (
  id            uuid primary key default gen_random_uuid(),
  space_id      uuid not null references public.spaces (id) on delete cascade,
  owner_id      uuid not null references public.profiles (id) on delete cascade,
  month         date not null check (extract(day from month) = 1),
  pillar        public.pillar not null,
  title         text not null check (char_length(btrim(title)) between 3 and 120),
  why           text check (char_length(why) <= 500),
  target_value  integer not null check (target_value between 1 and 100000),
  target_unit   text not null check (char_length(btrim(target_unit)) between 1 and 40),
  position      smallint not null default 0,
  kept_from     uuid references public.goals (id) on delete set null,   -- Keep / Change in Plan the month
  dropped_from  date,                                                   -- from this day the goal no longer counts
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint goals_id_space_key unique (id, space_id)
);
create index goals_owner_month_idx on public.goals (owner_id, month);
create index goals_space_month_idx on public.goals (space_id, month);

create table public.tasks (
  id              uuid primary key default gen_random_uuid(),
  space_id        uuid not null,
  owner_id        uuid not null references public.profiles (id) on delete cascade,
  goal_id         uuid not null,
  series_id       uuid not null default gen_random_uuid(),   -- the same action across its versions
  title           text not null check (char_length(btrim(title)) between 2 and 120),
  schedule        public.task_schedule not null default 'daily',
  days            smallint[] check (days is null or days <@ array[0,1,2,3,4,5,6]::smallint[]),  -- 0 = Sunday
  anchor          public.time_anchor not null default 'any_time',
  at_time         time,
  must            boolean not null default false,            -- non-negotiable: missing it fails the day (C1)
  effective_from  date not null,
  effective_to    date,                                      -- last day it counts; null = open
  created_at      timestamptz not null default now(),
  -- Composite key: a task can never point at a goal in another Space (01 5.5).
  foreign key (goal_id, space_id) references public.goals (id, space_id) on delete cascade,
  constraint tasks_days_for_schedule check ((schedule = 'days') = (days is not null and cardinality(days) > 0)),
  constraint tasks_time_for_anchor check ((anchor = 'at_time') = (at_time is not null)),
  constraint tasks_dates check (effective_to is null or effective_to >= effective_from)
);
create index tasks_goal_idx on public.tasks (goal_id);
create index tasks_owner_dates_idx on public.tasks (owner_id, effective_from, effective_to);

create table public.goal_revisions (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references public.spaces (id) on delete cascade,
  goal_id     uuid not null references public.goals (id) on delete cascade,
  changed_by  uuid,
  changed_at  timestamptz not null default now(),
  snapshot    jsonb not null                                 -- the goal as it was before the change
);
create index goal_revisions_goal_idx on public.goal_revisions (goal_id, changed_at desc);

create trigger goals_updated_at before update on public.goals
  for each row execute function private.set_updated_at();

create function private.goal_revision()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (to_jsonb(old) - 'updated_at') is distinct from (to_jsonb(new) - 'updated_at') then
    insert into public.goal_revisions (space_id, goal_id, changed_by, snapshot)
    values (old.space_id, old.id, private.current_user_id(), to_jsonb(old));
  end if;
  return new;
end;
$$;
create trigger goals_revision after update on public.goals
  for each row execute function private.goal_revision();

-- Clock -------------------------------------------------------------------------------------

-- The time the rules use. Tests set wmt.test_now to try any day and hour (01 Engineering
-- Design 7: "the functions take the date as a parameter so tests can run any day"); the API
-- offers no way for a member to set it.
create or replace function private.rules_now()
returns timestamptz
language sql
stable
set search_path = ''
as $$
  select coalesce(nullif(current_setting('wmt.test_now', true), '')::timestamptz, now())
$$;

-- The member's own "today" (DEC-19). The same helper first came with D-07.
create or replace function private.member_today(p_user uuid default private.current_user_id())
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (private.rules_now() at time zone coalesce(
            (select time_zone from public.profiles where id = p_user),
            'Africa/Lagos'))::date
$$;

-- The month-end window for goals of p_month (DEC-29): open from noon on the day before
-- p_month to noon on p_month, member's time. While it is open, changes start on p_month.
create function private.goal_window_open(p_month date, p_user uuid default private.current_user_id())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with local as (
    select (private.rules_now() at time zone coalesce(
              (select time_zone from public.profiles where id = p_user), 'Africa/Lagos')) as ts
  )
  select ts >= (p_month - 1) + time '12:00' and ts < p_month + time '12:00' from local
$$;

-- RLS: a member sees their own goals; the Space's owner and admins see everyone's (A-02);
-- their Buddy Family sees them once the member has consented (DEC-15, D-07).
alter table public.goals enable row level security;
alter table public.tasks enable row level security;
alter table public.goal_revisions enable row level security;
revoke all on public.goals, public.tasks, public.goal_revisions from public, anon, authenticated;
grant select on public.goals, public.tasks, public.goal_revisions to authenticated;

create policy goals_select on public.goals for select to authenticated
  using (owner_id = (select private.current_user_id())
         or private.has_role(space_id, '{owner,admin}')
         or private.family_can_see(owner_id));
create policy tasks_select on public.tasks for select to authenticated
  using (owner_id = (select private.current_user_id())
         or private.has_role(space_id, '{owner,admin}')
         or private.family_can_see(owner_id));
create policy goal_revisions_select on public.goal_revisions for select to authenticated
  using (private.has_role(space_id, '{owner,admin}')
         or exists (select 1 from public.goals g where g.id = goal_id and g.owner_id = (select private.current_user_id())));

-- When a change to month p_month's goals starts, or an exception: 'edit_window_closed'.
--   p_goal: the goal being changed (null for a new goal).
create function private.goal_change_starts(p_month date, p_goal uuid default null)
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_today date := private.member_today(v_user);
begin
  if private.goal_window_open(p_month, v_user) then
    return p_month;                                   -- last day: from tomorrow; the 1st: today
  end if;
  -- An existing goal none of whose actions has started yet can still be changed.
  if p_goal is not null and not exists (
       select 1 from public.tasks where goal_id = p_goal and effective_from <= v_today) then
    return greatest(v_today + 1, p_month);
  end if;
  -- A member's first goals for the current month, at any time.
  if p_goal is null and p_month = date_trunc('month', v_today)::date and not exists (
       select 1 from public.goals where owner_id = v_user and month = p_month and dropped_from is null) then
    return v_today + 1;
  end if;
  -- More first goals the same day, before any has started.
  if p_goal is null and p_month = date_trunc('month', v_today)::date and not exists (
       select 1 from public.tasks t join public.goals g on g.id = t.goal_id
        where g.owner_id = v_user and g.month = p_month and t.effective_from <= v_today) then
    return v_today + 1;
  end if;
  raise exception 'edit_window_closed';
end;
$$;

-- save_goal ------------------------------------------------------------------------------
-- p: { id?, space_id, month: 'YYYY-MM-01', pillar, title, why?, target_value, target_unit,
--      actions: [{ id?, title, schedule, days?, anchor, at_time?, must }] }
-- Changed or removed actions end the day before the change starts; new versions start then.
-- An action that hasn't started yet is replaced in place.
create function public.save_goal(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_space uuid := (p ->> 'space_id')::uuid;
  v_month date := (p ->> 'month')::date;
  v_goal uuid := nullif(p ->> 'id', '')::uuid;
  v_today date;
  v_start date;
  v_action jsonb;
  v_keep uuid[] := '{}';
  v_old public.tasks%rowtype;
  v_had_old boolean;
  v_same boolean;
  v_new_id uuid;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(v_space) then raise exception 'not_a_member' using errcode = '42501'; end if;
  if v_month is null or extract(day from v_month) <> 1 then raise exception 'bad_month'; end if;
  v_today := private.member_today(v_user);
  if v_month < date_trunc('month', v_today)::date then raise exception 'month_closed'; end if;
  if jsonb_array_length(coalesce(p -> 'actions', '[]'::jsonb)) = 0 then raise exception 'needs_an_action'; end if;
  if v_goal is not null and not exists (
       select 1 from public.goals where id = v_goal and owner_id = v_user and space_id = v_space and dropped_from is null) then
    raise exception 'goal_not_found';
  end if;

  v_start := private.goal_change_starts(v_month, v_goal);

  if v_goal is null then
    insert into public.goals (space_id, owner_id, month, pillar, title, why, target_value, target_unit, position)
    values (v_space, v_user, v_month, (p ->> 'pillar')::public.pillar, btrim(p ->> 'title'), nullif(btrim(p ->> 'why'), ''),
            (p ->> 'target_value')::integer, btrim(p ->> 'target_unit'),
            coalesce((select max(position) + 1 from public.goals where owner_id = v_user and month = v_month and space_id = v_space), 0))
    returning id into v_goal;
  else
    update public.goals
       set pillar = (p ->> 'pillar')::public.pillar,
           title = btrim(p ->> 'title'),
           why = nullif(btrim(p ->> 'why'), ''),
           target_value = (p ->> 'target_value')::integer,
           target_unit = btrim(p ->> 'target_unit')
     where id = v_goal;
  end if;

  for v_action in select * from jsonb_array_elements(p -> 'actions') loop
    v_had_old := false;
    if nullif(v_action ->> 'id', '') is not null then
      select * into v_old from public.tasks
       where id = (v_action ->> 'id')::uuid and goal_id = v_goal and owner_id = v_user
         and (effective_to is null or effective_to >= v_start);
      v_had_old := found;
    end if;
    if v_had_old then
      v_same := v_old.title = btrim(v_action ->> 'title')
        and v_old.schedule = coalesce((v_action ->> 'schedule')::public.task_schedule, 'daily')
        and v_old.days is not distinct from (select array_agg(d::smallint order by d::smallint) from jsonb_array_elements_text(case when jsonb_typeof(v_action -> 'days') = 'array' then v_action -> 'days' else '[]'::jsonb end) d)
        and v_old.anchor = coalesce((v_action ->> 'anchor')::public.time_anchor, 'any_time')
        and v_old.at_time is not distinct from nullif(v_action ->> 'at_time', '')::time
        and v_old.must = coalesce((v_action ->> 'must')::boolean, false);
      if v_same then
        v_keep := v_keep || v_old.id;
        continue;
      end if;
      if v_old.effective_from >= v_start then
        delete from public.tasks where id = v_old.id;              -- not started yet: replace in place
      else
        update public.tasks set effective_to = v_start - 1 where id = v_old.id;
      end if;
    end if;
    insert into public.tasks (space_id, owner_id, goal_id, series_id, title, schedule, days, anchor, at_time, must, effective_from)
    values (
      v_space, v_user, v_goal,
      case when v_had_old then v_old.series_id else gen_random_uuid() end,
      btrim(v_action ->> 'title'),
      coalesce((v_action ->> 'schedule')::public.task_schedule, 'daily'),
      (select array_agg(d::smallint order by d::smallint) from jsonb_array_elements_text(case when jsonb_typeof(v_action -> 'days') = 'array' then v_action -> 'days' else '[]'::jsonb end) d),
      coalesce((v_action ->> 'anchor')::public.time_anchor, 'any_time'),
      nullif(v_action ->> 'at_time', '')::time,
      coalesce((v_action ->> 'must')::boolean, false),
      v_start
    )
    returning id into v_new_id;
    v_keep := v_keep || v_new_id;
  end loop;

  -- Actions left out of the list: end before the change starts (or vanish if not started).
  delete from public.tasks
   where goal_id = v_goal and owner_id = v_user and not (id = any (v_keep)) and effective_from >= v_start;
  update public.tasks set effective_to = v_start - 1
   where goal_id = v_goal and owner_id = v_user and not (id = any (v_keep))
     and effective_from < v_start and (effective_to is null or effective_to >= v_start);

  return v_goal;
end;
$$;

-- drop_goal: the goal and its actions stop counting when the change starts. History stays.
create function public.drop_goal(p_goal uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_month date;
  v_start date;
begin
  select month into v_month from public.goals where id = p_goal and owner_id = v_user and dropped_from is null;
  if v_month is null then raise exception 'goal_not_found'; end if;
  v_start := private.goal_change_starts(v_month, p_goal);
  update public.goals set dropped_from = v_start where id = p_goal;
  delete from public.tasks where goal_id = p_goal and owner_id = v_user and effective_from >= v_start;
  update public.tasks set effective_to = v_start - 1
   where goal_id = p_goal and owner_id = v_user and (effective_to is null or effective_to >= v_start);
end;
$$;

-- confirm_month_plan: during p_month's window (DEC-29), Keep or Change copies a goal and the
-- actions in force at the end of its month into p_month; Drop leaves it behind. Copying twice
-- is a no-op. Returns old id -> new id for the goals copied.
-- p_decisions: [{ goal_id, decision: 'keep' | 'change' | 'drop' }]
create function public.confirm_month_plan(p_space uuid, p_month date, p_decisions jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_item jsonb;
  v_old public.goals%rowtype;
  v_new uuid;
  v_map jsonb := '{}'::jsonb;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_a_member' using errcode = '42501'; end if;
  if p_month is null or extract(day from p_month) <> 1 then raise exception 'bad_month'; end if;
  if not private.goal_window_open(p_month, v_user) then raise exception 'edit_window_closed'; end if;
  for v_item in select * from jsonb_array_elements(p_decisions) loop
    continue when v_item ->> 'decision' not in ('keep', 'change');
    select * into v_old from public.goals
     where id = (v_item ->> 'goal_id')::uuid and owner_id = v_user and space_id = p_space and month < p_month;
    continue when not found;
    select id into v_new from public.goals where kept_from = v_old.id and month = p_month and owner_id = v_user;
    if v_new is null then
      insert into public.goals (space_id, owner_id, month, pillar, title, why, target_value, target_unit, position, kept_from)
      values (p_space, v_user, p_month, v_old.pillar, v_old.title, v_old.why, v_old.target_value, v_old.target_unit, v_old.position, v_old.id)
      returning id into v_new;
      insert into public.tasks (space_id, owner_id, goal_id, series_id, title, schedule, days, anchor, at_time, must, effective_from)
      select p_space, v_user, v_new, t.series_id, t.title, t.schedule, t.days, t.anchor, t.at_time, t.must, p_month
        from public.tasks t
       where t.goal_id = v_old.id and (t.effective_to is null or t.effective_to >= p_month - 1)
         and t.effective_from < p_month;
    end if;
    v_map := v_map || jsonb_build_object(v_old.id::text, v_new);
    v_new := null;
  end loop;
  return v_map;
end;
$$;

revoke execute on function public.save_goal(jsonb), public.drop_goal(uuid), public.confirm_month_plan(uuid, date, jsonb)
  from public, anon;
grant execute on function public.save_goal(jsonb), public.drop_goal(uuid), public.confirm_month_plan(uuid, date, jsonb)
  to authenticated;
revoke execute on function private.member_today(uuid), private.goal_revision(), private.rules_now(),
  private.goal_window_open(date, uuid), private.goal_change_starts(date, uuid) from public, anon;
grant execute on function private.member_today(uuid), private.rules_now(), private.goal_window_open(date, uuid)
  to authenticated;
revoke execute on function private.goal_revision(), private.goal_change_starts(date, uuid) from authenticated;
