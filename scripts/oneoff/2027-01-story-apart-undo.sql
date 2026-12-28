-- Undo of 20270222997560 STORY-APART (the weekly story and the family averages from the prayers' start date).
-- Run by hand, on staging first, as one transaction: psql -v ON_ERROR_STOP=1 -1 -f scripts/oneoff/2027-01-story-apart-undo.sql
-- It takes back exactly 997560's patches, newest first, each of which must be found exactly once, and leaves the three
-- functions as they were before it (the fingerprint test: 0 differences). It deletes no data; nothing was stored.
-- Run it before #987's own undo (highest number first).

create function pg_temp.sa_unpatch(p_fn regprocedure, p_new text, p_old text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_new, ''))) / greatest(length(p_new), 1);
begin
  if v_n <> 1 then
    raise exception 'STORY-APART undo: % is not as 997560 left it (found % times): %', p_fn, v_n, left(p_new, 80);
  end if;
  execute replace(v_def, p_new, p_old);
end;
$$;

select pg_temp.sa_unpatch('public.family_space(uuid)',
$n$                     and r.status in ('perfect', 'met', 'missed')
                     and not private.compulsory_left(r)   -- PRAYERS-APART
$n$,
$o$                     and r.status in ('perfect', 'met', 'missed')
$o$);

select pg_temp.sa_unpatch('public.my_share_cards(uuid)',
$n$     where f.id = v_family and t.people >= 2
       and t.pct >= case when private.prayers_apart_on(p_space, v_sunday) then coalesce(v_settings.daily_standard_pct, 80) else 80 end;$n$,
$o$     where f.id = v_family and t.people >= 2 and t.pct >= 80;$o$);

select pg_temp.sa_unpatch('public.my_share_cards(uuid)',
$n$'to', v_sunday,
             'target', case when private.prayers_apart_on(p_space, v_sunday) then coalesce(v_settings.daily_standard_pct, 80) else 80 end,$n$,
$o$'to', v_sunday, 'target', 80,$o$);

select pg_temp.sa_unpatch('public.my_share_cards(uuid)',
$n$       where r.day between v_sunday - 6 and v_sunday and r.status in ('perfect', 'met', 'missed')
         and not private.compulsory_left(r)   -- PRAYERS-APART$n$,
$o$       where r.day between v_sunday - 6 and v_sunday and r.status in ('perfect', 'met', 'missed')$o$);

select pg_temp.sa_unpatch('public.my_weekly_story(uuid)',
$n$         where j.space_id = p_space and j.user_id = v_user and j.day between v_from and v_to$n$,
$o$         where j.space_id = p_space and j.user_id = v_user and j.day between v_monday and v_sunday$o$);

select pg_temp.sa_unpatch('public.my_weekly_story(uuid)',
$n$      'average', (select floor(avg(pct) filter (where not quiet))::integer from days),
      'best_day', (select day from days where pct > 0 and not quiet order by pct desc, day limit 1),
      'days_tracked', (select count(*) from days), 'prayers_apart', v_apart,$n$,
$o$      'average', (select floor(avg(pct))::integer from days),
      'best_day', (select day from days where pct > 0 order by pct desc, day limit 1),$o$);

select pg_temp.sa_unpatch('public.my_weekly_story(uuid)',
$n$      'week_start', v_from, 'week_end', v_to,$n$,
$o$      'week_start', v_monday, 'week_end', v_sunday,$o$);

select pg_temp.sa_unpatch('public.my_weekly_story(uuid)',
$n$         and (fm.user_id = v_user or private.family_sees_day(fm.user_id, p_space))
         and not private.compulsory_left(r)   -- PRAYERS-APART
      having not v_apart or count(distinct fm.user_id) >= 2
    )$n$,
$o$         and (fm.user_id = v_user or private.family_sees_day(fm.user_id, p_space))
    )$o$);

select pg_temp.sa_unpatch('public.my_weekly_story(uuid)',
$n$         and r.day between v_from and v_to and r.day >= fm.joined_on$n$,
$o$         and r.day between v_monday and v_sunday and r.day >= fm.joined_on$o$);

select pg_temp.sa_unpatch('public.my_weekly_story(uuid)',
$n$       where t.builtin is not null
         -- PRAYERS-APART: the five prayers, none on excused days.
         and (not v_apart or (t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha') and not private.is_excused(v_user, d.day)))
    ),$n$,
$o$       where t.builtin is not null
    ),$o$);

select pg_temp.sa_unpatch('public.my_weekly_story(uuid)',
$n$             )),
             false
        from sunday_tasks st$n$,
$o$             ))
        from sunday_tasks st$o$);

select pg_temp.sa_unpatch('public.my_weekly_story(uuid)',
$n$       where v_now::date = v_sunday and not v_apart   -- PRAYERS-APART: told next week, once it has closed
$n$,
$o$       where v_now::date = v_sunday
$o$);

select pg_temp.sa_unpatch('public.my_weekly_story(uuid)',
$n$      select r.day, r.pct::integer, r.status in ('met', 'perfect') as on_track,
             private.compulsory_left(r) as quiet   -- PRAYERS-APART: no % from a day missed for a compulsory item
        from public.day_results r
       where r.space_id = p_space and r.user_id = v_user and r.day between v_from and v_to$n$,
$o$      select r.day, r.pct::integer, r.status in ('met', 'perfect') as on_track
        from public.day_results r
       where r.space_id = p_space and r.user_id = v_user and r.day between v_monday and v_sunday$o$);

select pg_temp.sa_unpatch('public.my_weekly_story(uuid)',
$n$  v_monday := v_sunday - 6;
  -- PRAYERS-APART (997560): from the start date, closed days only: Saturday is the last, and the first is the day after the
  -- last story's (its Monday the first time, when last week's story still told its own Sunday).
  v_apart := private.prayers_apart_on(p_space, v_sunday);
  v_from := case when v_apart and private.prayers_apart_on(p_space, v_sunday - 7) then v_sunday - 7 else v_monday end;
  v_to := case when v_apart then v_sunday - 1 else v_sunday end;
$n$,
$o$  v_monday := v_sunday - 6;
$o$);

select pg_temp.sa_unpatch('public.my_weekly_story(uuid)',
$n$  v_family uuid;
  v_apart boolean;            -- PRAYERS-APART (997560)
  v_from date;
  v_to date;
begin$n$,
$o$  v_family uuid;
begin$o$);
