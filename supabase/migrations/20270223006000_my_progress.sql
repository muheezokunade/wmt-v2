-- MY-PROGRESS (Reviewer, #830 27 Dec 12:48 and 13:03; docs/design/my-progress on reviewer-my-progress): the numbers for the
-- monthly report. One function, for the signed-in member only, in a Space they belong to. It returns rows, not sentences: the
-- app works out what the pages say (findings.mjs), so the rules live in one place. Read fresh each time (late ticks can still
-- change a day for 14 days); nothing is stored. Switched off in the app (VITE_MY_PROGRESS) until the owner has seen the pages.
--
-- Rules this keeps in the data, not only on screen:
--   * Private: the caller's own rows only. There is no member argument; an admin gets their own report, never someone else's.
--   * Excused days leave no trace: an action the member's own excused days set aside comes out as done, with no time
--     (at: null, never a made-up one), and nothing names it: no field, flag, count or gap. The prayers count every day, so
--     they come from the real ticks, as the day's own numbers do: the report never disagrees with itself.
--   * Leave, free days, pauses, pardoned days and days with nothing to do are 'out'; days before their first counted day are
--     'before'. Neither counts for or against them. An action in a partial pause is left out of that day.
--   * Closed days only: nothing from today on.

-- How one action did in one month, as a % of the counted days it was on (excused days as done). Null with none.
create function private.my_series_month(p_space uuid, p_user uuid, p_series uuid, p_month date)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when count(*) = 0 then null else round(100.0 * count(*) filter (where x.done) / count(*))::int end
    from (
      select r.day,
             exists (select 1 from public.task_days td where td.task_id = t.id and td.day = r.day and td.done)
               or (t.excused and private.is_excused(p_user, r.day)) as done
        from public.day_results r
        join public.tasks t on t.space_id = p_space and t.owner_id = p_user and t.series_id = p_series
                           and r.day >= t.effective_from and (t.effective_to is null or r.day <= t.effective_to)
        -- As private.tasks_on: next month's copy keeps the series, and the old action's effective_to stays empty, so the
        -- goal's own month decides which one a day belongs to (Reviewer, 13:36).
        join public.goals g on g.id = t.goal_id and g.month = date_trunc('month', r.day)::date
                           and (g.dropped_from is null or r.day < g.dropped_from)
       where r.space_id = p_space and r.user_id = p_user
         and r.day >= p_month and r.day < (p_month + interval '1 month')::date
         and r.status in ('perfect', 'met', 'missed')
         and case t.schedule
               when 'daily' then true
               when 'weekdays' then extract(isodow from r.day) between 1 and 5
               else extract(dow from r.day)::smallint = any (t.days)
             end
         and not private.action_paused(p_space, p_user, t.series_id, r.day)
    ) x
$$;
revoke all on function private.my_series_month(uuid, uuid, uuid, date) from public, anon, authenticated;

-- One counted day's actions, as private.tasks_on reads them before anything is set aside (kept in step with it).
create function private.my_day_acts(p_space uuid, p_user uuid, p_day date, p_tz text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_excused boolean := private.is_excused(p_user, p_day);
  v_partial boolean := exists (select 1 from public.pause_requests r
                                where r.space_id = p_space and r.user_id = p_user and r.status = 'approved' and not r.all_actions
                                  and p_day between r.effective_from and r.end_day);
  -- PRAYERS-APART (Reviewer, #830 28 Dec 09:57): from the group's start date, no prayer is due on her excused days
  -- (prayers_apart_counts: due 0). Read through to_jsonb, so it works with or without 997500, as my_progress's v_apart does.
  v_apart boolean := coalesce((select (to_jsonb(ss) ->> 'prayers_apart_from')::date <= p_day
                                 from public.space_settings ss where ss.space_id = p_space), false);
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object('k', a.k, 'prayer', a.prayer, 'must', a.must, 'done', a.done, 'at', a.at)
                              order by a.prayer desc, a.k), '[]'::jsonb)
      from (
        select coalesce(initcap(t.builtin), t.series_id::text) as k, t.builtin is not null as prayer, t.must,
               -- The prayers come from the real ticks, as the day's own pct and status do. An action her own excused days set
               -- aside comes out as done, with no time (never a made-up one). Reviewer, 13:03 and 13:36. From the start date a
               -- prayer on her excused days is the same: nothing was asked of her, ticked or not (09:57). Before it, as before.
               case when s.aside = 'excused' or (t.builtin is not null and v_excused and v_apart) then true
                    else td.ticked_at is not null end as done,
               -- Hours from the start of that day, so 00:30 before the lock is 24.5 (Claude 5, 13:26).
               case when t.builtin is not null and v_excused and v_apart then null
                    when td.ticked_at is null then null
                    else round((extract(epoch from ((td.ticked_at at time zone p_tz) - p_day::timestamp)) / 3600)::numeric, 2) end as at
          from public.tasks t
          left join public.goals g on g.id = t.goal_id
          cross join lateral (select case when v_excused or v_partial
                                          then private.set_aside_reason(p_space, p_user, t.series_id, t.excused, p_day) end as aside) s
          left join lateral (select d.ticked_at from public.task_days d
                              where d.task_id = t.id and d.day = p_day and d.done limit 1) td on true
         where t.space_id = p_space and t.owner_id = p_user
           and t.builtin is distinct from 'taraweeh'
           and (case when t.builtin is not null
                     then coalesce((select ss.salah_built_in from public.space_settings ss where ss.space_id = p_space), false)
                     else g.month = date_trunc('month', p_day)::date and (g.dropped_from is null or p_day < g.dropped_from)
                end)
           and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
           and case t.schedule
                 when 'daily' then true
                 when 'weekdays' then extract(isodow from p_day) between 1 and 5
                 else extract(dow from p_day)::smallint = any (t.days)
               end
           and s.aside is distinct from 'paused'   -- a partial pause: not part of that day
      ) a);
end;
$$;
revoke all on function private.my_day_acts(uuid, uuid, date, text) from public, anon, authenticated;

create function public.my_progress(p_space uuid, p_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_m date := date_trunc('month', p_month)::date;
  v_end date;
  v_tz text;
  v_first date;
  v_days jsonb;
  v_built boolean;
  v_apart date;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not exists (select 1 from public.memberships ms where ms.space_id = p_space and ms.user_id = v_user) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  v_end := least((v_m + interval '1 month')::date - 1, private.member_date(p_space, v_user) - 1);
  if not exists (select 1 from public.day_results r where r.space_id = p_space and r.user_id = v_user and r.day between v_m and v_end) then
    return null;
  end if;
  v_tz := private.member_time_zone(p_space, v_user);
  v_first := (select min(r.day) from public.day_results r where r.space_id = p_space and r.user_id = v_user);
  v_built := coalesce((select ss.salah_built_in from public.space_settings ss where ss.space_id = p_space), false);
  -- PRAYERS-APART (Reviewer, #830 28 Dec 00:59): the group's start date, read so that this works with or without 997500.
  v_apart := (select (to_jsonb(ss) ->> 'prayers_apart_from')::date from public.space_settings ss where ss.space_id = p_space);

  select jsonb_agg(jsonb_build_object(
           'd', extract(day from g.day)::int,
           'wd', (extract(isodow from g.day)::int + 6) % 7,
           'status', x.status,
           'pct', case when x.status in ('perfect', 'met', 'missed') then r.pct end,
           'acts', case when x.status in ('perfect', 'met', 'missed') then private.my_day_acts(p_space, v_user, g.day, v_tz) else '[]'::jsonb end)
         order by g.day)
    into v_days
    from generate_series(v_m, v_end, interval '1 day') as g0 (ts)
    cross join lateral (select g0.ts::date as day) g
    left join public.day_results r on r.space_id = p_space and r.user_id = v_user and r.day = g.day
    cross join lateral (select case when r.status in ('perfect', 'met', 'missed') then r.status::text
                                    when r.status is null and g.day < v_first then 'before'
                                    else 'out' end as status) x;   -- pardoned, leave, free, paused, no_tasks (Reviewer, 13:03)

  return jsonb_build_object(
    'month', v_m,
    -- PRAYERS-APART: from this date the % is their own actions and the five prayers stand on their own. The pages add the
    -- line under any history that shows months from both sides, and average a month that straddles it from this date on.
    'apart_from', v_apart,
    'first_month', not exists (select 1 from public.day_results r where r.space_id = p_space and r.user_id = v_user and r.day < v_m
                                 and r.status in ('perfect', 'met', 'missed')),
    'name', (select p.first_name from public.profiles p where p.id = v_user),
    'joined', (select date_trunc('month', ms.created_at at time zone v_tz)::date from public.memberships ms
                where ms.space_id = p_space and ms.user_id = v_user),
    'days', v_days,
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', s.series_id, 'title', s.title, 'area', s.pillar, 'on', s.on_days, 'per', s.amount, 'unit', s.unit,
               'before', jsonb_build_array(private.my_series_month(p_space, v_user, s.series_id, (v_m - interval '2 months')::date),
                                           private.my_series_month(p_space, v_user, s.series_id, (v_m - interval '1 month')::date)))
             order by s.position, s.title)
        from (
          select distinct on (t.series_id) t.series_id, t.title, g.pillar, g.position, t.amount, g.target_unit as unit,
                 case t.schedule when 'daily' then '[0,1,2,3,4,5,6]'::jsonb
                                 when 'weekdays' then '[0,1,2,3,4]'::jsonb
                                 else (select coalesce(jsonb_agg(((dw + 6) % 7) order by (dw + 6) % 7), '[]'::jsonb) from unnest(t.days) dw) end as on_days
            from public.tasks t
            join public.goals g on g.id = t.goal_id and g.month = v_m
           where t.space_id = p_space and t.owner_id = v_user and t.builtin is null and not t.one_off
             and t.effective_from <= v_end and (t.effective_to is null or t.effective_to >= v_m)
           order by t.series_id, t.effective_from desc
        ) s), '[]'::jsonb),
    'prayers', case when v_built then '["Fajr", "Dhuhr", "Asr", "Maghrib", "Isha"]'::jsonb else '[]'::jsonb end,
    'months', coalesce((
      select jsonb_agg(jsonb_build_array(mo.m, mo.pct) order by mo.m)   -- the month's first day; the phone writes "Aug"
        from (select date_trunc('month', r.day)::date as m,
                     round(100.0 * count(*) filter (where r.status in ('perfect', 'met'))
                           / nullif(count(*) filter (where r.status in ('perfect', 'met', 'missed')), 0))::int as pct
                from public.day_results r
               where r.space_id = p_space and r.user_id = v_user and r.day < v_m
               group by 1) mo
       where mo.pct is not null), '[]'::jsonb),
    -- Never across the start date: last month under the old rule and this one under the new can't be compared, so nothing
    -- says "up from December" (Reviewer, 00:59).
    -- Both months wholly on one side: the start date on or before last month's first day, or after this month's last.
    'prev_counted', case when v_apart is null or v_apart <= (v_m - interval '1 month')::date or v_apart >= (v_m + interval '1 month')::date then
                    (select count(*) filter (where r.status in ('perfect', 'met'))::int from public.day_results r
                      where r.space_id = p_space and r.user_id = v_user
                        and r.day >= (v_m - interval '1 month')::date and r.day < v_m
                      having count(*) filter (where r.status in ('perfect', 'met', 'missed')) > 0) end,
    'since', jsonb_build_object(
      'counted', (select count(*)::int from public.day_results r where r.space_id = p_space and r.user_id = v_user
                     and r.day <= v_end and r.status in ('perfect', 'met')),
      'best', coalesce((select st.best_streak from public.member_stats st where st.space_id = p_space and st.user_id = v_user), 0),
      'pages', coalesce((select sum(q.pages)::int from public.quran_reading_days q where q.space_id = p_space and q.user_id = v_user
                            and q.day <= v_end), 0)),
    'belts', coalesce((
      select jsonb_agg(jsonb_build_array(initcap(b.belt), date_trunc('month', b.reached_at at time zone v_tz)::date) order by b.rank)
        from public.member_belts b
       where b.space_id = p_space and b.user_id = v_user and (b.reached_at at time zone v_tz)::date <= v_end), '[]'::jsonb),
    'review', (select jsonb_build_object('worked', mr.worked, 'change', mr.change) from public.month_reviews mr
                where mr.space_id = p_space and mr.user_id = v_user and mr.month = v_m),
    'quran', (select jsonb_agg(coalesce(q.pages, 0) order by g.day)
                from generate_series(v_m, v_end, interval '1 day') as g0 (ts)
                cross join lateral (select g0.ts::date as day) g
                left join public.quran_reading_days q on q.space_id = p_space and q.user_id = v_user and q.day = g.day),
    'khatm_page', (select qp.reader_page from public.quran_profiles qp where qp.space_id = p_space and qp.user_id = v_user)
  );
end;
$$;
revoke all on function public.my_progress(uuid, date) from public, anon;
grant execute on function public.my_progress(uuid, date) to authenticated;
