-- LEADERBOARD (Muheez, 23 Dec 2026; exact figures and letters, 2 January 2027): a leaderboard in Community.
--   * Results for a closed day: who, and the exact %, best first. A week or a month: the average of its closed days.
--   * Someone who hides their name is "Member A", "Member B" to members, lettered afresh in each list. The group's owner and
--     admins see everybody's name, marked as hidden from members.
--   * Today, while it's open, names nobody to members: how many have finished and started, the reader's own place, what one
--     more tick would pass, and, in a group of 20 or more, everyone's % as a dot. The owner and admins see names and % too.
--   * Results, Misses and Defaulters start on 2 January 2027. No day before it can be asked for, by anyone.
--   * The % is a member's own actions. Should the prayers count towards a day again, for a day or in a group, its figures are
--     in steps of 10%, and a day missed for that alone isn't listed.
--   * Someone with no result isn't returned at all, on any list, to anyone, and neither is someone on a full pause today.
-- One read, and it returns only what the page shows: no ids, no count of actions, nothing about what is overdue or why, and
-- never a late membership fee. Who is asking is decided here, never by the app.
-- Undo: scripts/oneoff/2027-01-leaderboard-undo.sql, by itself.

-- The first day any figure, missed day or overdue item can be from.
create function private.board_start()
returns date language sql immutable set search_path = '' as $$ select date '2027-01-02' $$;

-- Steps of 10%, rounded down: 100 is everything done, and 80 is 80 to 89.
create function private.board_step(p_pct numeric)
returns integer language sql immutable set search_path = '' as $$ select (floor(p_pct / 10) * 10)::integer $$;

-- 1 is A, 26 is Z, 27 is AA.
create function private.board_letter(p_n bigint)
returns text language sql immutable set search_path = '' as $$
  select case when p_n > 26 then chr(64 + ((p_n - 1) / 26)::integer) else '' end || chr(65 + ((p_n - 1) % 26)::integer)
$$;

-- What orders hidden names that are level, differently in each list and not to be worked out from outside. One row, no person.
create table private.board_salt (
  one  boolean primary key default true check (one),
  salt uuid not null default gen_random_uuid()
);
alter table private.board_salt enable row level security;
revoke all on private.board_salt from public, anon, authenticated;
insert into private.board_salt default values;

create function private.board_order(p_list text, p_user uuid)
returns text language sql stable security definer set search_path = '' as $$
  select md5(s.salt::text || ':' || p_list || ':' || p_user::text) from private.board_salt s
$$;

-- A missed day that can be listed: from the start, and not one the prayers alone may have decided.
create function private.board_missed(r public.day_results)
returns boolean language sql stable security definer set search_path = '' as $$
  select r.status = 'missed' and r.day >= private.board_start()
     and (r.blocked
          or (r.tasks_total > 0 and r.pct < coalesce((select s.daily_standard_pct from public.space_settings s where s.space_id = r.space_id), 80))
          or case when private.prayers_apart_on(r.space_id, r.day)
                  then not exists (select 1 from private.day_prayers p
                                    where p.space_id = r.space_id and p.user_id = r.user_id and p.day = r.day and p.compulsory and p.done < p.due)
                  else not coalesce((select s.salah_built_in from public.space_settings s where s.space_id = r.space_id), false) end)
$$;
revoke all on function private.board_start(), private.board_step(numeric), private.board_letter(bigint), private.board_order(text, uuid),
  private.board_missed(public.day_results) from public, anon, authenticated;

-- The day as it stands for everyone in the group, in one go. private.tasks_on says which actions count for one member; this
-- is the same rule for all of them, and leaderboard.test.sql holds the two together.
create function private.group_day(p_space uuid, p_day date)
returns table (user_id uuid, pct integer, done integer, total integer)
language sql stable security definer set search_path = ''
as $$
  with everyone as (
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
    select e.user_id, e.tz, r.status, r.pct, r.tasks_total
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
    select t.owner_id, t.id
      from public.tasks t
      left join public.goals g on g.id = t.goal_id
     where t.space_id = p_space and t.builtin is distinct from 'taraweeh'
       -- A day on which the prayers stand apart is the member's own actions only.
       and (t.builtin is null or not private.prayers_apart_on(p_space, p_day))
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
    select a.owner_id, count(*) as total, count(*) filter (where d.done) as done
      from actions a
      left join public.task_days d on d.task_id = a.id and d.day = p_day
     group by a.owner_id
  )
  select w.user_id,
         case when w.status in ('perfect', 'met', 'missed') then case when w.tasks_total > 0 then w.pct::integer end
              when w.status is null then floor(l.done * 100.0 / l.total)::integer end,
         -- Today's own count, for "one more tick takes you to …": only while the day is open.
         case when w.status is null then l.done::integer end,
         case when w.status is null then l.total::integer end
    from who w
    left join live l on l.owner_id = w.user_id and w.user_id in (select o.user_id from open_now o)
$$;
revoke all on function private.group_day(uuid, date) from public, anon, authenticated;

-- p_view: today (Results), streak, misses, defaulters. p_scope, for the first and the third: day, week (the 7 days up to p_day)
-- or month (p_day's own). A week and a month count closed days only. Streak and Defaulters are as they stand now.
create function public.leaderboard(p_space uuid, p_view text default 'today', p_scope text default 'day', p_day date default null, p_limit integer default 50)
returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_start date := private.board_start();
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 1000);
  v_today date;
  v_day date;
  v_from date;
  v_to date;
  v_standard integer;
  v_admin boolean;
  v_salah boolean;
  v_apart date;
  v_compulsory boolean;
  v_steps boolean;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_view is null or p_view not in ('today', 'streak', 'misses', 'defaulters')
     or p_scope is null or p_scope not in ('day', 'week', 'month') then
    raise exception 'invalid_view' using errcode = '22023';
  end if;
  v_admin := private.has_role(p_space, '{owner,admin}');
  v_today := private.member_date(p_space, v_user);
  v_day := case when p_view in ('streak', 'defaulters') then v_today else least(coalesce(p_day, v_today), v_today) end;
  v_from := case when p_view in ('streak', 'defaulters') or p_scope = 'day' then v_day
                 when p_scope = 'week' then v_day - 6 else date_trunc('month', v_day)::date end;
  v_to := case when p_view in ('today', 'misses') and p_scope = 'month' then (v_from + interval '1 month')::date - 1 else v_day end;
  if p_view in ('today', 'misses') then
    if v_to < v_start then raise exception 'too_early' using errcode = '22023'; end if;
    v_from := greatest(v_from, v_start);
  end if;
  select s.daily_standard_pct, coalesce(s.salah_built_in, false), s.prayers_apart_from, coalesce(s.prayers_compulsory, true)
    into v_standard, v_salah, v_apart, v_compulsory from public.space_settings s where s.space_id = p_space;
  v_standard := coalesce(v_standard, 80);
  -- The prayers are part of the %, not apart from it: steps of 10%.
  v_steps := coalesce(v_salah, false) and (v_apart is null or v_from < v_apart);

  -- Today, still open: nobody is named to members. Counts, the reader's own place, and dots with no names from 20 people up.
  if p_view = 'today' and p_scope = 'day' and v_day = v_today then
    v_steps := v_steps or (coalesce(v_salah, false) and v_compulsory);
    return (
      with counted as (
        select g.user_id, g.pct, g.done, g.total
          from private.group_day(p_space, v_day) g
         where g.pct is not null
           and not exists (select 1 from public.pauses pz where pz.space_id = p_space and pz.user_id = g.user_id and pz.cancelled_at is null
                             and private.member_date(p_space, g.user_id) between pz.start_day and pz.end_day)
      ), mine as (
        select c.*, case when c.pct < 100 and c.total > 0 then floor((c.done + 1) * 100.0 / c.total)::integer end as next
          from counted c where c.user_id = v_user
      ), named as (
        -- For the owner and admins only.
        select c.user_id, x.value, rank() over (order by x.value desc) as place, p.first_name, coalesce(p.leaderboard_hidden, false) as hidden,
               row_number() over (order by x.value desc, p.first_name, private.board_order('now|' || v_day, c.user_id)) as n
          from counted c
          join public.profiles p on p.id = c.user_id
         cross join lateral (select case when v_steps then private.board_step(c.pct) else c.pct end as value) x
         where v_admin
      )
      select jsonb_strip_nulls(jsonb_build_object('admin', case when v_admin then true end, 'steps', case when v_steps then true end))
          || jsonb_build_object(
        'open', true, 'today', v_today, 'day', v_day, 'from', v_day, 'to', v_day, 'standard', v_standard,
        'counted', (select count(*) from counted),
        'finished', (select count(*) from counted where pct = 100),
        'started', (select count(*) from counted where pct > 0),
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
        'rows', coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
                                   'place', case when not v_steps then n.place end, 'name', coalesce(n.first_name, 'A member'), 'value', n.value,
                                   'hidden', case when n.hidden then true end, 'me', case when n.user_id = v_user then true end)) order by n.n)
                            from named n where n.n <= v_limit), '[]'::jsonb),
        'total', (select count(*) from named))
    );
  end if;

  if p_view = 'today' and not v_steps and v_salah then
    -- On any of these days somebody's result could turn on a prayer.
    v_steps := exists (select 1 from public.day_results r
                         join private.day_prayers p on p.space_id = r.space_id and p.user_id = r.user_id and p.day = r.day
                        where r.space_id = p_space and r.day between v_from and least(v_to, v_today - 1) and p.compulsory);
  end if;

  return (
    with everyone as (
      select m.user_id, p.first_name, coalesce(p.leaderboard_hidden, false) as hidden, m.user_id = v_user as me,
             private.board_order(concat_ws('|', p_view, v_from, v_to), m.user_id) as mixed
        from public.memberships m
        join public.profiles p on p.id = m.user_id
       where m.space_id = p_space and m.status = 'active'
         -- On a full pause today: not on any list.
         and not exists (select 1 from public.pauses pz where pz.space_id = p_space and pz.user_id = m.user_id and pz.cancelled_at is null
                           and private.member_date(p_space, m.user_id) between pz.start_day and pz.end_day)
    ), numbers as (
      -- A closed day, a week or a month, as it closed: own actions only, rounded down.
      select r.user_id, case when v_steps then private.board_step(avg(r.pct)) else floor(avg(r.pct))::integer end as value
        from public.day_results r
       where p_view = 'today' and r.space_id = p_space and r.day between v_from and least(v_to, v_today - 1)
         and r.status in ('perfect', 'met', 'missed') and r.tasks_total > 0
       group by r.user_id
      union all
      select s.user_id, s.streak
        from public.member_stats s
       where p_view = 'streak' and s.space_id = p_space
      union all
      select r.user_id, count(*)::integer
        from public.day_results r
       where p_view = 'misses' and r.space_id = p_space and r.day between v_from and v_to and private.board_missed(r)
       group by r.user_id
      union all
      -- Something overdue now, as ticking sees it. A late membership fee is also there, and is nobody else's business.
      select e.user_id, 0
        from everyone e
       where p_view = 'defaulters'
         and exists (select 1 from public.miss_items i
                       join public.day_results r on r.space_id = i.space_id and r.user_id = i.member_id and r.day = i.day
                      where i.space_id = p_space and i.owner_id = e.user_id and i.status <> 'void' and i.due_at <= v_now and i.day >= v_start
                        and i.confirmed_at is null and i.bailed_at is null
                        and private.board_missed(r)
                        and exists (select 1 from private.overdue_items(p_space, e.user_id, v_now) o where o.id = i.id))
    ), ranked as (
      -- Someone with no result isn't on the list at all.
      select e.*, n.value,
             case when p_view <> 'defaulters' and not (p_view = 'today' and v_steps) then rank() over (order by n.value desc) end as place
        from everyone e
        join numbers n on n.user_id = e.user_id and n.value is not null
       -- Streak lists who has one.
       where not (p_view = 'streak' and n.value = 0)
    ), listed as (
      -- Best first. Level: by name, then those who hide it, in an order of this list's own. The same for every reader.
      select r.*, row_number() over (order by r.value desc, r.hidden, case when r.hidden then r.mixed else r.first_name end, r.mixed) as n
        from ranked r
    ), lettered as (
      select l.*, case when l.hidden then private.board_letter(row_number() over (partition by l.hidden order by l.n)) end as letter
        from listed l
    ), shown as (
      select l.n, l.me, jsonb_strip_nulls(jsonb_build_object(
               'place', l.place,
               'name', case when l.me or v_admin or not l.hidden then coalesce(l.first_name, 'A member') end,
               -- A member sees the letter in place of the name; the person themselves, what others see.
               'letter', case when l.me or not v_admin then l.letter end,
               'hidden', case when l.hidden and (v_admin or l.me) then true end,
               'value', case when p_view <> 'defaulters' then l.value end,
               'me', case when l.me then true end)) as line
        from lettered l
    )
    select jsonb_strip_nulls(jsonb_build_object('admin', case when v_admin then true end, 'steps', case when p_view = 'today' and v_steps then true end))
        || jsonb_build_object(
      'open', false, 'today', v_today, 'day', v_day, 'from', v_from, 'to', least(v_to, case when p_view = 'today' then v_today - 1 else v_to end),
      'standard', v_standard,
      'total', (select count(*) from shown),
      'rows', coalesce((select jsonb_agg(line order by n) from shown where n <= v_limit), '[]'::jsonb),
      'me', (select line from shown where me))
  );
end;
$$;
revoke all on function public.leaderboard(uuid, text, text, date, integer) from public, anon;
grant execute on function public.leaderboard(uuid, text, text, date, integer) to authenticated;
