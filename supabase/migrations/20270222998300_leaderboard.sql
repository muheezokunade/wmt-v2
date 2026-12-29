-- LEADERBOARD (Muheez, 23 Dec 2026; the changed design, 24 Dec): a leaderboard in Community.
--   * Today names nobody. It says how many have finished and started, the reader's own place, how many people one more tick
--     would pass, and, in a group of 20 or more, everyone's percentage as a dot with no name.
--   * Names only for days that have closed (an earlier day, a week, a month), each in steps of 10% (rounded down), in bands
--     sorted by name. No finish times and no "First in".
--   * Someone with no result isn't returned at all, on any list, and neither is someone on a full pause today.
-- One read, and it returns only what the page shows: no member ids, no count of actions, nothing about what is overdue or
-- why, and never a late membership fee. "Show my name on leaderboards" off: "A member", here as in Seasons.

-- A closed day's number, in steps of 10%, rounded down (Reviewer, 24 Dec): 100 is everything done, and 80 is 80 to 89, so
-- nobody under the 80% line stands with those over it.
create function private.board_step(p_pct numeric)
returns integer language sql immutable set search_path = '' as $$ select (floor(p_pct / 10) * 10)::integer $$;
revoke all on function private.board_step(numeric) from public, anon, authenticated;

-- The day as it stands for everyone in the group, in one go. private.tasks_on says which actions count for one member; this
-- is the same rule for all of them, and leaderboard.test.sql holds the two together.
-- PRAYERS-APART (Reviewer, #830): from the group's start date the open day is read as private.prayers_apart_judge reads it
-- at the close, so the board, Today and the close agree. pct is her own actions only (all five prayers ticked and nothing
-- of her own: 100); done and total are her own actions only, so "one more tick" never counts a prayer; finished is all
-- five prayers and every action (the close's perfect, FIRST-PRAYERS included); started is any tick, a prayer included.
-- Nobody else is told what is left, only the counts.
create function private.group_day(p_space uuid, p_day date)
returns table (user_id uuid, pct integer, done integer, total integer, finished boolean, started boolean)
language sql stable security definer set search_path = ''
as $$
  with apart as (
    select private.prayers_apart_on(p_space, p_day) as on
  ), everyone as (
    -- LEADERBOARD-FAST (Reviewer, #830 29 Dec 16:13): private.member_time_zone's own rule, for everyone at once instead of
    -- a call each. leaderboard_fast.test.sql holds the two together.
    select m.user_id, coalesce(case when s.use_member_time_zone then pz.tz else s.default_time_zone end, pz.tz) as tz
      from public.memberships m
      left join public.space_settings s on s.space_id = p_space
      left join public.profiles p on p.id = m.user_id
      cross join lateral (
        select coalesce(case when p.time_zone_next is not null
                                  and ((select private.rules_now()) at time zone p.time_zone)::date >= p.time_zone_from
                                  and ((select private.rules_now()) at time zone p.time_zone_next)::date >= p.time_zone_from
                             then p.time_zone_next else p.time_zone end, 'Africa/Lagos') as tz) pz
     where m.space_id = p_space and m.status = 'active'
  ), who as (
    select e.user_id, e.tz, r.status, r.pct
      from everyone e
      left join public.day_results r on r.space_id = p_space and r.user_id = e.user_id and r.day = p_day
  ), open_now as materialized (
    -- Not closed yet: today where they live, or yesterday until the close reaches them.
    select w.user_id from who w
     where w.status is null
       and p_day between ((select private.rules_now()) at time zone w.tz)::date - 1 and ((select private.rules_now()) at time zone w.tz)::date
       and not exists (select 1 from public.free_days f where f.space_id = p_space and f.day = p_day)
       and not exists (select 1 from public.pauses z where z.space_id = p_space and z.user_id = w.user_id
                          and z.cancelled_at is null and p_day between z.start_day and z.end_day)
       and not exists (select 1 from public.leave_days l where l.space_id = p_space and l.user_id = w.user_id
                          and l.day = p_day and l.status = 'booked')
       and private.counts_on(p_space, w.user_id, p_day)
  ), actions as (
    -- LEADERBOARD-FAST: the space's actions for this day, read once, and only this month's goals' actions and the built-in
    -- prayers. Starting from whose day is open made the database go member by member through every action they ever had,
    -- because it can't tell how many days are open; that is applied at the end instead.
    select t.owner_id, t.id, coalesce(t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha'), false) as prayer
      from public.tasks t
      left join public.goals g on g.id = t.goal_id
     where t.space_id = p_space and t.builtin is distinct from 'taraweeh'
       and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
       and (t.builtin is not null or t.goal_id in (select g2.id from public.goals g2 where g2.space_id = p_space and g2.month = date_trunc('month', p_day)::date))
       and case when t.builtin is not null
                then coalesce((select s.salah_built_in from public.space_settings s where s.space_id = p_space), false)
                else g.month = date_trunc('month', p_day)::date and (g.dropped_from is null or p_day < g.dropped_from) end
       and case t.schedule when 'daily' then true
                           when 'weekdays' then extract(isodow from p_day) between 1 and 5
                           else extract(dow from p_day)::smallint = any (t.days) end
       and not (t.excused and exists (select 1 from public.excused_periods e where e.user_id = t.owner_id
                                        and e.starts_on <= p_day and p_day < coalesce(e.ended_early_on, e.ends_on)))
       and not exists (select 1 from public.pause_requests q where q.space_id = p_space and q.user_id = t.owner_id
                          and q.status = 'approved' and not q.all_actions
                          and p_day between q.effective_from and q.end_day and t.series_id = any (q.series_ids))
  ), live as (
    select a.owner_id, count(*) as total, count(*) filter (where d.done) as done,
           count(*) filter (where not a.prayer) as own_total, count(*) filter (where not a.prayer and d.done) as own_done,
           -- As prayers_apart_counts: prayers aren't due on excused days.
           case when private.is_excused(a.owner_id, p_day) then 0 else count(*) filter (where a.prayer) end as due,
           case when private.is_excused(a.owner_id, p_day) then 0 else count(*) filter (where a.prayer and d.done) end as prayers_done,
           (select x.on from apart x) and private.is_first_prayer_day(p_space, a.owner_id, p_day) as first_day
      from actions a
      left join public.task_days d on d.task_id = a.id and d.day = p_day
     group by a.owner_id
  ), open_day as (
    select l.owner_id,
           case when not (select x.on from apart x) then floor(l.done * 100.0 / l.total)::integer
                when l.own_total = 0 and l.due = 0 then null
                when l.own_total > 0 then floor(l.own_done * 100.0 / l.own_total)::integer
                when l.prayers_done = l.due then 100 else 0 end as pct,
           case when (select x.on from apart x) then l.own_done else l.done end::integer as done,
           case when (select x.on from apart x) then l.own_total else l.total end::integer as total,
           case when not (select x.on from apart x) then l.done = l.total
                when l.own_total > 0 then l.own_done = l.own_total and (l.prayers_done = l.due or l.first_day)
                else l.due > 0 and l.prayers_done = l.due end as finished,
           case when (select x.on from apart x) then l.own_done + l.prayers_done > 0 else l.done > 0 end as started
      from live l
  )
  select w.user_id,
         case when w.status in ('perfect', 'met', 'missed') then w.pct::integer
              when w.status is null then o.pct end,
         -- Today's own count, for "one more tick takes you to …": only while the day is open.
         case when w.status is null and o.pct is not null then o.done end,
         case when w.status is null and o.pct is not null then o.total end,
         case when w.status is null then o.pct is not null and o.finished else w.status = 'perfect' end,
         case when w.status is null then o.pct is not null and o.started end
    from who w
    left join open_day o on o.owner_id = w.user_id and w.user_id in (select n.user_id from open_now n)
$$;
revoke all on function private.group_day(uuid, date) from public, anon, authenticated;

-- p_view: today (percentages), streak, misses, defaulters. p_scope, for the first and the third: day, week (the 7 days up to
-- p_day) or month (p_day's own). A week and a month count closed days only: today at 6am would pull everyone down.
create function public.leaderboard(p_space uuid, p_view text default 'today', p_scope text default 'day', p_day date default null, p_limit integer default 50)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_today date;
  v_day date;
  v_from date;
  v_to date;
  v_standard integer;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_view is null or p_view not in ('today', 'streak', 'misses', 'defaulters')
     or p_scope is null or p_scope not in ('day', 'week', 'month') then
    raise exception 'invalid_view' using errcode = '22023';
  end if;
  v_today := private.member_date(p_space, v_user);
  v_day := least(coalesce(p_day, v_today), v_today);
  v_from := case p_scope when 'day' then v_day when 'week' then v_day - 6 else date_trunc('month', v_day)::date end;
  v_to := case p_scope when 'month' then (v_from + interval '1 month')::date - 1 else v_day end;
  v_standard := coalesce((select s.daily_standard_pct from public.space_settings s where s.space_id = p_space), 80);

  -- Today, still open: nobody is named. Counts, the reader's own place, and dots with no names from 20 people up.
  if p_view = 'today' and p_scope = 'day' and v_day = v_today then
    return (
      with counted as (
        select g.user_id, g.pct, g.done, g.total, g.finished, g.started
          from private.group_day(p_space, v_day) g
         where g.pct is not null
           and not exists (select 1 from public.pauses pz where pz.space_id = p_space and pz.user_id = g.user_id and pz.cancelled_at is null
                             and private.member_date(p_space, g.user_id) between pz.start_day and pz.end_day)
      ), mine as (
        select c.*, case when c.pct < 100 and c.total > 0 then floor((c.done + 1) * 100.0 / c.total)::integer end as next
          from counted c where c.user_id = v_user
      )
      select jsonb_build_object(
        'open', true, 'today', v_today, 'day', v_day, 'from', v_day, 'to', v_day, 'standard', v_standard,
        'counted', (select count(*) from counted),
        'finished', (select count(*) from counted where finished),
        'started', (select count(*) from counted where started),
        'dots', case when (select count(*) from counted) >= 20 then (select jsonb_agg(pct order by pct) from counted) end,
        'me', (select jsonb_strip_nulls(jsonb_build_object(
                 'value', m.pct,
                 -- 0% has no place yet.
                 'place', case when m.pct > 0 then 1 + (select count(*) from counted c where c.pct > m.pct) end,
                 'next', m.next,
                 -- Level with them or ahead now, and behind after one more tick.
                 'passes', case when m.next is not null then
                             (select count(*) from counted c where c.user_id <> m.user_id and c.pct >= m.pct and c.pct < m.next) end))
                from mine m),
        'rows', '[]'::jsonb, 'total', 0)
    );
  end if;

  return (
    with everyone as (
      select m.user_id, p.first_name, coalesce(p.leaderboard_hidden, false) as hidden, m.user_id = v_user as me
        from public.memberships m
        join public.profiles p on p.id = m.user_id
       where m.space_id = p_space and m.status = 'active'
         -- On a full pause today: not on any list.
         and not exists (select 1 from public.pauses pz where pz.space_id = p_space and pz.user_id = m.user_id and pz.cancelled_at is null
                           and private.member_date(p_space, m.user_id) between pz.start_day and pz.end_day)
    ), numbers as (
      -- A closed day, a week or a month: as it closed, in steps of 10%.
      select r.user_id, private.board_step(avg(r.pct)) as value
        from public.day_results r
       where p_view = 'today' and r.space_id = p_space and r.day between v_from and least(v_to, v_today - 1)
         and r.status in ('perfect', 'met', 'missed')
         -- PRAYERS-APART: a day missed for a compulsory prayer has no % for anyone but its member (as admin_day_pcts), so it
         -- isn't averaged in: its own-actions % would tell the group that only a prayer was left.
         and not private.compulsory_left(r)
       group by r.user_id
      union all
      select s.user_id, s.streak
        from public.member_stats s
       where p_view = 'streak' and v_day = v_today and s.space_id = p_space
      union all
      -- As the streak stood that evening (the same sum as private.refresh_streak).
      select e.user_id,
             case when s.carried_at is not null and v_day < s.carried_at then null
                  when s.carried_at is not null and coalesce(x.missed, '-infinity') <= s.carried_at
                    then s.carried_streak + (select count(*) from public.day_results r where r.space_id = p_space and r.user_id = e.user_id
                                                and r.day > s.carried_at and r.day <= v_day and r.status in ('met', 'perfect'))
                  else (select count(*) from public.day_results r where r.space_id = p_space and r.user_id = e.user_id
                           and r.day > coalesce(x.missed, '-infinity') and r.day <= v_day and r.status in ('met', 'perfect')) end::integer
        from everyone e
        left join public.member_stats s on s.space_id = p_space and s.user_id = e.user_id
       cross join lateral (select max(r.day) as missed from public.day_results r
                            where r.space_id = p_space and r.user_id = e.user_id and r.day <= v_day and r.status = 'missed') x
       where p_view = 'streak' and v_day < v_today
      union all
      select r.user_id, count(*)::integer
        from public.day_results r
       where p_view = 'misses' and r.space_id = p_space and r.day between v_from and v_to and r.status = 'missed'
       group by r.user_id
      union all
      -- Something overdue now, as ticking sees it. A late membership fee is also there, and is nobody else's business.
      select e.user_id, 0
        from everyone e
       where p_view = 'defaulters'
         and exists (select 1 from public.miss_items i
                      where i.space_id = p_space and i.owner_id = e.user_id and i.status <> 'void' and i.due_at <= v_now
                        and i.confirmed_at is null and i.bailed_at is null)
         and exists (select 1 from private.overdue_items(p_space, e.user_id, v_now) o
                       join public.miss_items i on i.id = o.id)
    ), ranked as (
      -- Someone with no result isn't on the list at all.
      select e.me, e.hidden, e.first_name, e.user_id, n.value,
             case when p_view in ('streak', 'misses') and n.value > 0 then rank() over (order by n.value desc) end as place
        from everyone e
        join numbers n on n.user_id = e.user_id and n.value is not null
       -- Streak lists who has one.
       where not (p_view = 'streak' and n.value = 0)
    ), listed as (
      -- In a band (or a place), by name. A hidden name is never placed by its alphabet.
      select r.*, row_number() over (order by r.value desc, r.hidden and not r.me,
                                              case when r.hidden and not r.me then md5(r.user_id::text) else r.first_name end) as n
        from ranked r
    ), shown as (
      select l.n, l.me, jsonb_strip_nulls(jsonb_build_object(
               'place', l.place,
               'name', case when l.hidden and not l.me then null else l.first_name end,
               'value', case when p_view <> 'defaulters' then l.value end,
               'me', case when l.me then true end)) as line
        from listed l
    )
    select jsonb_build_object(
      'open', false, 'today', v_today, 'day', v_day, 'from', v_from, 'to', least(v_to, case when p_view = 'today' then v_today - 1 else v_to end),
      'standard', v_standard,
      'total', (select count(*) from shown),
      'rows', coalesce((select jsonb_agg(line order by n) from shown where n <= least(greatest(coalesce(p_limit, 50), 1), 1000)), '[]'::jsonb),
      'me', (select line from shown where me))
  );
end;
$$;
revoke all on function public.leaderboard(uuid, text, text, date, integer) from public, anon;
grant execute on function public.leaderboard(uuid, text, text, date, integer) to authenticated;
