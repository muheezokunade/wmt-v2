-- public.coach_turn_begin(p_user uuid, p_space uuid, p_session uuid, p_turn uuid, p_month date, p_areas text[], p_goals uuid[], p_said text, p_model text, p_reserve bigint)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270222893000_coach.sql

CREATE OR REPLACE FUNCTION public.coach_turn_begin(p_user uuid, p_space uuid, p_session uuid, p_turn uuid, p_month date, p_areas text[], p_goals uuid[], p_said text, p_model text, p_reserve bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_settings private.coach_settings;
  v_session public.coach_sessions;
  v_turn public.coach_turns;
  v_today date;
  v_done integer;
  v_used bigint;
  v_call uuid;
  v_limit text;
begin
  if p_user is null or p_turn is null or coalesce(btrim(p_said), '') = '' or char_length(p_said) > 1000
     or p_reserve is null or p_reserve not between 1 and 1000000 then
    raise exception 'bad_request' using errcode = '22023';
  end if;
  if not exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = p_user and m.status = 'active')
     or not public.feature_enabled('coach', p_space)
     or not exists (select 1 from private.coach_people p where p.user_id = p_user) then
    return jsonb_build_object('error', 'closed');
  end if;

  -- Everybody's turns pass here one at a time: the budget is read and set aside in one step.
  select * into v_settings from private.coach_settings for update;
  perform 1 from public.coach_consents
   where user_id = p_user and stopped_at is null and version = v_settings.consent_version for update;
  if not found then return jsonb_build_object('error', 'not_agreed'); end if;

  -- The same message again (their phone lost the answer): the same answer, and nothing more is used.
  select * into v_turn from public.coach_turns where id = p_turn;
  if found then
    if v_turn.user_id <> p_user or (p_session is not null and v_turn.session_id <> p_session) then
      return jsonb_build_object('error', 'ended');
    end if;
    if v_turn.reply is not null then
      select count(*) into v_done from public.coach_turns where session_id = v_turn.session_id and reply is not null;
      return jsonb_build_object('again', true, 'session_id', v_turn.session_id, 'said', v_turn.said, 'reply', v_turn.reply,
                                'turns_left', greatest(0, v_settings.max_turns - v_done));
    end if;
    if v_turn.created_at > clock_timestamp() - interval '30 seconds' then return jsonb_build_object('error', 'slow'); end if;
    p_session := v_turn.session_id;
    delete from public.coach_turns where id = p_turn;   -- it never answered. What was set aside for it stays counted.
  end if;
  if not v_settings.calls_on then return jsonb_build_object('error', 'closed'); end if;

  if p_session is not null then
    select * into v_session from public.coach_sessions
     where id = p_session and user_id = p_user and space_id = p_space and state = 'open' and created_at > now() - interval '30 days' for update;
    if not found then return jsonb_build_object('error', 'ended'); end if;
    if exists (select 1 from public.coach_turns where session_id = p_session and reply is null and created_at > clock_timestamp() - interval '30 seconds') then
      return jsonb_build_object('error', 'slow');
    end if;
    delete from public.coach_turns where session_id = p_session and reply is null;
    select count(*) into v_done from public.coach_turns where session_id = p_session;
    if v_done >= v_settings.max_turns then return jsonb_build_object('error', 'ended'); end if;
  else
    v_today := private.member_today(p_user);
    if p_month is null or p_month not in (date_trunc('month', v_today)::date, (date_trunc('month', v_today) + interval '1 month')::date) then
      raise exception 'bad_month' using errcode = '22023';
    end if;
    v_done := 0;
  end if;

  begin
    v_limit := 'slow';
    perform private.rate_limit_hit('coach_minute', p_user::text);
    v_limit := 'today';
    perform private.rate_limit_hit('coach_day', p_user::text);
  exception when sqlstate 'PT429' then
    return jsonb_build_object('error', v_limit);
  end;

  select coalesce(sum(coalesce(cost_micros, reserved_micros)), 0) into v_used from private.coach_calls
   where v_settings.budget_period = 'ever' or started_at >= date_trunc('month', now() at time zone 'UTC') at time zone 'UTC';
  if v_used + p_reserve > v_settings.budget_micros then return jsonb_build_object('error', 'resting'); end if;

  if p_session is null then
    update public.coach_sessions set state = 'ended', changed_at = now() where user_id = p_user and state = 'open';
    insert into public.coach_sessions (space_id, user_id, month, areas, goal_ids)
    values (p_space, p_user, p_month, coalesce(p_areas, '{}'),
            -- Only their own goals, in this group.
            coalesce((select array_agg(g.id) from public.goals g where g.id = any (p_goals) and g.owner_id = p_user and g.space_id = p_space), '{}'))
    returning * into v_session;
  end if;
  insert into private.coach_calls (model, reserved_micros) values (p_model, p_reserve) returning id into v_call;
  insert into public.coach_turns (id, session_id, space_id, user_id, said) values (p_turn, v_session.id, p_space, p_user, p_said);

  return jsonb_build_object('call', v_call, 'session_id', v_session.id, 'areas', to_jsonb(v_session.areas),
    'goals', coalesce((select jsonb_agg(g.title order by g.created_at) from public.goals g
                        where g.id = any (v_session.goal_ids) and g.owner_id = p_user and g.space_id = p_space), '[]'::jsonb),
    'before', coalesce((select jsonb_agg(jsonb_build_object('said', t.said, 'reply', t.reply) order by t.created_at)
                         from public.coach_turns t where t.session_id = v_session.id and t.reply is not null), '[]'::jsonb),
    -- How many actions they have now, or already have in the month being planned: prayers and one-day actions left out. The
    -- Worker turns it into "suggest at most one, two or three". The number itself is never sent to the model.
    'actions', (select greatest(count(*) filter (where t.effective_from <= private.member_today(p_user) and (t.effective_to is null or t.effective_to >= private.member_today(p_user))),
                                count(*) filter (where g.month = v_session.month))
                  from public.tasks t join public.goals g on g.id = t.goal_id
                 where t.owner_id = p_user and t.space_id = p_space and t.builtin is null and not t.one_off
                   and (t.effective_to is null or t.effective_to >= private.member_today(p_user))),
    'turns_left', v_settings.max_turns - v_done - 1);
end;
$function$;
