-- private.pause_series(p_space uuid, p_user uuid, p_task_ids uuid[], p_start date, p_end date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221900000_pause_requests.sql

CREATE OR REPLACE FUNCTION private.pause_series(p_space uuid, p_user uuid, p_task_ids uuid[], p_start date, p_end date)
 RETURNS uuid[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_series uuid[];
  v_found integer;
begin
  select array_agg(distinct t.series_id), count(distinct t.id) into v_series, v_found
    from public.tasks t
    join public.goals g on g.id = t.goal_id
   where t.id = any (p_task_ids) and t.space_id = p_space and t.owner_id = p_user and t.builtin is null
     and t.effective_from <= p_end and (t.effective_to is null or t.effective_to >= p_start)
     and g.month <= date_trunc('month', p_end)::date and g.month >= date_trunc('month', p_start)::date
     and (g.dropped_from is null or g.dropped_from > p_start);
  if coalesce(cardinality(p_task_ids), 0) = 0 or v_found is distinct from (select count(distinct x) from unnest(p_task_ids) x) then
    raise exception 'bad_actions' using errcode = '22023';
  end if;
  return v_series;
end;
$function$;
