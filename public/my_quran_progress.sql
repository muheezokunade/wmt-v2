-- public.my_quran_progress(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270101090000_quran_circle.sql

CREATE OR REPLACE FUNCTION public.my_quran_progress(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u uuid := private.current_user_id();
  v_day date := private.quran_day(p_space,u);
  v_result jsonb;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  with reading as (
    select coalesce(sum(pages),0) as total,
      coalesce(sum(pages) filter (where date_trunc('month',day::timestamp) = date_trunc('month',v_day::timestamp)),0) as month_pages,
      coalesce(max(pages) filter (where day = v_day),0) as today_pages
    from public.quran_reading_days where space_id = p_space and user_id = u and day <= v_day
  ), logs as (
    select day, row_number() over (order by day desc) as n
    from (select distinct day from public.quran_hifdh_logs where space_id = p_space and user_id = u and day <= v_day) dates
  ), streak as (
    select count(*) filter (where day + n::integer - 1 = latest and latest >= v_day - 1) as days
    from (select *, max(day) over () as latest from logs) runs
  )
  select jsonb_build_object('today',v_day, 'today_pages',today_pages, 'month_pages',month_pages,
    'page', 1 + mod(coalesce(p.start_page,1) - 1 + reading.total,604),
    'streak',streak.days, 'start_page',coalesce(p.start_page,1), 'monthly_goal',coalesce(p.monthly_goal,60),
    'focus',coalesce(p.focus,''), 'unit',coalesce(p.unit,'ayat'), 'target',coalesce(p.target,30),
    'memorised',coalesce((select sum(h.units) from public.quran_hifdh_logs h
      where h.space_id = p_space and h.user_id = u and h.revises is null and h.day <= v_day
        and h.focus = coalesce(p.focus,'') and h.unit = coalesce(p.unit,'ayat')),0))
  into v_result from reading cross join streak
  left join public.quran_profiles p on p.space_id = p_space and p.user_id = u;
  return v_result;
end $function$;
