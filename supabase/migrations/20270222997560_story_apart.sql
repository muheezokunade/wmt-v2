-- PRAYERS-APART: the weekly story and the family averages from the start date (Reviewer, #830 28 Dec 03:28).
--
-- 1. The weekly story (my_weekly_story) is released at 6pm on Sunday, while Sunday is open, and judged that open Sunday with
--    the prayers inside the 80% and no compulsory-prayer rule. From the start date it tells only closed days, and no day is
--    lost or told twice: the first story from the date runs from its Monday to Saturday (3 January: 28 December to
--    2 January, "N of 6"); after that, Sunday to Saturday (10 January: 3 to 9 January). The days on track, the average, the
--    best day, the prayers line and the family average all cover the same days.
-- 2. A day missed for a compulsory item (private.compulsory_left, #987) keeps its own-actions % (100, say). Averaged, it
--    would tell the family that only a prayer was left, so it is left out of the story's average and best day, and of the
--    family averages: the story's, the family share card's and the family page's "this week". Those days still count as
--    days, on track or not, as before. The family share card's target is the group's own standard from the date.
--    The story's family average, like the card, needs results from at least two people, or it isn't said.
-- 3. The story says "prayers" rather than "prayer actions" from the date (prayers_apart), and counts the five prayers only,
--    none on excused days.
-- Before the start date, or with none set, every number is as before; the story gains days_tracked (its emptiness, which
-- the average can no longer tell alone) and prayers_apart (false).
-- Undo: scripts/oneoff/2027-01-story-apart-undo.sql, which takes back exactly these patches.

create function pg_temp.sa_patch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'STORY-APART: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- 1. The weekly story ---------------------------------------------------------------------------------------------------
select pg_temp.sa_patch('public.my_weekly_story(uuid)',
$o$  v_family uuid;
begin$o$,
$n$  v_family uuid;
  v_apart boolean;            -- PRAYERS-APART (997560)
  v_from date;
  v_to date;
begin$n$);

select pg_temp.sa_patch('public.my_weekly_story(uuid)',
$o$  v_monday := v_sunday - 6;
$o$,
$n$  v_monday := v_sunday - 6;
  -- PRAYERS-APART (997560): from the start date, closed days only: Saturday is the last, and the first is the day after the
  -- last story's (its Monday the first time, when last week's story still told its own Sunday).
  v_apart := private.prayers_apart_on(p_space, v_sunday);
  v_from := case when v_apart and private.prayers_apart_on(p_space, v_sunday - 7) then v_sunday - 7 else v_monday end;
  v_to := case when v_apart then v_sunday - 1 else v_sunday end;
$n$);

select pg_temp.sa_patch('public.my_weekly_story(uuid)',
$o$      select r.day, r.pct::integer, r.status in ('met', 'perfect') as on_track
        from public.day_results r
       where r.space_id = p_space and r.user_id = v_user and r.day between v_monday and v_sunday$o$,
$n$      select r.day, r.pct::integer, r.status in ('met', 'perfect') as on_track,
             private.compulsory_left(r) as quiet   -- PRAYERS-APART: no % from a day missed for a compulsory item
        from public.day_results r
       where r.space_id = p_space and r.user_id = v_user and r.day between v_from and v_to$n$);

select pg_temp.sa_patch('public.my_weekly_story(uuid)',
$o$       where v_now::date = v_sunday
$o$,
$n$       where v_now::date = v_sunday and not v_apart   -- PRAYERS-APART: told next week, once it has closed
$n$);

select pg_temp.sa_patch('public.my_weekly_story(uuid)',
$o$             ))
        from sunday_tasks st$o$,
$n$             )),
             false
        from sunday_tasks st$n$);

select pg_temp.sa_patch('public.my_weekly_story(uuid)',
$o$       where t.builtin is not null
    ),$o$,
$n$       where t.builtin is not null
         -- PRAYERS-APART: the five prayers, none on excused days.
         and (not v_apart or (t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha') and not private.is_excused(v_user, d.day)))
    ),$n$);

select pg_temp.sa_patch('public.my_weekly_story(uuid)',
$o$         and r.day between v_monday and v_sunday and r.day >= fm.joined_on$o$,
$n$         and r.day between v_from and v_to and r.day >= fm.joined_on$n$);

select pg_temp.sa_patch('public.my_weekly_story(uuid)',
$o$         and (fm.user_id = v_user or private.family_sees_day(fm.user_id, p_space))
    )$o$,
$n$         and (fm.user_id = v_user or private.family_sees_day(fm.user_id, p_space))
         and not private.compulsory_left(r)   -- PRAYERS-APART
      having not v_apart or count(distinct fm.user_id) >= 2
    )$n$);

select pg_temp.sa_patch('public.my_weekly_story(uuid)',
$o$      'week_start', v_monday, 'week_end', v_sunday,$o$,
$n$      'week_start', v_from, 'week_end', v_to,$n$);

select pg_temp.sa_patch('public.my_weekly_story(uuid)',
$o$      'average', (select floor(avg(pct))::integer from days),
      'best_day', (select day from days where pct > 0 order by pct desc, day limit 1),$o$,
$n$      'average', (select floor(avg(pct) filter (where not quiet))::integer from days),
      'best_day', (select day from days where pct > 0 and not quiet order by pct desc, day limit 1),
      'days_tracked', (select count(*) from days), 'prayers_apart', v_apart,$n$);

select pg_temp.sa_patch('public.my_weekly_story(uuid)',
$o$         where j.space_id = p_space and j.user_id = v_user and j.day between v_monday and v_sunday$o$,
$n$         where j.space_id = p_space and j.user_id = v_user and j.day between v_from and v_to$n$);

-- 2. The family share card ----------------------------------------------------------------------------------------------
select pg_temp.sa_patch('public.my_share_cards(uuid)',
$o$       where r.day between v_sunday - 6 and v_sunday and r.status in ('perfect', 'met', 'missed')$o$,
$n$       where r.day between v_sunday - 6 and v_sunday and r.status in ('perfect', 'met', 'missed')
         and not private.compulsory_left(r)   -- PRAYERS-APART$n$);

select pg_temp.sa_patch('public.my_share_cards(uuid)',
$o$'to', v_sunday, 'target', 80,$o$,
$n$'to', v_sunday,
             'target', case when private.prayers_apart_on(p_space, v_sunday) then coalesce(v_settings.daily_standard_pct, 80) else 80 end,$n$);

select pg_temp.sa_patch('public.my_share_cards(uuid)',
$o$     where f.id = v_family and t.people >= 2 and t.pct >= 80;$o$,
$n$     where f.id = v_family and t.people >= 2
       and t.pct >= case when private.prayers_apart_on(p_space, v_sunday) then coalesce(v_settings.daily_standard_pct, 80) else 80 end;$n$);

-- 2. The family page's "this week" --------------------------------------------------------------------------------------
select pg_temp.sa_patch('public.family_space(uuid)',
$o$                     and r.status in ('perfect', 'met', 'missed')
$o$,
$n$                     and r.status in ('perfect', 'met', 'missed')
                     and not private.compulsory_left(r)   -- PRAYERS-APART
$n$);
