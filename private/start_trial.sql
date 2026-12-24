-- private.start_trial()
-- Can run it: only other database functions
-- Trigger: task_days_start_trial on task_days
-- Migrations that create or patch it:
--   20270203090000_trial.sql
--   20270222255000_free_days.sql

CREATE OR REPLACE FUNCTION private.start_trial()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_plan public.member_plans;
  v_today date;
begin
  if not new.done then return new; end if;
  -- Already has (or had) a membership of any kind: nothing to start.
  if exists (select 1 from public.subscriptions where space_id = new.space_id and user_id = new.owner_id) then
    if exists (select 1 from public.subscriptions where space_id = new.space_id and user_id = new.owner_id and free_waits) then
      perform private.start_kept_free_days(new.space_id, new.owner_id, new.day);   -- FREE-DAYS
    end if;
    return new;
  end if;
  -- Members only: the Space's owner and admins run it (asked on #27).
  if not exists (select 1 from public.memberships where space_id = new.space_id and user_id = new.owner_id
                    and status = 'active' and role = 'member') then
    return new;
  end if;
  -- Moved from the old app (MG-01): their membership comes with them, never a new trial.
  if exists (select 1 from migration.id_map where old_table = 'users' and new_id = new.owner_id) then return new; end if;
  -- A live tick (today or yesterday's open day), not history.
  v_today := private.member_date(new.space_id, new.owner_id);
  if new.day < v_today - 1 then return new; end if;
  select * into v_plan from public.member_plans where space_id = new.space_id and active order by created_at desc limit 1;
  if v_plan.id is null or v_plan.amount_kobo = 0 or v_plan.trial_days = 0 then return new; end if;

  insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at)
  values (new.space_id, new.owner_id, v_plan.id, 'trialing',
          private.lock_at(new.space_id, new.owner_id, new.day + v_plan.trial_days - 1));
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (new.space_id, new.owner_id, 'subscription.trial_started', 'profiles', new.owner_id,
          jsonb_build_object('first_day', new.day, 'trial_days', v_plan.trial_days));
  return new;
end;
$function$;
