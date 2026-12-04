-- Dec-41 (Muheez, 4 Dec): goal progress counts each tick's own amount. An action can say how much
-- one tick adds toward its goal (e.g. "Read 2 pages" adds 2 toward "Read 60 pages"); an action with
-- no amount adds 1, as before.
--
-- tasks.amount (1 to 1,000). When a new version of an action is written without an amount (Plan the
-- month's carry-over, an older app), it keeps the amount of the action's previous version, else 1.
-- save_goal takes an amount per action (a changed amount is a change, starting the next day);
-- my_goal_progress sums the amounts of ticked actions.

alter table public.tasks add column amount smallint check (amount between 1 and 1000);
update public.tasks set amount = 1 where amount is null;

create function private.task_amount()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.amount is null then
    new.amount := coalesce((select t.amount from public.tasks t
                             where t.series_id = new.series_id and t.owner_id = new.owner_id and t.id <> new.id
                             order by t.effective_from desc limit 1), 1);
  end if;
  return new;
end;
$$;
create trigger tasks_amount before insert on public.tasks for each row execute function private.task_amount();
revoke execute on function private.task_amount() from public, anon, authenticated;
alter table public.tasks alter column amount set not null;

-- save_goal: as in D-01, with an amount per action (p.actions[].amount, optional) -----------------
-- p: { id?, space_id, month: 'YYYY-MM-01', pillar, title, why?, target_value, target_unit,
--      actions: [{ id?, title, schedule, days?, anchor, at_time?, must, amount? }] }
create or replace function public.save_goal(p jsonb)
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
        and v_old.must = coalesce((v_action ->> 'must')::boolean, false)
        and (nullif(v_action ->> 'amount', '') is null or v_old.amount = (v_action ->> 'amount')::smallint);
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
    insert into public.tasks (space_id, owner_id, goal_id, series_id, title, schedule, days, anchor, at_time, must, amount, effective_from)
    values (
      v_space, v_user, v_goal,
      case when v_had_old then v_old.series_id else gen_random_uuid() end,
      btrim(v_action ->> 'title'),
      coalesce((v_action ->> 'schedule')::public.task_schedule, 'daily'),
      (select array_agg(d::smallint order by d::smallint) from jsonb_array_elements_text(case when jsonb_typeof(v_action -> 'days') = 'array' then v_action -> 'days' else '[]'::jsonb end) d),
      coalesce((v_action ->> 'anchor')::public.time_anchor, 'any_time'),
      nullif(v_action ->> 'at_time', '')::time,
      coalesce((v_action ->> 'must')::boolean, false),
      -- No amount given: keep the action's own (also when it's replaced before it starts), else 1.
      coalesce(nullif(v_action ->> 'amount', '')::smallint, case when v_had_old then v_old.amount end),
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

-- my_goal_progress: as in the D-15 follow-up, summing each ticked action's amount ------------------
create or replace function public.my_goal_progress(p_space uuid, p_month date)
returns table (goal_id uuid, ticks integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;

  return query
    select g.id, coalesce(sum(t.amount) filter (where d.task_id is not null), 0)::integer
      from public.goals g
      left join public.tasks t on t.goal_id = g.id
      left join public.task_days d on d.task_id = t.id and d.done
                                  and d.day >= g.month and d.day < (g.month + interval '1 month')::date
     where g.space_id = p_space and g.owner_id = v_user and g.month = date_trunc('month', p_month)::date
     group by g.id;
end;
$$;
