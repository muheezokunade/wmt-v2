-- private.tasks_on(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261209090000_day_engine.sql
--   20261221090000_built_in_salah.sql
--   20270127092000_community_feed.sql
--   20270128094000_jumuah_taraweeh.sql
--   20270221890000_excused_periods.sql
--   20270221900000_pause_requests.sql
--   20270222167000_rules_first.sql
--   20270222550000_today_cost.sql
--   20270222890000_first_day.sql

CREATE OR REPLACE FUNCTION private.tasks_on(p_space uuid, p_user uuid, p_day date)
 RETURNS SETOF tasks
 LANGUAGE sql
 STABLE SECURITY DEFINER ROWS 10
 SET search_path TO ''
AS $function$
  select x.*
    from public.tasks t
    left join public.goals g on g.id = t.goal_id
   cross join lateral jsonb_populate_record(t,
           case when t.builtin = 'dhuhr' and extract(isodow from p_day) = 5
                then jsonb_build_object('title', 'Jumu''ah or Dhuhr') else '{}'::jsonb end) x
   where t.space_id = p_space and t.owner_id = p_user
     and t.builtin is distinct from 'taraweeh'
     and (case when t.builtin is not null
               then coalesce((select s.salah_built_in from public.space_settings s where s.space_id = p_space), false)
               else g.month = date_trunc('month', p_day)::date and (g.dropped_from is null or p_day < g.dropped_from)
          end)
     and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
     and (select private.shows_on(p_space, p_user, p_day))   -- RULES-FIRST
     -- EXCUSED-2 and PAUSE-REQUEST: an action set aside today (excused days, or an approved partial pause).
     and private.set_aside_reason(p_space, p_user, t.series_id, t.excused, p_day) is null
     and case t.schedule
           when 'daily' then true
           when 'weekdays' then extract(isodow from p_day) between 1 and 5
           else extract(dow from p_day)::smallint = any (t.days)
         end
$function$;
