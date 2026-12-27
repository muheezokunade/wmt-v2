-- private.set_aside_on(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221890000_excused_periods.sql
--   20270221900000_pause_requests.sql
--   20270222897000_pause_prayers.sql

CREATE OR REPLACE FUNCTION private.set_aside_on(p_space uuid, p_user uuid, p_day date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select private.paused_prayers_on(p_space, p_user, p_day) || coalesce(jsonb_agg(jsonb_build_object(  -- PAUSE-PRAYERS
           'id', t.id, 'title', t.title, 'anchor', t.anchor, 'at_time', to_char(t.at_time, 'HH24:MI'),
           'must', t.must, 'goal_id', t.goal_id, 'pillar', coalesce(g.pillar, 'faith'), 'why', x.why)
           order by t.title), '[]'::jsonb)
    from public.tasks t
    join public.goals g on g.id = t.goal_id
   cross join lateral (select private.set_aside_reason(p_space, p_user, t.series_id, t.excused, p_day) as why) x
   where x.why is not null
     and t.space_id = p_space and t.owner_id = p_user and t.builtin is null
     and g.month = date_trunc('month', p_day)::date and (g.dropped_from is null or p_day < g.dropped_from)
     and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
     and case t.schedule
           when 'daily' then true
           when 'weekdays' then extract(isodow from p_day) between 1 and 5
           else extract(dow from p_day)::smallint = any (t.days)
         end
$function$;
