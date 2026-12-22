-- private.season_points(p_season uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270203091000_seasons.sql

CREATE OR REPLACE FUNCTION private.season_points(p_season uuid)
 RETURNS TABLE(user_id uuid, family_id uuid, on_track integer, counted integer, points integer, finished boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with s as (select * from public.seasons where id = p_season),
       r as (
         select d.user_id,
                count(*) filter (where d.status in ('met', 'perfect'))::integer as on_track,
                count(*) filter (where d.status in ('met', 'perfect', 'missed'))::integer as counted
           from public.day_results d, s
          where d.space_id = s.space_id and d.day between s.starts_on and s.ends_on
          group by d.user_id)
  select m.user_id,
         (select fm.family_id from public.buddy_family_members fm
           where fm.space_id = s.space_id and fm.user_id = m.user_id and fm.left_on is null limit 1),
         coalesce(r.on_track, 0), coalesce(r.counted, 0),
         coalesce(r.on_track, 0) * s.points_on_track
           + case when private.rules_now()::date > s.ends_on and coalesce(r.counted, 0) > 0
                       and coalesce(r.on_track, 0) * 100 >= 80 * r.counted then s.points_finish else 0 end,
         private.rules_now()::date > s.ends_on and coalesce(r.counted, 0) > 0 and coalesce(r.on_track, 0) * 100 >= 80 * r.counted
    from s
    join public.memberships m on m.space_id = s.space_id and m.status = 'active'
    left join r on r.user_id = m.user_id
$function$;
