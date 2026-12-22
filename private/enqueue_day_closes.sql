-- private.enqueue_day_closes(p_at timestamp with time zone, p_max_days integer, p_limit integer, p_space uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221250000_f03_day_close.sql

CREATE OR REPLACE FUNCTION private.enqueue_day_closes(p_at timestamp with time zone, p_max_days integer, p_limit integer, p_space uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_count integer;
begin
  if p_at is null or p_max_days not between 1 and 60 or p_limit not between 1 and 500
    or p_max_days is null or p_limit is null then
    raise exception 'Invalid day close discovery bounds' using errcode='22023';
  end if;
  -- Reviewer item 3 (#294): lock_at was the costly part (a settings and time zone read per call, up to
  -- 63 calls per member). Each member's time zone and lock time are now read once, and the lock time
  -- rises with the day, so the oldest open day in the window is found first and only its lock is worked out.
  insert into private.day_close_queue(space_id,user_id,day,lock_due)
  select m.space_id,m.user_id,c.day,c.lock_due
  from public.memberships m
  join public.spaces s on s.id=m.space_id and s.status='active'
  -- offset 0 keeps the planner from inlining this and reading the time zone again at every use.
  cross join lateral (select private.member_time_zone(m.space_id,m.user_id) as tz offset 0) z
  cross join lateral (select (p_at at time zone z.tz)::date as today) local_day
  -- private.lock_at's own formula, with the time zone already read above (one read per member, not per day).
  cross join lateral (
    select coalesce((select st.lock_time from public.space_settings st where st.space_id=m.space_id),time '23:00') as lock_time offset 0
  ) lt
  left join lateral (
    select max(r.day) as last_day from public.day_results r where r.space_id=m.space_id and r.user_id=m.user_id
  ) last on true
  cross join lateral (
    select greatest((m.created_at at time zone z.tz)::date,coalesce(last.last_day+1,'-infinity'::date)) as from_day
  ) base
  -- The window starts p_max_days-1 days before the latest locked day (today, yesterday or the day
  -- before). Only a member that far behind needs it worked out.
  cross join lateral (
    select case when base.from_day>=local_day.today-(p_max_days-1) then base.from_day
      else greatest(base.from_day,
        (case when (((local_day.today)+case when lt.lock_time<=time '02:00' then 1 else 0 end)+lt.lock_time) at time zone z.tz<=p_at then local_day.today
              when (((local_day.today-1)+case when lt.lock_time<=time '02:00' then 1 else 0 end)+lt.lock_time) at time zone z.tz<=p_at then local_day.today-1
              else local_day.today-2 end)-(p_max_days-1)) end as day
  ) window_start
  cross join lateral (
    select d.day
      from generate_series(window_start.day,local_day.today,interval '1 day') d0(at)
      cross join lateral (select d0.at::date as day) d
     where not exists (select from private.day_close_queue q where q.space_id=m.space_id and q.user_id=m.user_id and q.day=d.day)
     order by d.day limit 1
  ) first_open
  cross join lateral (select first_open.day,(((first_open.day)+case when lt.lock_time<=time '02:00' then 1 else 0 end)+lt.lock_time) at time zone z.tz as lock_due) c
  where m.status='active' and (p_space is null or m.space_id=p_space)
    and not exists (select from private.day_close_queue q where q.space_id=m.space_id and q.user_id=m.user_id and q.status in ('pending','retry'))
    -- Its lock has passed (lock_at rises with the day, so this means it is on or before the latest locked day).
    and c.lock_due<=p_at
  order by c.lock_due,m.space_id,m.user_id limit p_limit
  on conflict(space_id,user_id,day) do nothing;
  get diagnostics v_count=row_count;
  return v_count;
end $function$;
