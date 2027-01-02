-- GOAL-WINDOW-OWNER (Muheez, 2 January 2027): the group's owner opens goal setting in the middle of a month, for everyone or for
-- one member, until a time at most 7 days ahead, and can close it early. Owner only; each opening and closing is in the audit log.
-- While it's open a member changes, drops or adds to the goals of the month they're in, and it starts TOMORROW in their own day:
-- today's list stays until tonight's close, and no day that has closed is touched.
-- private.goal_window_open stays as it is, so planning the month and the carry run only at the month's end, as now. Only
-- private.goal_change_starts and request_action_change read the new private.goal_open_now.
-- Undo: scripts/oneoff/2027-01-goal-opening-undo.sql, before 20270223033000's.

create table private.goal_openings (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,   -- null: everyone in the group
  opened_by uuid references public.profiles(id) on delete set null,
  opened_at timestamptz not null default private.rules_now(),
  until timestamptz not null,
  closed_at timestamptz,
  check (until > opened_at)
);
create unique index goal_openings_one on private.goal_openings (space_id, coalesce(user_id, '00000000-0000-0000-0000-000000000000')) where closed_at is null;
create index goal_openings_user on private.goal_openings (user_id);
alter table private.goal_openings enable row level security;
revoke all on private.goal_openings from public, anon, authenticated;

-- Until when the owner has it open for this member. Null: it isn't, or it's the month's last day (tomorrow is next month's).
create function private.goal_opened_until(p_space uuid, p_user uuid)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select max(o.until) from private.goal_openings o
   where o.space_id = p_space and (o.user_id is null or o.user_id = p_user)
     and o.closed_at is null and o.opened_at <= private.rules_now() and o.until > private.rules_now()
     and extract(day from private.member_today(p_user) + 1) <> 1
$$;

-- Can a saved goal of this month be changed now: the month's own window, or the owner's opening.
create function private.goal_open_now(p_space uuid, p_month date, p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.goal_window_open(p_month, p_user)
      or (p_month = date_trunc('month', private.member_today(p_user))::date and private.goal_opened_until(p_space, p_user) is not null)
$$;

create function public.open_goal_setting(p_space uuid, p_until timestamptz, p_user uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := private.rules_now();
  v_id uuid;
begin
  if not private.has_role(p_space, '{owner}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_until is null or p_until <= v_now or p_until > v_now + interval '7 days' then raise exception 'bad_until' using errcode = '22023'; end if;
  if p_user is not null and not exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = p_user and m.status = 'active') then
    raise exception 'not_a_member' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('goal-opening:' || p_space, 0));
  update private.goal_openings set closed_at = v_now where space_id = p_space and user_id is not distinct from p_user and closed_at is null;
  insert into private.goal_openings (space_id, user_id, opened_by, opened_at, until)
  values (p_space, p_user, private.current_user_id(), v_now, p_until) returning id into v_id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'goal_setting.opened', 'goal_openings', v_id, jsonb_build_object('member', p_user, 'until', p_until));
  return v_id;
end;
$$;

create function public.close_goal_setting(p_space uuid, p_user uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare v_id uuid;
begin
  if not private.has_role(p_space, '{owner}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('goal-opening:' || p_space, 0));
  update private.goal_openings set closed_at = private.rules_now()
   where space_id = p_space and user_id is not distinct from p_user and closed_at is null and until > private.rules_now()
  returning id into v_id;
  if v_id is null then return; end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'goal_setting.closed', 'goal_openings', v_id, jsonb_build_object('member', p_user));
end;
$$;

create function public.goal_setting_openings(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.has_role(p_space, '{owner}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'user_id', o.user_id, 'first_name', p.first_name, 'opened_at', o.opened_at, 'until', o.until)
                                    order by o.user_id is not null, o.until, o.id), '[]'::jsonb)
            from private.goal_openings o left join public.profiles p on p.id = o.user_id
           where o.space_id = p_space and o.closed_at is null and o.until > private.rules_now());
end;
$$;

-- For the member: until when, for which month, and the day a change starts. Null when it isn't open for them.
create function public.my_goal_opening(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_until timestamptz;
  v_today date;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  v_until := private.goal_opened_until(p_space, v_user);
  if v_until is null then return null; end if;
  v_today := private.member_today(v_user);
  return jsonb_build_object('until', v_until, 'month', date_trunc('month', v_today)::date, 'starts', v_today + 1);
end;
$$;

revoke all on function private.goal_opened_until(uuid, uuid), private.goal_open_now(uuid, date, uuid) from public, anon, authenticated, service_role;
revoke all on function public.open_goal_setting(uuid, timestamptz, uuid), public.close_goal_setting(uuid, uuid), public.goal_setting_openings(uuid),
  public.my_goal_opening(uuid) from public, anon;
grant execute on function public.open_goal_setting(uuid, timestamptz, uuid), public.close_goal_setting(uuid, uuid), public.goal_setting_openings(uuid),
  public.my_goal_opening(uuid) to authenticated;

create function pg_temp.go_patch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'GOAL-WINDOW-OWNER: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- >> The functions that ask.
-- The day a change starts: the 1st in the month's own window, tomorrow in the owner's opening.
select pg_temp.go_patch('private.goal_change_starts(date, uuid)',
$o$  raise exception 'edit_window_closed';$o$,
$n$  -- GOAL-WINDOW-OWNER: opened by the owner. From tomorrow, never a day that has begun.
  if private.goal_open_now((select g.space_id from public.goals g where g.id = p_goal and g.owner_id = v_user), p_month, v_user) then
    return private.member_today(v_user) + 1;
  end if;
  raise exception 'edit_window_closed';$n$);
-- A request isn't needed while they can change it themselves.
select pg_temp.go_patch('public.request_action_change(uuid, text, jsonb, text, uuid)',
$o$  if private.goal_window_open(g.month, v_user) or$o$,
$n$  if private.goal_open_now(t.space_id, g.month, v_user) or   -- GOAL-WINDOW-OWNER
    $n$);
-- An action that has done its days stays as it is; and the excused mark, in the middle of a month, is a change from tomorrow.
select pg_temp.go_patch('public.save_goal(jsonb)',
$o$    if v_had_old then
      v_same :=$o$,
$n$    -- GOAL-WINDOW-OWNER: one that has done its days is over; sent with the others, it stays as it is.
    if not v_had_old and nullif(v_action ->> 'id', '') is not null then
      select t.id into v_new_id from public.tasks t
       where t.id = (v_action ->> 'id')::uuid and t.goal_id = v_goal and t.owner_id = v_user and t.for_days is not null and t.effective_to < v_start;
      if found then v_keep := v_keep || v_new_id; continue; end if;
      v_new_id := null;
    end if;
    if v_had_old then
      v_same :=$n$);
select pg_temp.go_patch('public.save_goal(jsonb)',
$o$private.plan_days(v_action, cardinality(v_keep) + 1));
      if v_same$o$,
$n$private.plan_days(v_action, cardinality(v_keep) + 1))
        and (not v_action ? 'excused' or v_old.effective_from >= v_start or v_old.excused = coalesce((v_action ->> 'excused')::boolean, false));
      if v_same$n$);
-- Today still has goals when the last one is dropped from tomorrow.
select pg_temp.go_patch('public.my_day(uuid)',
$o$and month = date_trunc('month', v_day)::date and dropped_from is null),$o$,
$n$and month = date_trunc('month', v_day)::date and (dropped_from is null or v_day < dropped_from)),$n$);
-- Download my data: when it was open for them by name.
select pg_temp.go_patch('public.export_my_data()',
$o$  return v_out;
end;$o$,
$n$  v_out := v_out || jsonb_build_object('goal_openings', (   -- GOAL-WINDOW-OWNER
    select coalesce(jsonb_agg(jsonb_build_object('space_id', o.space_id, 'opened_at', o.opened_at, 'until', o.until, 'closed_at', o.closed_at) order by o.opened_at), '[]'::jsonb)
      from private.goal_openings o where o.user_id = v_user));
  return v_out;
end;$n$);

drop function pg_temp.go_patch(regprocedure, text, text);
