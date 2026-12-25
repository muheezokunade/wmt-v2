-- public.add_goal_actions(p_goal uuid, p_actions jsonb)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222010000_add_goal_actions.sql
--   20270222690000_big_numbers.sql

CREATE OR REPLACE FUNCTION public.add_goal_actions(p_goal uuid, p_actions jsonb)
 RETURNS uuid[]
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  g public.goals;
  v_start date;
  a jsonb;
  v_id uuid;
  v_ids uuid[] := '{}';
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  -- Locked, so the same tap sent twice waits its turn and is then refused as already_there.
  select * into g from public.goals where id = p_goal and owner_id = v_user and dropped_from is null for update;
  if g.id is null then raise exception 'goal_not_found'; end if;
  if not private.is_member(g.space_id) then raise exception 'not_a_member' using errcode = '42501'; end if;
  if g.month < date_trunc('month', private.member_today(v_user))::date then raise exception 'month_closed'; end if;
  if jsonb_typeof(p_actions) is distinct from 'array' or jsonb_array_length(p_actions) = 0 then raise exception 'needs_an_action'; end if;
  if jsonb_array_length(p_actions) > 20 then raise exception 'too_many_actions'; end if;

  v_start := greatest(private.member_today(v_user) + 1, g.month);
  -- The month's last day: tomorrow belongs to next month, whose goals she plans in the window.
  if v_start >= (g.month + interval '1 month')::date then raise exception 'no_days_left'; end if;

  for a in select * from jsonb_array_elements(p_actions) loop
    if nullif(a ->> 'id', '') is not null then raise exception 'only_new_actions' using errcode = '22023'; end if;
    -- She couldn't take a second copy back until month end.
    if exists (select 1 from public.tasks t
                where t.goal_id = g.id and t.owner_id = v_user and (t.effective_to is null or t.effective_to >= v_start)
                  and lower(btrim(t.title)) = lower(btrim(a ->> 'title'))) then
      raise exception 'already_there';
    end if;
    insert into public.tasks (space_id, owner_id, goal_id, title, schedule, days, anchor, at_time, must, amount, target, excused, effective_from)
    values (g.space_id, v_user, g.id, btrim(a ->> 'title'),
            coalesce((a ->> 'schedule')::public.task_schedule, 'daily'),
            (select array_agg(distinct d::smallint order by d::smallint)
               from jsonb_array_elements_text(case when jsonb_typeof(a -> 'days') = 'array' then a -> 'days' else '[]'::jsonb end) d),
            coalesce((a ->> 'anchor')::public.time_anchor, 'any_time'),
            nullif(a ->> 'at_time', '')::time,
            coalesce((a ->> 'must')::boolean, false),
            nullif(a ->> 'amount', '')::integer,          -- none: 1, by the tasks_amount trigger
            private.action_target(a ->> 'target'),
            coalesce((a ->> 'excused')::boolean, false),
            v_start)
    returning id into v_id;
    v_ids := v_ids || v_id;
  end loop;
  return v_ids;
end;
$function$;
