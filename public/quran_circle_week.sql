-- public.quran_circle_week(p_circle uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270101090000_quran_circle.sql

CREATE OR REPLACE FUNCTION public.quran_circle_week(p_circle uuid)
 RETURNS TABLE(user_id uuid, first_name text, member_role text, member_status text, pages bigint, goal_done boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r text := private.quran_role(p_circle);
  v_now timestamptz := private.rules_now();
begin
  if r is null then raise exception 'circle_role_required' using errcode = '42501'; end if;
  return query
    select m.user_id, p.first_name, m.role, m.status, coalesce(sum(d.pages),0), coalesce(m.goal_week = w.week, false)
      from public.quran_circle_members m
      join public.memberships ms on ms.space_id = m.space_id and ms.user_id = m.user_id and ms.status = 'active'
      join public.profiles p on p.id = m.user_id
      join public.space_settings s on s.space_id = m.space_id
      cross join lateral (select date_trunc('week',v_now at time zone s.default_time_zone)::date as week) w
      left join public.quran_reading_days d on d.space_id = m.space_id and d.user_id = m.user_id
        and d.day >= greatest(w.week,m.joined_on) and d.day < w.week + 7 and m.status = 'active'
     where m.circle_id = p_circle and (m.status = 'active' or (m.status = 'pending' and r in ('facilitator','deputy')))
     group by m.user_id,p.first_name,m.role,m.status,m.goal_week,w.week order by p.first_name,m.user_id;
end $function$;
