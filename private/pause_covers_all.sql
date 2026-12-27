-- private.pause_covers_all(p_space uuid, p_user uuid, p_series uuid[], p_start date, p_end date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222897000_pause_prayers.sql

CREATE OR REPLACE FUNCTION private.pause_covers_all(p_space uuid, p_user uuid, p_series uuid[], p_start date, p_end date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.tasks t join public.goals g on g.id = t.goal_id
                  where t.space_id = p_space and t.owner_id = p_user and t.builtin is null
                    and t.effective_from <= p_end and (t.effective_to is null or t.effective_to >= p_start)
                    and g.month between date_trunc('month', p_start)::date and date_trunc('month', p_end)::date
                    and (g.dropped_from is null or g.dropped_from > p_start))
     and not exists (select 1 from public.tasks t join public.goals g on g.id = t.goal_id
                      where t.space_id = p_space and t.owner_id = p_user and t.builtin is null
                        and t.effective_from <= p_end and (t.effective_to is null or t.effective_to >= p_start)
                        and g.month between date_trunc('month', p_start)::date and date_trunc('month', p_end)::date
                        and (g.dropped_from is null or g.dropped_from > p_start)
                        and not t.series_id = any (p_series))
$function$;
