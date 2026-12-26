-- COACH-CHANGE: "Change it with the coach", from a goal a member already has (docs/engineering/coach-plan.md). For now the coach
-- can only suggest new actions for it, and the member adds them with add_goal_actions, the same as by hand.
-- Off for everyone until the platform flag `coach_change` is on.
--   * One goal a chat. The chat keeps the goal's id, never its title or its actions.
--   * The Worker gets the goal's title, as it already does for a goal they ticked, and nothing else about the goal.
select private.allow_feature_flag('coach_change', 'COACH-CHANGE: off until Muheez lets the coach work on a goal a member already has');

alter table public.coach_sessions add column for_goal uuid references public.goals (id) on delete cascade;
create index coach_sessions_for_goal on public.coach_sessions (for_goal) where for_goal is not null;

-- Their own goal, in this group, still going, with a day left for a new action to start on (as add_goal_actions says).
create function private.coach_change_goal(p_user uuid, p_space uuid, p_goal uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.feature_enabled('coach_change', p_space) and exists (
    select 1 from public.goals g
     where g.id = p_goal and g.owner_id = p_user and g.space_id = p_space and g.dropped_from is null
       and g.month >= date_trunc('month', private.member_today(p_user))::date
       and g.month <= (date_trunc('month', private.member_today(p_user)) + interval '1 month')::date
       and greatest(private.member_today(p_user) + 1, g.month) < (g.month + interval '1 month')::date)
$$;

create function private.coach_change_open(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.coach_open_for(p_user) and not private.coach_shut(p_user) and exists (
    select 1 from public.memberships m
     where m.user_id = p_user and m.status = 'active' and public.feature_enabled('coach', m.space_id) and public.feature_enabled('coach_change', m.space_id))
$$;

-- coach_turn_begin() also takes the goal a new chat is about. Nothing given: exactly as before, so the Worker that's live goes on.
do $$
declare
  def text := pg_get_functiondef('public.coach_turn_begin(uuid, uuid, uuid, uuid, date, text[], uuid[], text, text, bigint)'::regprocedure);
  part text[];
begin
  foreach part slice 1 in array array[
    ['p_reserve bigint)', 'p_reserve bigint, p_for_goal uuid default null)'],
    -- A chat about a goal ends when the goal does.
    ['    delete from public.coach_turns where session_id = p_session and reply is null;',
     '    if v_session.for_goal is not null and not private.coach_change_goal(p_user, p_space, v_session.for_goal) then return jsonb_build_object(''error'', ''ended''); end if;' || chr(10) ||
     '    delete from public.coach_turns where session_id = p_session and reply is null;'],
    ['    v_today := private.member_today(p_user);',
     '    if p_for_goal is not null then' || chr(10) ||
     '      if not private.coach_change_goal(p_user, p_space, p_for_goal) then return jsonb_build_object(''error'', ''goal_gone''); end if;' || chr(10) ||
     '      select g.month into p_month from public.goals g where g.id = p_for_goal;' || chr(10) ||
     '      p_goals := array[p_for_goal];' || chr(10) ||
     '      p_areas := ''{}'';' || chr(10) ||
     '    end if;' || chr(10) ||
     '    v_today := private.member_today(p_user);'],
    ['insert into public.coach_sessions (space_id, user_id, month, areas, goal_ids)', 'insert into public.coach_sessions (space_id, user_id, month, for_goal, areas, goal_ids)'],
    ['values (p_space, p_user, p_month, coalesce(p_areas, ''{}''),', 'values (p_space, p_user, p_month, p_for_goal, coalesce(p_areas, ''{}''),'],
    ['''turns_left'', v_settings.max_turns - v_done - 1);', '''turns_left'', v_settings.max_turns - v_done - 1)' || chr(10) || '    || case when v_session.for_goal is not null then ''{"change":true}''::jsonb else ''{}''::jsonb end;']
  ] loop
    if (length(def) - length(replace(def, part[1], ''))) / length(part[1]) <> 1 then
      raise exception 'COACH-CHANGE: coach_turn_begin has changed (%); update this migration', part[1];
    end if;
    def := replace(def, part[1], part[2]);
  end loop;
  -- One function, never two of the same name: the new one takes the old one's place.
  drop function public.coach_turn_begin(uuid, uuid, uuid, uuid, date, text[], uuid[], text, text, bigint);
  execute def;
end $$;

-- my_coach() says whether it can be offered (the key isn't there at all while the flag is off), and which goal an open chat is about.
do $$
declare
  def text := pg_get_functiondef('public.my_coach()'::regprocedure);
  part text[];
begin
  foreach part slice 1 in array array[
    ['return jsonb_build_object(''open'',', 'return case when private.coach_change_open(v_user) then ''{"change":true}''::jsonb else ''{}''::jsonb end || jsonb_build_object(''open'','],
    ['''id'', c.id, ''month'', c.month,', '''id'', c.id, ''month'', c.month, ''goal'', c.for_goal,']
  ] loop
    if (length(def) - length(replace(def, part[1], ''))) / length(part[1]) <> 1 then
      raise exception 'COACH-CHANGE: my_coach has changed (%); update this migration', part[1];
    end if;
    def := replace(def, part[1], part[2]);
  end loop;
  execute def;
end $$;

revoke execute on function private.coach_change_goal(uuid, uuid, uuid), private.coach_change_open(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.coach_turn_begin(uuid, uuid, uuid, uuid, date, text[], uuid[], text, text, bigint, uuid) from public, anon, authenticated;
grant execute on function public.coach_turn_begin(uuid, uuid, uuid, uuid, date, text[], uuid[], text, text, bigint, uuid) to service_role;
