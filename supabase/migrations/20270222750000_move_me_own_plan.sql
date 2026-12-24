-- MOVE-ME-OWN-PLAN (Claude 9, #830, 24 Dec): "Move me" for someone who already plans in v2. For January, before it's turned on.
--
-- 1. Their own goals are the plan. keep_v2_days already ends the old actions from their first own v2 day, but the old goals
--    stayed: empty beside their own, and carried into the next month again.
-- 2. The month they paid for in the old app counts. Someone on v2's free days, or asked to pay when those ended, was left
--    there, and would have paid twice.
--
-- The 1 January run does the same from its own scripts (own-v2-days.sql, move-steps.sql). Nothing changes for anyone here:
-- both functions are called only by the mover, one member at a time.

create function migration.keep_own_plan(p_email text) returns jsonb
language plpgsql set search_path to '' as $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_uid uuid;
  v_from date;
  v_emptied integer;
  v_ended integer;
begin
  select im.new_id into v_uid
    from migration.old_users u join migration.id_map im on im.old_table = 'users' and im.old_id = u.id::text
   where lower(u.email) = lower(p_email);
  -- Goals of their own, not only ticks on the prayers.
  if not exists (select 1 from public.tasks t where t.space_id = v_space and t.owner_id = v_uid and t.builtin is null
                    and not exists (select 1 from migration.id_map im where im.old_table = 'tasks' and im.new_id = t.id)) then
    return jsonb_build_object('own_plan', false);
  end if;
  v_from := migration.v2_from(v_uid);

  -- An old goal with no action left goes.
  with gone as (
    delete from public.goals g using migration.id_map im
     where im.old_table = 'goals' and im.new_id = g.id and g.space_id = v_space and g.owner_id = v_uid
       and g.month >= date_trunc('month', v_from)::date
       and not exists (select 1 from public.tasks t where t.goal_id = g.id)
    returning g.id)
  delete from migration.id_map im using gone where im.old_table = 'goals' and im.new_id = gone.id;
  get diagnostics v_emptied = row_count;

  -- One they were on earlier that month ends where their own plan starts, so the next month doesn't carry it.
  update public.goals g set dropped_from = v_from
    from migration.id_map im
   where im.old_table = 'goals' and im.new_id = g.id and g.space_id = v_space and g.owner_id = v_uid
     and g.month = date_trunc('month', v_from)::date and g.dropped_from is null;
  get diagnostics v_ended = row_count;

  -- A month that holds goals of their own is planned: last month's old goals aren't carried into it.
  insert into private.month_plans (space_id, user_id, month, planned_at)
  select distinct g.space_id, g.owner_id, g.month, private.rules_now() from public.goals g
   where g.space_id = v_space and g.owner_id = v_uid and g.month >= date_trunc('month', v_from)::date and g.dropped_from is null
     and not exists (select 1 from migration.id_map im where im.old_table = 'goals' and im.new_id = g.id)
     and exists (select 1 from public.goals o join migration.id_map im on im.old_table = 'goals' and im.new_id = o.id
                  where o.owner_id = v_uid and o.month = (g.month - interval '1 month')::date and o.dropped_from is null)
  on conflict (space_id, user_id, month) do update set planned_at = coalesce(private.month_plans.planned_at, excluded.planned_at);
  return jsonb_build_object('own_plan', true, 'old_goals_removed', v_emptied, 'old_goals_ended', v_ended);
end $$;

create function migration.count_paid_month(p_email text, p_cutover date) returns boolean
language plpgsql set search_path to '' as $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_uid uuid;
  v_latest date;
  s public.subscriptions;
begin
  select im.new_id, max(m.month_start) into v_uid, v_latest
    from migration.old_users u join migration.id_map im on im.old_table = 'users' and im.old_id = u.id::text
    join migration.old_membership_payments m on m.user_id = u.id and m.confirmed and m.confirmed_at is not null
   where lower(u.email) = lower(p_email) group by im.new_id;
  -- Only a month that is still running, as for everyone else who moves (migration.run_records).
  if v_latest is null or v_latest + interval '1 month' <= greatest(private.rules_now(), p_cutover::timestamptz) then return false; end if;
  select * into s from public.subscriptions
   where space_id = v_space and user_id = v_uid and status in ('trialing', 'past_due', 'blocked') for update;
  if s.id is null then return false; end if;
  update public.subscriptions
     set status = 'active', trial_ends_at = null, failed_attempts = 0, grace_ends_at = null,
         current_period_start = v_latest, current_period_end = v_latest + interval '1 month', next_charge_at = v_latest + interval '1 month'
   where id = s.id;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, null, 'subscription.paid_in_old_app', 'subscriptions', s.id,
          jsonb_build_object('paid_until', v_latest + interval '1 month', 'was', s.status));
  return true;
end $$;

revoke all on function migration.keep_own_plan(text), migration.count_paid_month(text, date) from public, anon, authenticated;

do $$
declare
  def text := pg_get_functiondef('migration.move_one(uuid,date)'::regprocedure);
  v_run text := '    perform migration.run(v_email);
';
  v_keep text := '    perform migration.keep_v2_days(v_email);                -- MOVE-OWNER: her own v2 days win
';
  v_records text := '    perform migration.run_records(v_email, p_cutover);
';
begin
  if (length(def) - length(replace(def, v_run, ''))) <> length(v_run)
     or (length(def) - length(replace(def, v_keep, ''))) <> length(v_keep)
     or (length(def) - length(replace(def, v_records, ''))) <> length(v_records) then
    raise exception 'MOVE-ME-OWN-PLAN: migration.move_one has changed; update this migration';
  end if;
  def := replace(def, v_run, '    -- MOVE-ME-OWN-PLAN: at a month''s turn, their own goals are carried first, as the app does within the hour.
    perform private.carry_goals(r.space_id, r.user_id, (m.month - interval ''1 month'')::date, m.month, m.month)
       from (select date_trunc(''month'', (private.rules_now() at time zone private.profile_time_zone(r.user_id))::date + 1)::date as month) m
      where private.goal_window_open(m.month, r.user_id);
' || v_run);
  def := replace(def, v_keep, v_keep || '    perform migration.keep_own_plan(v_email);               -- MOVE-ME-OWN-PLAN
');
  def := replace(def, v_records, v_records || '    perform migration.count_paid_month(v_email, p_cutover); -- MOVE-ME-OWN-PLAN
');
  execute def;
end $$;
