-- GOALS-CARRY (#27, Claude 9's ten-day walk and the Reviewer, 23 Dec): goals belong to one month. Someone who chose three
-- on 30 December and didn't plan January in the 24 hours it was open woke up on 1 January with only the five prayers.
-- Now, when planning opens at noon on the month's last day, their goals are copied into the new month as they are. They can
-- still keep, change or drop them until noon on the 1st; if they do nothing, they carry on. It replaces #768.
--
-- Until they plan the month or planning closes, a goal without a copy yet is copied too (one added at 3pm that day). Someone in
-- the middle of saving waits until their newest goal or action is 10 minutes old, so half a plan is never taken for all of it.
-- Left alone: a month they've planned. Never copied: a goal they dropped, one whose copy they dropped, or one the new month
-- already has by the same name.
-- Someone deactivated over the 1st gets their last goals back when an admin brings them back (REVIEW, 23 Dec).

create table private.month_plans (
  space_id uuid not null references public.spaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  carried_at timestamptz,   -- the goals were copied for them
  planned_at timestamptz,   -- they confirmed the plan themselves
  primary key (space_id, user_id, month)
);
alter table private.month_plans enable row level security;
revoke all on private.month_plans from public, anon, authenticated;

-- Whose goals carry on by themselves. SCOPE: everyone. For newcomers only, put this in place of `true`:
--   exists (select 1 from private.rules_first r where r.space_id = p_space and r.user_id = p_user and coalesce(r.first_day, p_month) > p_month - 7)
create function private.goals_carry_for(p_space uuid, p_user uuid, p_month date) returns boolean
language sql stable security definer set search_path = '' as $$ select true $$;
revoke all on function private.goals_carry_for(uuid, uuid, date) from public, anon, authenticated;

-- Copies one member's goals from p_from into p_month, each once, to count from p_start. Returns how many it copied now.
create function private.carry_goals(p_space uuid, p_user uuid, p_from date, p_month date, p_start date) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_last date := (p_from + interval '1 month')::date - 1;
  v_old public.goals%rowtype;
  v_new uuid;
  v_count integer := 0;
begin
  if not private.goals_carry_for(p_space, p_user, p_month) then return 0; end if;
  -- One at a time: the job, and the member confirming the same month.
  perform pg_advisory_xact_lock(hashtextextended('month-plan:' || p_space || ':' || p_user || ':' || p_month, 0));
  if exists (select 1 from private.month_plans where space_id = p_space and user_id = p_user and month = p_month and planned_at is not null) then
    return 0;
  end if;
  for v_old in select * from public.goals g
                where g.space_id = p_space and g.owner_id = p_user and g.month = p_from and g.dropped_from is null
                  and not exists (select 1 from public.goals n
                                   where n.space_id = p_space and n.owner_id = p_user and n.month = p_month
                                     and (n.kept_from = g.id
                                          or (n.kept_from is null and n.dropped_from is null and lower(btrim(n.title)) = lower(btrim(g.title)))))
                order by g.position, g.created_at
  loop
    insert into public.goals (space_id, owner_id, month, pillar, title, why, target_value, target_unit, position, kept_from)
    values (p_space, p_user, p_month, v_old.pillar, regexp_replace(v_old.title, '^(Faith|Health|Learning|Work) \(moved from old app\)$', '\1'),
            v_old.why, v_old.target_value, v_old.target_unit, v_old.position, v_old.id)
    returning id into v_new;
    insert into public.tasks
    select c.* from public.tasks t cross join lateral private.task_copy(t, v_new, p_start) c
     where t.goal_id = v_old.id and (t.effective_to is null or t.effective_to >= v_last)
       -- A goal added on the month's last day has actions that start on the 1st (DEC-29): they come too. Of an action changed
       -- that day, only the newest version does.
       and t.effective_from <= v_last + 1
       and not exists (select 1 from public.tasks n where n.goal_id = t.goal_id and n.series_id = t.series_id
                         and n.effective_from > t.effective_from and n.effective_from <= v_last + 1)
       -- An action whose removal an admin approved from the 1st doesn't come back. Only the request tells it apart: every
       -- moved member's December action ends on the last day too.
       and not exists (select 1 from public.action_requests r where r.series_id = t.series_id and r.user_id = t.owner_id and r.space_id = t.space_id
                         and r.kind = 'delete' and r.status = 'approved' and r.effective_from = t.effective_to + 1);
    v_count := v_count + 1;
  end loop;
  if v_count > 0 then
    insert into private.month_plans (space_id, user_id, month, carried_at) values (p_space, p_user, p_month, private.rules_now())
    on conflict (space_id, user_id, month) do nothing;
  end if;
  return v_count;
end $$;
revoke all on function private.carry_goals(uuid, uuid, date, date, date) from public, anon, authenticated;

-- Brought back by an admin: if the month their days start again in has no goals, the last ones they had come back.
create function private.goals_come_back(p_space uuid, p_user uuid, p_start date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_month date := date_trunc('month', p_start)::date;
  v_from date := (select max(month) from public.goals where space_id = p_space and owner_id = p_user and month < v_month and dropped_from is null);
begin
  if v_from is null or exists (select 1 from public.goals where space_id = p_space and owner_id = p_user and month = v_month) then return; end if;
  perform private.carry_goals(p_space, p_user, v_from, v_month, p_start);
end $$;
revoke all on function private.goals_come_back(uuid, uuid, date) from public, anon, authenticated;

-- From the notifications job, every 15 minutes for each member: does something only while planning is open.
create function private.carry_month(p_space uuid, p_user uuid, p_now timestamptz) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  -- The 1st that is nearest: tomorrow on a month's last day, today on the 1st.
  v_month date := date_trunc('month', (p_now at time zone private.profile_time_zone(p_user))::date + 1)::date;
  v_from date := (v_month - interval '1 month')::date;
begin
  if not private.goal_window_open(v_month, p_user) then return 0; end if;
  -- Still saving: the welcome and the goal editor write a plan in several requests.
  if exists (select 1 from public.goals where space_id = p_space and owner_id = p_user and month in (v_from, v_month) and kept_from is null
                and created_at > p_now - interval '10 minutes' and created_at < p_now + interval '1 hour')
     or exists (select 1 from public.tasks t join public.goals g on g.id = t.goal_id
                 where g.space_id = p_space and g.owner_id = p_user and g.month = v_from
                   and t.created_at > p_now - interval '10 minutes' and t.created_at < p_now + interval '1 hour') then
    return 0;
  end if;
  if private.carry_goals(p_space, p_user, v_from, v_month, v_month) = 0 then return 0; end if;
  -- Nobody who hasn't accepted the rules, or is away that day, is hurried.
  if not private.counts_on(p_space, p_user, v_month) then return 0; end if;
  perform private.queue_notification(p_space, p_user, 'system',
    'Your goals carry on into ' || to_char(v_month, 'FMMonth'),
    'Change or drop one by noon on ' || to_char(v_month, 'Dy FMDD Mon') || '. If you''re happy with them, there''s nothing to do.',
    '/goals/plan', 'month-plan:' || v_month, false);
  return 1;
end $$;
revoke all on function private.carry_month(uuid, uuid, timestamptz) from public, anon, authenticated;

-- Every migration of one update runs in the same session, so a helper another left behind would clash.
drop function if exists pg_temp.patch(regprocedure, text, text);
drop function if exists pg_temp.patch(regprocedure, text, text, integer);
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare
  def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'TEN-DAYS: % has changed; update this migration', p_fn;
  end if;
  execute replace(def, p_old, p_new);
end $$;

select pg_temp.patch('private.queue_due_notifications()'::regprocedure,
$o$    -- NOTIF-1 and NOTIF-3.
$o$,
$n$    -- GOALS-CARRY: on a month's last day, from noon. One member's error never stops the job for the others.
    begin
      v_queued := v_queued + private.carry_month(m.space_id, m.user_id, v_now);
    exception when others then
      raise warning 'goals_carry_failed %', sqlstate;        -- no name or id: others read the logs
    end;
    -- NOTIF-1 and NOTIF-3.
$n$);

select pg_temp.patch('public.reactivate_member(uuid,uuid,uuid)'::regprocedure,
$o$  update public.member_deactivations set reactivated_by$o$,
$n$  perform private.goals_come_back(p_space, p_user, v_until + 1);   -- GOALS-CARRY
  update public.member_deactivations set reactivated_by$n$);

-- Confirming the plan: a goal that carried on can be dropped, and one dropped then kept comes back. A goal kept by hand takes
-- the same actions as one that carried on.
select pg_temp.patch('public.confirm_month_plan(uuid,date,jsonb)'::regprocedure,
$o$         and t.effective_from < p_month;$o$,
$n$         and t.effective_from <= p_month
         and not exists (select 1 from public.tasks n where n.goal_id = t.goal_id and n.series_id = t.series_id
                           and n.effective_from > t.effective_from and n.effective_from <= p_month)
         and not exists (select 1 from public.action_requests r where r.series_id = t.series_id and r.user_id = t.owner_id and r.space_id = t.space_id
                           and r.kind = 'delete' and r.status = 'approved' and r.effective_from = t.effective_to + 1);$n$);
select pg_temp.patch('public.confirm_month_plan(uuid,date,jsonb)'::regprocedure,
$o$  for v_item in select * from jsonb_array_elements(p_decisions) loop
$o$,
$n$  perform pg_advisory_xact_lock(hashtextextended('month-plan:' || p_space || ':' || v_user || ':' || p_month, 0));
  for v_item in select * from jsonb_array_elements(p_decisions) loop
    if v_item ->> 'decision' = 'drop' then                   -- GOALS-CARRY: the copy made for them goes too
      perform public.drop_goal(g.id) from public.goals g
       where g.kept_from = (v_item ->> 'goal_id')::uuid and g.month = p_month and g.owner_id = v_user
         and g.space_id = p_space and g.dropped_from is null;
    end if;
$n$);
select pg_temp.patch('public.confirm_month_plan(uuid,date,jsonb)'::regprocedure,
$o$where kept_from = v_old.id and month = p_month and owner_id = v_user;$o$,
$n$where kept_from = v_old.id and month = p_month and owner_id = v_user and dropped_from is null;$n$);
select pg_temp.patch('public.confirm_month_plan(uuid,date,jsonb)'::regprocedure,
$o$  return v_map;
$o$,
$n$  insert into private.month_plans (space_id, user_id, month, planned_at) values (p_space, v_user, p_month, private.rules_now())
  on conflict (space_id, user_id, month) do update set planned_at = excluded.planned_at;
  return v_map;
$n$);

-- Today keeps offering the plan until they confirm it, or noon on the 1st: before, it stopped at midnight.
select pg_temp.patch('public.my_day(uuid)'::regprocedure,
$o$    'plan_month', case when private.goal_window_open(v_next, v_user)
                         and not exists (select 1 from public.goals where space_id = p_space and owner_id = v_user and month = v_next)
                       then v_next end,$o$,
$n$    'plan_month', case when private.goal_window_open(v_next, v_user)
                         and not exists (select 1 from public.goals where space_id = p_space and owner_id = v_user and month = v_next)
                         and not exists (select 1 from private.month_plans mp where mp.space_id = p_space and mp.user_id = v_user
                                            and mp.month = v_next and mp.planned_at is not null)
                       then v_next
                       else (select mp.month from private.month_plans mp                       -- GOALS-CARRY
                              where mp.space_id = p_space and mp.user_id = v_user and mp.planned_at is null
                                and mp.month between v_day and v_next and private.goal_window_open(mp.month, v_user)) end,
    'plan_carried', exists (select 1 from private.month_plans mp where mp.space_id = p_space and mp.user_id = v_user
                              and mp.planned_at is null and mp.month between v_day and v_next
                              and private.goal_window_open(mp.month, v_user)),$n$);
drop function pg_temp.patch(regprocedure, text, text);
