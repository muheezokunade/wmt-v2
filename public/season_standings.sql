-- public.season_standings(p_season uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270203091000_seasons.sql

CREATE OR REPLACE FUNCTION public.season_standings(p_season uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  s public.seasons;
begin
  select * into s from public.seasons where id = p_season;
  if s.id is null or v_user is null or not private.is_member(s.space_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return (
    with p as (select * from private.season_points(p_season)),
         fam as (
           select f.id, f.name, round(avg(p.points))::integer as avg_points, count(*)::integer as members
             from p join public.buddy_families f on f.id = p.family_id
            group by f.id, f.name),
         ranked_fam as (select fam.*, rank() over (order by avg_points desc) as place from fam),
         ranked_me as (select p.*, rank() over (order by p.points desc) as place from p)
    select jsonb_build_object(
      'season', jsonb_build_object('id', s.id, 'title', s.title, 'rule', s.rule, 'starts_on', s.starts_on, 'ends_on', s.ends_on,
                                   'points_on_track', s.points_on_track, 'points_finish', s.points_finish),
      'days_left', greatest(0, s.ends_on - (private.rules_now() at time zone private.member_time_zone(s.space_id, v_user))::date),
      'families', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'avg_points', avg_points, 'place', place, 'members', members)
                                             order by place, name)
                              from ranked_fam where avg_points > 0), '[]'::jsonb),
      'top_members', coalesce((select jsonb_agg(jsonb_build_object(
                                         'name', case when pr.leaderboard_hidden and rm.user_id <> v_user then 'A member' else coalesce(pr.first_name, 'A member') end,
                                         'points', rm.points, 'place', rm.place, 'me', rm.user_id = v_user)
                                       order by rm.place, pr.first_name)
                                 from (select * from ranked_me where points > 0 order by place limit 10) rm
                                 join public.profiles pr on pr.id = rm.user_id), '[]'::jsonb),
      'me', (select jsonb_build_object('points', rm.points, 'on_track', rm.on_track, 'finished', rm.finished,
                                       'place', case when rm.points > 0 then rm.place end,
                                       'family_place', (select rf.place from ranked_fam rf where rf.id = rm.family_id and rf.avg_points > 0),
                                       'family_avg', (select rf.avg_points from ranked_fam rf where rf.id = rm.family_id))
               from ranked_me rm where rm.user_id = v_user)
    )
  );
end;
$function$;
