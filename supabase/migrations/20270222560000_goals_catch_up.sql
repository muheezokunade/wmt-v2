-- GOALS-CATCH-UP (#27, the Reviewer, 23 Dec): goals carry on into the new month between noon on the last day and noon on the
-- 1st (420000). If the job didn't reach someone in those 24 hours, or failed for them, they had only the five prayers all
-- month, with no second chance. Now it tries again later in the month, for anyone who has no plan for it at all.
--
--   * No plan at all: they never confirmed the month, nothing was copied, and they have no goal in it, not even a dropped one.
--   * The copied actions start the next day, as any new goal's do, so no day already begun or closed changes.
--   * From January 2027, the first month that carries on. An earlier month left empty stays as its member left it.
--   * The notice says when they start. It never asks for a change by a noon that has passed.
create function private.catch_up_month(p_space uuid, p_user uuid, p_now timestamptz) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (p_now at time zone private.profile_time_zone(p_user))::date;
  v_month date := date_trunc('month', v_today)::date;
begin
  if v_month < date '2027-01-01' or date_trunc('month', v_today + 1)::date <> v_month    -- the last day: next month's turn
     or exists (select 1 from private.month_plans where space_id = p_space and user_id = p_user and month = v_month)
     or exists (select 1 from public.goals where space_id = p_space and owner_id = p_user and month = v_month) then
    return 0;
  end if;
  if private.carry_goals(p_space, p_user, (v_month - interval '1 month')::date, v_month, v_today + 1) = 0 then return 0; end if;
  if not private.counts_on(p_space, p_user, v_today + 1) then return 0; end if;
  perform private.queue_notification(p_space, p_user, 'system',
    'Your goals carry on into ' || to_char(v_month, 'FMMonth'),
    'Their actions start tomorrow, ' || to_char(v_today + 1, 'Dy FMDD Mon') || '.',
    '/goals', 'month-plan:' || v_month, false);
  return 1;
end $$;
revoke all on function private.catch_up_month(uuid, uuid, timestamptz) from public, anon, authenticated;

do $$
declare
  def text := pg_get_functiondef('private.carry_month(uuid,uuid,timestamptz)'::regprocedure);
  v_old constant text := 'if not private.goal_window_open(v_month, p_user) then return 0; end if;';
begin
  if (length(def) - length(replace(def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'GOALS-CATCH-UP: private.carry_month has changed; update this migration';
  end if;
  execute replace(def, v_old, 'if not private.goal_window_open(v_month, p_user) then return private.catch_up_month(p_space, p_user, p_now); end if;');
end $$;
