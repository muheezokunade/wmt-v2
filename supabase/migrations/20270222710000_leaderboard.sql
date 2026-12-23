-- LEADERBOARD (Muheez, 23 Dec 2026): the old app's leaderboard, in Community. Everyone in the group by name, for a day,
-- the 7 days up to it, or its month; streaks; missed days; and who has something overdue now.
--
-- One read, and it returns only what the page shows: a place, a first name, one number and a finish time. No member ids,
-- no count of actions, nothing about what is overdue or why, and never a late membership fee. Someone with no number that
-- day (on leave, paused, a free day, an undone day, not started, no actions) reads the same whatever the reason: a null.
-- "Show my name on leaderboards" off: "A member", here as in Seasons.

-- The day as it stands for everyone in the group, in one go. private.tasks_on says which actions count for one member; this
-- is the same rule for all of them, and leaderboard.test.sql holds the two together.
create function private.group_day(p_space uuid, p_day date)
returns table (user_id uuid, pct integer, finished timestamp)
language sql stable security definer set search_path = ''
as $$
  with everyone as (
    select m.user_id, private.member_time_zone(p_space, m.user_id) as tz
      from public.memberships m
     where m.space_id = p_space and m.status = 'active'
  ), who as (
    select e.user_id, e.tz, r.status, r.pct
      from everyone e
      left join public.day_results r on r.space_id = p_space and r.user_id = e.user_id and r.day = p_day
  ), open_now as materialized (
    -- Not closed yet: today where they live, or yesterday until the close reaches them.
    select w.user_id from who w
     where w.status is null
       and p_day between (private.rules_now() at time zone w.tz)::date - 1 and (private.rules_now() at time zone w.tz)::date
       and not exists (select 1 from public.free_days f where f.space_id = p_space and f.day = p_day)
       and not exists (select 1 from public.pauses z where z.space_id = p_space and z.user_id = w.user_id
                          and z.cancelled_at is null and p_day between z.start_day and z.end_day)
       and not exists (select 1 from public.leave_days l where l.space_id = p_space and l.user_id = w.user_id
                          and l.day = p_day and l.status = 'booked')
       and private.counts_on(p_space, w.user_id, p_day)
  ), actions as (
    select t.owner_id, t.id
      from open_now o
      join public.tasks t on t.owner_id = o.user_id
      left join public.goals g on g.id = t.goal_id
     where t.space_id = p_space and t.builtin is distinct from 'taraweeh'
       and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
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
    select a.owner_id, count(*) as total, count(*) filter (where d.done) as done, max(d.ticked_at) filter (where d.done) as at
      from actions a
      left join public.task_days d on d.task_id = a.id and d.day = p_day
     group by a.owner_id
  )
  select w.user_id,
         case when w.status in ('perfect', 'met', 'missed') then w.pct::integer
              when w.status is null then floor(l.done * 100.0 / l.total)::integer end,
         case when w.status = 'perfect' then (
                select max(d.ticked_at) from public.task_days d
                 where d.owner_id = w.user_id and d.space_id = p_space and d.day = p_day and d.done)
              when w.status is null and l.done = l.total then l.at end at time zone w.tz
    from who w
    left join live l on l.owner_id = w.user_id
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

  return (
    with everyone as (
      select m.user_id, p.first_name, coalesce(p.leaderboard_hidden, false) as hidden, m.user_id = v_user as me
        from public.memberships m
        join public.profiles p on p.id = m.user_id
       where m.space_id = p_space and m.status = 'active'
    ), numbers as (
      select g.user_id, g.pct as value, g.finished
        from private.group_day(p_space, v_day) g
       where p_view = 'today' and p_scope = 'day'
      union all
      select r.user_id, floor(avg(r.pct))::integer, null
        from public.day_results r
       where p_view = 'today' and p_scope <> 'day' and r.space_id = p_space and r.day between v_from and v_to
         and r.status in ('perfect', 'met', 'missed')
       group by r.user_id
      union all
      select s.user_id, s.streak, null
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
                           and r.day > coalesce(x.missed, '-infinity') and r.day <= v_day and r.status in ('met', 'perfect')) end::integer,
             null
        from everyone e
        left join public.member_stats s on s.space_id = p_space and s.user_id = e.user_id
       cross join lateral (select max(r.day) as missed from public.day_results r
                            where r.space_id = p_space and r.user_id = e.user_id and r.day <= v_day and r.status = 'missed') x
       where p_view = 'streak' and v_day < v_today
      union all
      select r.user_id, count(*)::integer, null
        from public.day_results r
       where p_view = 'misses' and r.space_id = p_space and r.day between v_from and v_to and r.status = 'missed'
       group by r.user_id
      union all
      -- Something overdue now, as ticking sees it. A late membership fee is also there, and is nobody else's business.
      select e.user_id, null, null
        from everyone e
       where p_view = 'defaulters'
         and exists (select 1 from public.miss_items i
                      where i.space_id = p_space and i.owner_id = e.user_id and i.status <> 'void' and i.due_at <= v_now
                        and i.confirmed_at is null and i.bailed_at is null)
         and exists (select 1 from private.overdue_items(p_space, e.user_id, v_now) o
                       join public.miss_items i on i.id = o.id)
    ), ranked as (
      select e.me, e.hidden, e.first_name, e.user_id, n.value, n.finished,
             case when n.value > 0 then rank() over (order by n.value desc nulls last, n.finished nulls last,
                                                         case when p_view = 'today' then coalesce(s.streak, 0) end desc) end as place
        from everyone e
        left join numbers n on n.user_id = e.user_id
        -- The same percentage: whoever has the longer streak comes first, as in the old app.
        left join public.member_stats s on s.space_id = p_space and s.user_id = e.user_id
        -- Misses and Defaulters list only who has one.
       where p_view in ('today', 'streak') or n.user_id is not null
    ), listed as (
      -- A hidden name is never placed by its alphabet.
      select r.*, row_number() over (order by r.place nulls last, r.value desc nulls last, r.hidden and not r.me,
                                              case when r.hidden and not r.me then md5(r.user_id::text) else r.first_name end) as n
        from ranked r
    ), shown as (
      select l.n, l.me, jsonb_strip_nulls(jsonb_build_object(
               'place', l.place,
               'name', case when l.hidden and not l.me then null else l.first_name end,
               'value', l.value,
               'finished', to_char(l.finished, 'HH24:MI'),
               'me', case when l.me then true end)) as line
        from listed l
    )
    select jsonb_build_object(
      'today', v_today, 'day', v_day, 'from', v_from, 'to', v_to,
      'standard', coalesce((select s.daily_standard_pct from public.space_settings s where s.space_id = p_space), 80),
      'total', (select count(*) from shown),
      'any', exists (select 1 from listed where value > 0),
      'rows', coalesce((select jsonb_agg(line order by n) from shown where n <= least(greatest(coalesce(p_limit, 50), 1), 1000)), '[]'::jsonb),
      'me', (select line from shown where me))
  );
end;
$$;
revoke all on function public.leaderboard(uuid, text, text, date, integer) from public, anon;
grant execute on function public.leaderboard(uuid, text, text, date, integer) to authenticated;
