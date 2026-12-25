-- private.carry_month(p_space uuid, p_user uuid, p_now timestamp with time zone)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222420000_goals_carry_on.sql
--   20270222560000_goals_catch_up.sql

CREATE OR REPLACE FUNCTION private.carry_month(p_space uuid, p_user uuid, p_now timestamp with time zone)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  -- The 1st that is nearest: tomorrow on a month's last day, today on the 1st.
  v_month date := date_trunc('month', (p_now at time zone private.profile_time_zone(p_user))::date + 1)::date;
  v_from date := (v_month - interval '1 month')::date;
begin
  if not private.goal_window_open(v_month, p_user) then return private.catch_up_month(p_space, p_user, p_now); end if;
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
end $function$;
