-- EXCUSED-2 (Muheez's decisions, #27, 20 Dec): excused days per account, with an end date, and the
-- actions a sister chooses set aside on those days.
--
-- * excused_periods: one row per period, per account (it covers every Space she's in). A day is
--   excused when starts_on <= day < coalesce(ended_early_on, ends_on): it ends by itself on the day
--   she expects to be back, or on the day she ends it. Only she can read her rows; admins can't.
-- * tasks.excused: an action she marked "Excused-days action". Only a sister's, never a built-in
--   prayer (the five are always covered: Today shows them as "Remember Allah", still counted).
-- * private.tasks_on leaves out her marked actions on a day inside her period. Every count goes
--   through it (my_day, the day close and day_results, MUST and miss items, the 80% rule, the
--   family's %, nudges), so a set-aside action is outside the day everywhere, and nothing stored or
--   shown to anyone else says she was excused: they see only her %.

-- 1. The periods ----------------------------------------------------------------------------------
create table public.excused_periods (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references public.profiles (id) on delete cascade,
  starts_on       date not null,
  ends_on         date not null,
  ended_early_on  date,
  created_at      timestamptz not null default now(),
  check (ends_on > starts_on and ends_on <= starts_on + 15),
  check (ended_early_on is null or (ended_early_on >= starts_on and ended_early_on < ends_on))
);
create index excused_periods_user_idx on public.excused_periods (user_id, starts_on);
alter table public.excused_periods enable row level security;
revoke all on public.excused_periods from public, anon, authenticated;
grant select on public.excused_periods to authenticated;
create policy excused_periods_select on public.excused_periods for select to authenticated
  using (user_id = (select private.current_user_id()));

-- Whether a day falls inside one of her periods.
create function private.is_excused(p_user uuid, p_day date)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.excused_periods e
                  where e.user_id = p_user and e.starts_on <= p_day
                    and p_day < coalesce(e.ended_early_on, e.ends_on))
$$;
revoke all on function private.is_excused(uuid, date) from public, anon, authenticated;

-- Her period running on a day, for her own Today: {"ends_on": date}, or null.
create function private.excused_state(p_user uuid, p_day date)
returns jsonb
language sql
stable security definer
set search_path = ''
as $$
  select jsonb_build_object('ends_on', coalesce(e.ended_early_on, e.ends_on))
    from public.excused_periods e
   where e.user_id = p_user and e.starts_on <= p_day and p_day < coalesce(e.ended_early_on, e.ends_on)
   order by e.starts_on desc
   limit 1
$$;
revoke all on function private.excused_state(uuid, date) from public, anon, authenticated;

-- 2. Start and end -----------------------------------------------------------------------------------
create function public.start_excused(p_back_on date)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
  if private.is_excused(v_user, v_today) then
    raise exception 'already_excused' using errcode = 'P0001';
  end if;
  insert into public.excused_periods (user_id, starts_on, ends_on) values (v_user, v_today, p_back_on);
  return jsonb_build_object('ends_on', p_back_on);
end;
$$;

create function public.end_excused()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_today date;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  v_today := private.member_today(v_user);
  -- From today her actions count again. A period that started today ends without a day.
  delete from public.excused_periods
   where user_id = v_user and starts_on = v_today and ended_early_on is null;
  update public.excused_periods set ended_early_on = v_today
   where user_id = v_user and starts_on < v_today and v_today < ends_on and ended_early_on is null;
end;
$$;
revoke all on function public.start_excused(date), public.end_excused() from public, anon;
grant execute on function public.start_excused(date), public.end_excused() to authenticated;

-- 3. The actions she marks ---------------------------------------------------------------------------
alter table public.tasks add column excused boolean not null default false;

create function private.tasks_excused_check()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.excused then
    if new.builtin is not null then
      raise exception 'excused_builtin' using errcode = '22023';
    end if;
    if (select gender from public.profiles where id = new.owner_id) is distinct from 'sister' then
      raise exception 'excused_sisters_only' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.tasks_excused_check() from public, anon, authenticated;
create trigger tasks_excused_check before insert or update of excused on public.tasks
  for each row execute function private.tasks_excused_check();

-- save_goal: each action may carry "excused". Like the daily target, it only describes the action
-- (no new version): on an unchanged action it is set in place on this version and any later one;
-- a new version takes the one given, or keeps the old one's.
do $$
declare
  def text := pg_get_functiondef('public.save_goal(jsonb)'::regprocedure);
  same_old text := '        v_keep := v_keep || v_old.id;
        continue;';
  same_new text := '        -- EXCUSED-2: "Excused-days action", set in place like the target.
        if v_action ? ''excused'' and v_old.excused is distinct from coalesce((v_action ->> ''excused'')::boolean, false) then
          update public.tasks set excused = coalesce((v_action ->> ''excused'')::boolean, false)
           where series_id = v_old.series_id and owner_id = v_user and goal_id = v_goal
             and (effective_to is null or effective_to >= v_old.effective_from);
        end if;
        v_keep := v_keep || v_old.id;
        continue;';
  cols_old text := 'must, amount, target, effective_from)';
  cols_new text := 'must, amount, target, excused, effective_from)';
  vals_old text := '      case when v_action ? ''target'' then private.action_target(v_action ->> ''target'') when v_had_old then v_old.target end,
      v_start';
  vals_new text := '      case when v_action ? ''target'' then private.action_target(v_action ->> ''target'') when v_had_old then v_old.target end,
      -- EXCUSED-2: the one given, else the old version''s.
      case when v_action ? ''excused'' then coalesce((v_action ->> ''excused'')::boolean, false) when v_had_old then v_old.excused else false end,
      v_start';
begin
  if position(same_old in def) = 0 or position(cols_old in def) = 0 or position(vals_old in def) = 0 then
    raise exception 'EXCUSED-2: save_goal has changed; update this migration';
  end if;
  def := replace(def, same_old, same_new);
  def := replace(def, cols_old, cols_new);
  def := replace(def, vals_old, vals_new);
  execute def;
end $$;

-- 4. The day engine: her marked actions are left out of a day inside her period ----------------------
do $$
declare
  def text := pg_get_functiondef('private.tasks_on(uuid, uuid, date)'::regprocedure);
  old text := '     and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)';
begin
  if position(old in def) = 0 then raise exception 'EXCUSED-2: tasks_on has changed; update this migration'; end if;
  def := replace(def, old, old || '
     -- EXCUSED-2: an "Excused-days action" is set aside on a day inside her excused period.
     and not (t.excused and private.is_excused(p_user, p_day))');
  execute def;
end $$;

-- The day's set-aside actions, for her own Today only.
create function private.set_aside_on(p_space uuid, p_user uuid, p_day date)
returns jsonb
language sql
stable security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'title', t.title, 'anchor', t.anchor, 'at_time', to_char(t.at_time, 'HH24:MI'),
           'must', t.must, 'goal_id', t.goal_id, 'pillar', coalesce(g.pillar, 'faith'))
           order by t.title), '[]'::jsonb)
    from public.tasks t
    join public.goals g on g.id = t.goal_id
   where private.is_excused(p_user, p_day)
     and t.space_id = p_space and t.owner_id = p_user and t.excused and t.builtin is null
     and g.month = date_trunc('month', p_day)::date and (g.dropped_from is null or p_day < g.dropped_from)
     and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
     and case t.schedule
           when 'daily' then true
           when 'weekdays' then extract(isodow from p_day) between 1 and 5
           else extract(dow from p_day)::smallint = any (t.days)
         end
$$;
revoke all on function private.set_aside_on(uuid, uuid, date) from public, anon, authenticated;

-- my_day: her period and the day's set-aside actions (her own read; nobody else's function shows them).
do $$
declare
  def text := pg_get_functiondef('public.my_day(uuid)'::regprocedure);
  old text := '''family'', v_family,';
begin
  if position(old in def) = 0 then raise exception 'EXCUSED-2: my_day has changed; update this migration'; end if;
  def := replace(def, old, old || '
    -- EXCUSED-2: her excused period, and the actions it sets aside today.
    ''excused'', private.excused_state(v_user, v_day),
    ''set_aside'', private.set_aside_on(p_space, v_user, v_day),');
  execute def;
end $$;

-- 5. Download my data includes her periods (they're hers; nobody else can read them).
do $$
declare
  def text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  old text := '(''pauses'',                ''user_id = $1''),';
begin
  if position(old in def) = 0 then raise exception 'EXCUSED-2: export_my_data has changed; update this migration'; end if;
  def := replace(def, old, old || '
      (''excused_periods'',       ''user_id = $1''),');
  execute def;
end $$;
