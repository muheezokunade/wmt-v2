-- COACH-BACK: "Back on track", a short chat after a hard week that ends in one small step (docs/engineering/coach-plan.md).
-- Off for everyone until the platform flag `coach_back` is on.
--   * The member starts it. Nothing here looks at their days, and the Worker is told nothing about them.
--   * At most five answers, no areas, and at most one goal's name, if they pick one.
--   * The Worker gets the member's own next day, so a step written late at night is for the right one. It isn't sent to the model.
select private.allow_feature_flag('coach_back', 'COACH-BACK: off until Muheez has approved "Back on track"');

alter table public.coach_sessions add column back boolean not null default false;

create function private.coach_back_open(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.coach_open_for(p_user) and not private.coach_shut(p_user) and exists (
    select 1 from public.memberships m
     where m.user_id = p_user and m.status = 'active' and public.feature_enabled('coach', m.space_id) and public.feature_enabled('coach_back', m.space_id))
$$;

-- How many answers a chat has: five here, and the coach's own number in every other.
create function private.coach_most_turns(p_session uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when exists (select 1 from public.coach_sessions c where c.id = p_session and c.back) then least(5, t.max_turns) else t.max_turns end
    from private.coach_settings t
$$;

-- coach_turn_begin() also takes whether a new chat is this one. Not given: exactly as before, so the Worker that's live goes on.
do $$
declare
  def text := pg_get_functiondef('public.coach_turn_begin(uuid, uuid, uuid, uuid, date, text[], uuid[], text, text, bigint, uuid)'::regprocedure);
  part text[];
begin
  foreach part slice 1 in array array[
    ['p_for_goal uuid DEFAULT NULL::uuid)', 'p_for_goal uuid DEFAULT NULL::uuid, p_back boolean DEFAULT false)'],
    ['''turns_left'', greatest(0, v_settings.max_turns - v_done));', '''turns_left'', greatest(0, private.coach_most_turns(v_turn.session_id) - v_done));'],
    ['    delete from public.coach_turns where session_id = p_session and reply is null;',
     '    if v_session.back and not public.feature_enabled(''coach_back'', p_space) then return jsonb_build_object(''error'', ''ended''); end if;' || chr(10) ||
     '    v_settings.max_turns := private.coach_most_turns(p_session);' || chr(10) ||
     '    delete from public.coach_turns where session_id = p_session and reply is null;'],
    ['    if p_for_goal is not null then' || chr(10),
     '    if coalesce(p_back, false) then' || chr(10) ||
     '      if p_for_goal is not null then raise exception ''bad_request'' using errcode = ''22023''; end if;' || chr(10) ||
     '      if not public.feature_enabled(''coach_back'', p_space) then return jsonb_build_object(''error'', ''closed''); end if;' || chr(10) ||
     '      v_settings.max_turns := least(5, v_settings.max_turns);' || chr(10) ||
     '      p_goals := p_goals[1:1];' || chr(10) ||
     '      p_areas := ''{}'';' || chr(10) ||
     '    end if;' || chr(10) ||
     '    if p_for_goal is not null then' || chr(10)],
    ['(space_id, user_id, month, for_goal, areas, goal_ids)', '(space_id, user_id, month, for_goal, back, areas, goal_ids)'],
    ['values (p_space, p_user, p_month, p_for_goal, ', 'values (p_space, p_user, p_month, p_for_goal, coalesce(p_back, false), '],
    ['then ''{"change":true}''::jsonb else ''{}''::jsonb end;',
     'then ''{"change":true}''::jsonb else ''{}''::jsonb end' || chr(10) ||
     '    || case when v_session.back then jsonb_build_object(''back'', private.member_today(p_user) + 1) else ''{}''::jsonb end;']
  ] loop
    if (length(def) - length(replace(def, part[1], ''))) / length(part[1]) <> 1 then
      raise exception 'COACH-BACK: coach_turn_begin has changed (%); update this migration', part[1];
    end if;
    def := replace(def, part[1], part[2]);
  end loop;
  -- One function, never two of the same name: the new one takes the old one's place.
  drop function public.coach_turn_begin(uuid, uuid, uuid, uuid, date, text[], uuid[], text, text, bigint, uuid);
  execute def;
end $$;

-- coach_turn_end() and my_coach() count the same way, and my_coach() says whether it can be offered (no key at all while the flag is off).
do $$
declare
  f regprocedure;
  def text;
  part text[];
begin
  foreach part slice 1 in array array[
    ['public.coach_turn_end(uuid, uuid, jsonb, bigint, text, integer, integer, integer, integer)', '(select max_turns from private.coach_settings) - v_done', 'private.coach_most_turns(v_turn.session_id) - v_done'],
    ['public.my_coach()', '(select max_turns from private.coach_settings)' || chr(10), 'private.coach_most_turns(c.id)' || chr(10)],
    ['public.my_coach()', '''goal'', c.for_goal,', '''goal'', c.for_goal, ''back'', c.back,'],
    ['public.my_coach()', 'case when private.coach_change_open(v_user) then', 'case when private.coach_back_open(v_user) then ''{"back":true}''::jsonb else ''{}''::jsonb end || case when private.coach_change_open(v_user) then'],
    -- COACH-REPORT: the step, and the kind words in its place, are the model's own words too.
    ['private.coach_report_reply(uuid, uuid, uuid)', 'in (''ask'', ''plan'')', 'in (''ask'', ''plan'', ''step'', ''rest'')']
  ] loop
    f := part[1]::regprocedure;
    def := pg_get_functiondef(f);
    if (length(def) - length(replace(def, part[2], ''))) / length(part[2]) <> 1 then
      raise exception 'COACH-BACK: % has changed (%); update this migration', f, part[2];
    end if;
    execute replace(def, part[2], part[3]);
  end loop;
end $$;

revoke execute on function private.coach_back_open(uuid), private.coach_most_turns(uuid) from public, anon, authenticated, service_role;
revoke execute on function public.coach_turn_begin(uuid, uuid, uuid, uuid, date, text[], uuid[], text, text, bigint, uuid, boolean) from public, anon, authenticated;
grant execute on function public.coach_turn_begin(uuid, uuid, uuid, uuid, date, text[], uuid[], text, text, bigint, uuid, boolean) to service_role;
