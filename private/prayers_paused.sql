-- private.prayers_paused(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222897000_pause_prayers.sql

CREATE OR REPLACE FUNCTION private.prayers_paused(p_space uuid, p_user uuid, p_day date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with covering as (
    select coalesce(array_agg(s), '{}') as series
      from public.pause_requests r, unnest(r.series_ids) s
     where r.space_id = p_space and r.user_id = p_user and r.status = 'approved' and not r.all_actions
       and p_day between r.effective_from and r.end_day
  ), own as (                                   -- the member's own actions that are current that day
    select t.series_id, t.series_id = any (c.series) as paused,
           t.excused and private.is_excused(p_user, p_day) as excused,
           case t.schedule
             when 'daily' then true
             when 'weekdays' then extract(isodow from p_day) between 1 and 5
             else extract(dow from p_day)::smallint = any (t.days)
           end as due
      from public.tasks t
      join public.goals g on g.id = t.goal_id
     cross join covering c
     where t.space_id = p_space and t.owner_id = p_user and t.builtin is null
       and g.month = date_trunc('month', p_day)::date and (g.dropped_from is null or p_day < g.dropped_from)
       and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
  )
  select case
           when cardinality((select series from covering)) = 0 then false
           when exists (select 1 from own where due)                       -- something of theirs is due today
             then not exists (select 1 from own where due and not paused and not excused)
                  and exists (select 1 from own where due and paused)
           else exists (select 1 from own) and not exists (select 1 from own where not paused)
         end
$function$;
