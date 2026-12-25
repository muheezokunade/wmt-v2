-- public.month_recap(p_space uuid, p_month date)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270128091000_month_review.sql
--   20270221560000_gwr_weekly_review.sql
--   20270222690000_big_numbers.sql

CREATE OR REPLACE FUNCTION public.month_recap(p_space uuid, p_month date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_month date := date_trunc('month', p_month)::date;
  v_last date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'month', v_month,
    'ready', exists (select 1 from public.day_results r where r.space_id = p_space and r.user_id = v_user and r.day = v_last)
             or private.rules_now() >= private.lock_at(p_space, v_user, v_last) + interval '1 hour',
    'days_on_track', (select count(*) from public.day_results r where r.space_id = p_space and r.user_id = v_user
                       and r.day between v_month and v_last and r.status in ('met', 'perfect')),
    'days_counted', (select count(*) from public.day_results r where r.space_id = p_space and r.user_id = v_user
                      and r.day between v_month and v_last and r.status in ('met', 'perfect', 'missed')),
    'perfect_days', (select count(*) from public.day_results r where r.space_id = p_space and r.user_id = v_user
                      and r.day between v_month and v_last and r.status = 'perfect'),
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object('id', g.id, 'title', g.title, 'pillar', g.pillar, 'target', g.target_value,
                                          'unit', g.target_unit, 'progress', coalesce(p.ticks, 0),
                                          'pct', least(100, floor(coalesce(p.ticks, 0) * 100.0 / g.target_value))::int,
                                          'hit', coalesce(p.ticks, 0)::bigint * 100 >= 80::bigint * g.target_value)
                       order by g.position)
        from public.goals g
        left join public.my_goal_progress(p_space, v_month) p on p.goal_id = g.id
       where g.space_id = p_space and g.owner_id = v_user and g.month = v_month
         and (g.dropped_from is null or g.dropped_from > v_month)), '[]'::jsonb),
    'review', (select jsonb_build_object('worked', r.worked, 'fell_short', r.fell_short, 'change', r.change, 'saved_at', r.saved_at)
                 from public.month_reviews r where r.space_id = p_space and r.user_id = v_user and r.month = v_month),
    -- G-WR (Muheez, 3 B): the weekly reviews of the weeks that ended in this month. Null when off.
    'weekly', case when coalesce((select weekly_review from public.space_settings where space_id = p_space), false) then (
      select jsonb_build_object(
               'of', count(*),
               'done', count(w.week),
               'answers', coalesce(jsonb_agg(jsonb_build_object('week', w.week, 'reflection', w.reflection) order by w.week)
                                     filter (where w.week is not null and w.reflection is not null), '[]'::jsonb))
        from generate_series(v_month, v_last, interval '1 day') s(day)
        left join public.weekly_reviews w on w.space_id = p_space and w.user_id = v_user and w.week = s.day::date - 6
       where extract(isodow from s.day) = 7) end
  );
end;
$function$;
