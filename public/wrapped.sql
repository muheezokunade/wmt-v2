-- public.wrapped(p_space uuid, p_year integer)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270203092000_year_wrapped.sql
--   20270221115000_f12_wmt_assumptions.sql
--   20270222690000_big_numbers.sql

CREATE OR REPLACE FUNCTION public.wrapped(p_space uuid, p_year integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_from date := make_date(p_year, 1, 1);
  v_to date := make_date(p_year, 12, 31);
  v_zone text;
  v_best integer;
  v_goals integer;
  v_hit integer;
  g record;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  v_zone := private.member_time_zone(p_space, v_user);

  -- The longest run of days on track (leave, free, paused and no-task days neither break nor add).
  select coalesce(max(run_len), 0) into v_best from (
    select count(*) as run_len from (
      select r.day, r.status,
             sum(case when r.status = 'missed' then 1 else 0 end) over (order by r.day) as breaks
        from public.day_results r
       where r.space_id = p_space and r.user_id = v_user and r.day between v_from and v_to) x
     where x.status in ('met', 'perfect')
     group by x.breaks) runs;

  v_goals := 0; v_hit := 0;
  for g in select id, month, target_value from public.goals
            where space_id = p_space and owner_id = v_user and month between v_from and v_to and dropped_from is null loop
    v_goals := v_goals + 1;
    if coalesce((select p.ticks from public.my_goal_progress(p_space, g.month) p where p.goal_id = g.id), 0)::bigint * 100 >= 80::bigint * g.target_value then
      v_hit := v_hit + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'year', p_year,
    'days_on_track', (select count(*) from public.day_results r where r.space_id = p_space and r.user_id = v_user
                       and r.day between v_from and v_to and r.status in ('met', 'perfect')),
    'days_counted', (select count(*) from public.day_results r where r.space_id = p_space and r.user_id = v_user
                      and r.day between v_from and v_to and r.status in ('met', 'perfect', 'missed')),
    'perfect_days', (select count(*) from public.day_results r where r.space_id = p_space and r.user_id = v_user
                      and r.day between v_from and v_to and r.status = 'perfect'),
    'best_streak', v_best,
    'xp', (select coalesce(sum(amount), 0) from public.xp_ledger x where x.space_id = p_space and x.user_id = v_user
            and coalesce(x.day, (x.created_at at time zone v_zone)::date) between v_from and v_to),
    'belts', coalesce((select jsonb_agg(b.belt order by b.rank) from public.member_belts b
                        where b.space_id = p_space and b.user_id = v_user and b.rank > 0
                          and (b.reached_at at time zone v_zone)::date between v_from and v_to), '[]'::jsonb),
    'goals_set', v_goals,
    'goals_hit', v_hit
  );
end;
$function$;
