-- public.my_weekly_story(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270127093000_weekly_story.sql
--   20270221125000_a02_family_space.sql
--   20270221880000_family_pct.sql
--   20270222997560_story_apart.sql

CREATE OR REPLACE FUNCTION public.my_weekly_story(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_now timestamp;
  v_sunday date;
  v_monday date;
  v_family uuid;
  v_apart boolean;            -- PRAYERS-APART (997560)
  v_from date;
  v_to date;
begin
  if v_user is null or not private.is_member(p_space) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;

  v_now := private.rules_now() at time zone private.member_time_zone(p_space, v_user);
  v_sunday := v_now::date - extract(dow from v_now)::int;
  if v_now < v_sunday + time '18:00' then
    v_sunday := v_sunday - 7;
  end if;
  v_monday := v_sunday - 6;
  -- PRAYERS-APART (997560): from the start date, closed days only: Saturday is the last, and the first is the day after the
  -- last story's (its Monday the first time, when last week's story still told its own Sunday).
  v_apart := private.prayers_apart_on(p_space, v_sunday);
  v_from := case when v_apart and private.prayers_apart_on(p_space, v_sunday - 7) then v_sunday - 7 else v_monday end;
  v_to := case when v_apart then v_sunday - 1 else v_sunday end;
  v_family := private.current_family(v_user, p_space);

  return (
    with closed_days as (
      select r.day, r.pct::integer, r.status in ('met', 'perfect') as on_track,
             private.compulsory_left(r) as quiet   -- PRAYERS-APART: a day missed for a compulsory item is never her best day
        from public.day_results r
       where r.space_id = p_space and r.user_id = v_user and r.day between v_from and v_to
         and r.status in ('met', 'perfect', 'missed', 'pardoned')
    ),
    sunday_tasks as (
      -- Sunday is still open at release time. Count ticks already saved, using the daily standard.
      select count(*) as total, count(*) filter (where d.done) as done,
             coalesce(bool_or(t.must and not coalesce(d.done, false)), false) as missed_must
        from private.tasks_on(p_space, v_user, v_sunday) t
        left join public.task_days d on d.task_id = t.id and d.day = v_sunday
       where v_now::date = v_sunday and not v_apart   -- PRAYERS-APART: told next week, once it has closed
         and not exists (select 1 from public.day_results r
                           where r.space_id = p_space and r.user_id = v_user and r.day = v_sunday)
         and not exists (select 1 from public.leave_days l
                           where l.space_id = p_space and l.user_id = v_user and l.day = v_sunday and l.status = 'booked')
         and not exists (select 1 from public.free_days f where f.space_id = p_space and f.day = v_sunday)
         and not exists (select 1 from public.pauses p where p.space_id = p_space and p.user_id = v_user
                          and p.cancelled_at is null and v_sunday between p.start_day and p.end_day)
    ),
    days as (
      select * from closed_days
      union all
      select v_sunday, floor(100.0 * st.done / st.total)::integer,
             st.done * 100 >= s.daily_standard_pct * st.total
             and (not st.missed_must or not s.non_negotiable_miss_is_missed_day)
             and (not s.blocked_day_is_missed or not exists (
               select 1 from private.overdue_items(p_space, v_user, private.rules_now())
             )),
             false
        from sunday_tasks st
        join public.space_settings s on s.space_id = p_space
       where st.total > 0
    ),
    prayers as (
      select count(*) as total, count(*) filter (where td.done) as done
        from days d
        cross join lateral private.tasks_on(p_space, v_user, d.day) t
        left join public.task_days td on td.task_id = t.id and td.day = d.day
       where t.builtin is not null
         -- PRAYERS-APART: the five prayers, none on excused days.
         and (not v_apart or (t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha') and not private.is_excused(v_user, d.day)))
    ),
    family_score as (
      select floor(avg(r.pct))::integer as average
        from public.buddy_family_members fm
        join public.day_results r on r.user_id = fm.user_id and r.space_id = p_space
       where fm.family_id = v_family
         and r.day between v_from and v_to and r.day >= fm.joined_on
         and (fm.left_on is null or fm.left_on > r.day)
         and r.status in ('met', 'perfect', 'missed')
         and (fm.user_id = v_user or private.family_sees_day(fm.user_id, p_space))
         and not private.compulsory_left(r)   -- PRAYERS-APART
      having not v_apart or count(distinct fm.user_id) >= 2
    )
    select jsonb_build_object(
      'week_start', v_from, 'week_end', v_to,
      'days_on_track', (select count(*) from days where on_track),
      'average', (select floor(avg(pct))::integer from days),
      'best_day', (select day from days where pct > 0 and not quiet order by pct desc, day limit 1),
      'prayers_apart', v_apart,
      'prayers_done', (select done from prayers), 'prayers_total', (select total from prayers),
      'family_average', (select average from family_score), 'has_family', v_family is not null,
      'best_moment', (
        select nullif(btrim(j.gratitude), '') from public.journal_entries j
         where j.space_id = p_space and j.user_id = v_user and j.day between v_from and v_to
           and nullif(btrim(j.gratitude), '') is not null
         order by j.mood desc nulls last, j.day desc limit 1
      )
    )
  );
end;
$function$;
