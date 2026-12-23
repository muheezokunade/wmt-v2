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

-- ONE-TURN-EACH (#27, the Reviewer, 23 Dec): an error for one member in any step of the reminders job (morning, last call,
-- overdue, weekly review and the rest) ended the run for everybody after them, and the next run started at the same member.
-- Now each member's turn stands alone, as each day does when days close: theirs is undone and tried again in 15 minutes, and
-- the others get theirs. Their goals are copied on their own, so a reminder that fails can't stop them. The run is still
-- recorded as failed, so the health check says so just as it does today.
do $$
declare
  def text := pg_get_functiondef('private.queue_due_notifications()'::regprocedure);
  r record;
begin
  for r in select * from (values
    ('v_paused_url text;
begin
  for m in',
     'v_paused_url text;
  v_started timestamptz := clock_timestamp();
  v_turn integer;
  v_failed integer := 0;
begin
  for m in'),
    ('  loop
    v_tz := private.member_time_zone(m.space_id, m.user_id);',
     '  loop
    v_turn := v_queued;
    begin                                                    -- ONE-TURN-EACH
    v_tz := private.member_time_zone(m.space_id, m.user_id);'),
    ('    -- GOALS-CARRY: on a month''s last day, from noon. One member''s error never stops the job for the others.
    begin
      v_queued := v_queued + private.carry_month(m.space_id, m.user_id, v_now);
    exception when others then
      raise warning ''goals_carry_failed %'', sqlstate;        -- no name or id: others read the logs
    end;
', ''),
    ('private.queue_missed_morning(m.space_id, m.user_id, v_now);
  end loop;
  return v_queued;',
     'private.queue_missed_morning(m.space_id, m.user_id, v_now);
    exception when others then
      v_queued := v_turn;
      v_failed := v_failed + 1;
      raise warning ''reminders_failed %'', sqlstate;          -- no name or id: others read the logs
    end;
    -- GOALS-CARRY: from noon on a month''s last day, or later for someone missed then.
    begin
      v_queued := v_queued + private.carry_month(m.space_id, m.user_id, v_now);
    exception when others then
      v_failed := v_failed + 1;
      raise warning ''goals_carry_failed %'', sqlstate;
    end;
  end loop;
  perform public.record_job_run(''wmt-queue-notifications'', v_started, v_failed = 0, case when v_failed > 0 then ''BATCH_FAILED'' end);
  return v_queued;')) as x(old, new)
  loop
    if (length(def) - length(replace(def, r.old, ''))) / length(r.old) <> 1 then
      raise exception 'ONE-TURN-EACH: private.queue_due_notifications has changed; update this migration (%)', left(r.old, 40);
    end if;
    def := replace(def, r.old, r.new);
  end loop;
  execute def;

  -- It records its own run now, as closing days does. An error outside anyone's turn is still recorded by run_job.
  def := pg_get_functiondef('private.run_job(text)'::regprocedure);
  if (length(def) - length(replace(def, 'perform private.queue_due_notifications();', ''))) / length('perform private.queue_due_notifications();') <> 1 then
    raise exception 'ONE-TURN-EACH: private.run_job has changed; update this migration';
  end if;
  execute replace(def, 'perform private.queue_due_notifications();', 'perform private.queue_due_notifications(); return;');
end $$;
