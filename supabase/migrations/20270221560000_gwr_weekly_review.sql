-- G-WR: the weekly goals review. Claude 5's plan (17 Dec, #27), with Muheez's answers (18 Dec):
--   1 A: "adjust" sets an aim of days for next week. The goal and its target still change only at
--        month end (DEC-29).
--   2 A: 25 XP once a week (the reward rule `weekly_review`, there since G-03). No coins.
--   3 B: missing it takes nothing away; the month review shows "3 of 4 weekly reviews done".
--
-- Switched off for every Space, WMT included, until Muheez turns it on after the beta:
-- `space_settings.weekly_review`, which no member or owner can change (no update grant).
--
-- A week is Monday to Sunday, by the member's own date. The review opens on Sunday and stays open
-- until Monday's lock (11pm in WMT). Each goal's week: days planned (a day one of its actions was due,
-- leaving out leave, free, pardoned and paused days) and days done (one of its actions ticked).
-- Private to the member, like the journal, and in Download my data.

alter table public.space_settings add column weekly_review boolean not null default false;

create table public.weekly_reviews (
  space_id    uuid not null references public.spaces (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  week        date not null check (extract(isodow from week) = 1),
  -- Next week's aims: [{"goal_id": uuid, "days": 1..7}]. A goal with no aim is kept as it is.
  aims        jsonb not null default '[]'::jsonb check (jsonb_typeof(aims) = 'array'),
  reflection  text check (char_length(reflection) <= 500),
  saved_at    timestamptz not null default now(),
  primary key (space_id, user_id, week)
);
alter table public.weekly_reviews enable row level security;
revoke all on public.weekly_reviews from public, anon, authenticated;
grant select on public.weekly_reviews to authenticated;
-- Private, like the journal and the month review: only the member.
create policy weekly_reviews_select on public.weekly_reviews for select to authenticated
  using (user_id = (select private.current_user_id()));

-- The week whose review is open now for this member, or null. Sunday: the week ending today.
-- Monday before the lock: the week that ended yesterday.
create function private.weekly_review_week(p_space uuid, p_user uuid)
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_today date := private.member_date(p_space, p_user);
begin
  if extract(isodow from v_today) = 7 then return v_today - 6; end if;
  if extract(isodow from v_today) = 1 and private.rules_now() < private.lock_at(p_space, p_user, v_today) then return v_today - 7; end if;
  return null;
end;
$$;

-- Each goal's week for this member: days planned and days done (Claude 5's plan).
create function private.weekly_goal_days(p_space uuid, p_user uuid, p_week date)
returns table (goal_id uuid, planned integer, done integer)
language sql
stable
security definer
set search_path = ''
as $$
  with days as (
    select d::date as day from generate_series(p_week, p_week + 6, interval '1 day') d
  ), counted as (
    -- Leave, free, pardoned and paused days aren't counted as planned.
    select day from days x
     where not exists (select 1 from public.day_results r where r.space_id = p_space and r.user_id = p_user and r.day = x.day
                         and r.status in ('leave', 'free', 'pardoned', 'paused'))
       and not exists (select 1 from public.leave_days l where l.space_id = p_space and l.user_id = p_user and l.day = x.day and l.status = 'booked')
       and not exists (select 1 from public.free_days f where f.space_id = p_space and f.day = x.day)
       and not exists (select 1 from public.pauses p where p.space_id = p_space and p.user_id = p_user and p.cancelled_at is null
                         and x.day between p.start_day and p.end_day)
  ), due as (
    select c.day, t.goal_id, bool_or(td.done is true) as done
      from counted c
     cross join lateral private.tasks_on(p_space, p_user, c.day) t
      left join public.task_days td on td.task_id = t.id and td.day = c.day and td.done
     where t.goal_id is not null
     group by c.day, t.goal_id
  )
  select goal_id, count(*)::integer, count(*) filter (where done)::integer from due group by goal_id
$$;

-- What the Goals tab and the review page need. When switched off: {"enabled": false}.
create function public.weekly_review(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_today date;
  v_week date;
  v_shown date;
  v_prev jsonb;
  v_saved public.weekly_reviews;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not coalesce((select weekly_review from public.space_settings where space_id = p_space), false) then
    return jsonb_build_object('enabled', false);
  end if;
  v_today := private.member_date(p_space, v_user);
  v_week := private.weekly_review_week(p_space, v_user);
  -- When it's closed, the week so far (Monday to today), so the card has something to say.
  v_shown := coalesce(v_week, v_today - (extract(isodow from v_today)::int - 1));
  select aims into v_prev from public.weekly_reviews where space_id = p_space and user_id = v_user and week = v_shown - 7;
  select * into v_saved from public.weekly_reviews where space_id = p_space and user_id = v_user and week = v_shown;
  return jsonb_build_object(
    'enabled', true,
    'open', v_week is not null,
    'week', v_shown,
    'opens_on', v_shown + 6,
    'closes_at', private.lock_at(p_space, v_user, v_shown + 7),
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', g.id, 'title', g.title, 'pillar', g.pillar,
               'planned', coalesce(w.planned, 0), 'done', coalesce(w.done, 0),
               'pct', case when coalesce(w.planned, 0) > 0 then round(w.done * 100.0 / w.planned)::int end,
               -- The aim set in last week's review (for this goal, or the goal it was kept from).
               'aim', (select (a ->> 'days')::int from jsonb_array_elements(coalesce(v_prev, '[]')) a
                        where a ->> 'goal_id' in (g.id::text, g.kept_from::text) limit 1),
               -- The aim set in this week's review, for next week.
               'next_aim', (select (a ->> 'days')::int from jsonb_array_elements(coalesce(v_saved.aims, '[]')) a
                             where a ->> 'goal_id' = g.id::text limit 1))
             order by g.month, g.position)
        from public.goals g
        left join private.weekly_goal_days(p_space, v_user, v_shown) w on w.goal_id = g.id
       where g.space_id = p_space and g.owner_id = v_user
         and g.month in (date_trunc('month', v_shown)::date, date_trunc('month', v_shown + 6)::date)
         and (g.dropped_from is null or g.dropped_from > v_shown)
         and (g.month = date_trunc('month', v_shown + 6)::date
              or not exists (select 1 from public.goals k where k.kept_from = g.id and k.month = date_trunc('month', v_shown + 6)::date))), '[]'::jsonb),
    'review', case when v_saved.week is null then null
                   else jsonb_build_object('aims', v_saved.aims, 'reflection', v_saved.reflection, 'saved_at', v_saved.saved_at) end
  );
end;
$$;

-- Saves this week's review: aims for next week and one reflection. Returns the XP it gave (25 the
-- first time, 0 when edited).
create function public.save_weekly_review(p_space uuid, p_week date, p_aims jsonb, p_reflection text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_aims jsonb := coalesce(p_aims, '[]'::jsonb);
  v_week date;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not coalesce((select weekly_review from public.space_settings where space_id = p_space), false) then
    raise exception 'weekly_review_off' using errcode = 'P0001';
  end if;
  v_week := private.weekly_review_week(p_space, v_user);
  if v_week is null or v_week <> p_week then raise exception 'not_open' using errcode = 'P0001'; end if;
  -- Aims: 1 to 7 days, for her own goals of that week, at most one each.
  if jsonb_typeof(v_aims) <> 'array' or jsonb_array_length(v_aims) > 20
     or exists (select 1 from jsonb_array_elements(v_aims) a
                 where jsonb_typeof(a -> 'days') is distinct from 'number'
                    or (a ->> 'days')::numeric not in (1, 2, 3, 4, 5, 6, 7)
                    or not exists (select 1 from public.goals g where g.id::text = a ->> 'goal_id' and g.space_id = p_space and g.owner_id = v_user
                                     and g.month in (date_trunc('month', v_week)::date, date_trunc('month', v_week + 6)::date)))
     or (select count(distinct a ->> 'goal_id') from jsonb_array_elements(v_aims) a) <> jsonb_array_length(v_aims) then
    raise exception 'bad_aim' using errcode = 'P0001';
  end if;
  insert into public.weekly_reviews (space_id, user_id, week, aims, reflection, saved_at)
  values (p_space, v_user, v_week,
          (select coalesce(jsonb_agg(jsonb_build_object('goal_id', a ->> 'goal_id', 'days', (a ->> 'days')::int)), '[]') from jsonb_array_elements(v_aims) a),
          nullif(left(btrim(p_reflection), 500), ''), private.rules_now())
  on conflict (space_id, user_id, week) do update
    set aims = excluded.aims, reflection = excluded.reflection, saved_at = excluded.saved_at;
  return private.award_xp(p_space, v_user, 'weekly_review', 'weekly-review:' || v_week, private.member_date(p_space, v_user));
end;
$$;

revoke execute on function public.weekly_review(uuid), public.save_weekly_review(uuid, date, jsonb, text) from public, anon;
grant execute on function public.weekly_review(uuid), public.save_weekly_review(uuid, date, jsonb, text) to authenticated;
revoke execute on function private.weekly_review_week(uuid, uuid), private.weekly_goal_days(uuid, uuid, date) from public, anon, authenticated;

-- The reminder: 8pm on Sunday, member's time, once, only if this week's review isn't saved.
create function private.queue_weekly_review_reminder(p_space uuid, p_user uuid, p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_local timestamp := p_now at time zone private.member_time_zone(p_space, p_user);
  v_week date := v_local::date - 6;
begin
  if not coalesce((select weekly_review from public.space_settings where space_id = p_space), false) then return 0; end if;
  if extract(isodow from v_local) <> 7 or v_local::time < time '20:00' or v_local::time >= time '21:00' then return 0; end if;
  if exists (select 1 from public.weekly_reviews where space_id = p_space and user_id = p_user and week = v_week) then return 0; end if;
  if not exists (select 1 from public.goals g where g.space_id = p_space and g.owner_id = p_user
                   and g.month in (date_trunc('month', v_week)::date, date_trunc('month', v_local::date)::date)) then return 0; end if;
  perform private.queue_notification(p_space, p_user, 'nudge', 'Your weekly review',
    'Two minutes on your week, and your aims for next week.', '/goals/week', 'weekly-review:' || v_week);
  return 1;
end;
$$;
revoke execute on function private.queue_weekly_review_reminder(uuid, uuid, timestamptz) from public, anon, authenticated;

-- The notification job (every member, in their own time) sends it.
do $$
declare
  v_old text := pg_get_functiondef('private.queue_due_notifications()'::regprocedure);
  v_new text := replace(v_old, E'  end loop;\n  return v_queued;',
    E'    -- G-WR: the weekly review reminder, Sunday at 8pm.\n    v_queued := v_queued + private.queue_weekly_review_reminder(m.space_id, m.user_id, v_now);\n  end loop;\n  return v_queued;');
begin
  if v_new = v_old then raise exception 'queue_due_notifications has changed: add the weekly review reminder to it by hand'; end if;
  execute v_new;
end $$;

-- Download my data.
do $$
declare
  v_old text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  v_new text := replace(v_old, '(''month_reviews'',         ''user_id = $1''),',
    '(''month_reviews'',         ''user_id = $1''),' || chr(10) || '      (''weekly_reviews'',        ''user_id = $1''),   -- G-WR');
begin
  if v_new = v_old then raise exception 'export_my_data has changed: add weekly_reviews to it by hand'; end if;
  execute v_new;
end $$;

-- The month review: "n of m weekly reviews done" (weeks ending in the month) and her answers, when on.
create or replace function public.month_recap(p_space uuid, p_month date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_month date := date_trunc('month', p_month)::date;
  v_last date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'month', v_month,
    'ready', exists (select 1 from public.day_results r where r.space_id = p_space and r.user_id = v_user and r.day = v_last)
             or private.rules_now() >= private.lock_at(p_space, v_user, v_last) + interval '1 hour',
    'days_on_track', (select count(*) from public.day_results r where r.space_id = p_space and r.user_id = v_user
                       and r.day between v_month and v_last and r.status in ('met', 'perfect')),
    'days_counted', (select count(*) from public.day_results r where r.space_id = p_space and r.user_id = v_user
                      and r.day between v_month and v_last and r.status in ('met', 'perfect', 'missed')),
    'perfect_days', (select count(*) from public.day_results r where r.space_id = p_space and r.user_id = v_user
                      and r.day between v_month and v_last and r.status = 'perfect'),
    'goals', coalesce((
      select jsonb_agg(jsonb_build_object('id', g.id, 'title', g.title, 'pillar', g.pillar, 'target', g.target_value,
                                          'unit', g.target_unit, 'progress', coalesce(p.ticks, 0),
                                          'pct', least(100, floor(coalesce(p.ticks, 0) * 100.0 / g.target_value))::int,
                                          'hit', coalesce(p.ticks, 0) * 100 >= 80 * g.target_value)
                       order by g.position)
        from public.goals g
        left join public.my_goal_progress(p_space, v_month) p on p.goal_id = g.id
       where g.space_id = p_space and g.owner_id = v_user and g.month = v_month
         and (g.dropped_from is null or g.dropped_from > v_month)), '[]'::jsonb),
    'review', (select jsonb_build_object('worked', r.worked, 'fell_short', r.fell_short, 'change', r.change, 'saved_at', r.saved_at)
                 from public.month_reviews r where r.space_id = p_space and r.user_id = v_user and r.month = v_month),
    -- G-WR (Muheez, 3 B): the weekly reviews of the weeks that ended in this month. Null when off.
    'weekly', case when coalesce((select weekly_review from public.space_settings where space_id = p_space), false) then (
      select jsonb_build_object(
               'of', count(*),
               'done', count(w.week),
               'answers', coalesce(jsonb_agg(jsonb_build_object('week', w.week, 'reflection', w.reflection) order by w.week)
                                     filter (where w.week is not null and w.reflection is not null), '[]'::jsonb))
        from generate_series(v_month, v_last, interval '1 day') s(day)
        left join public.weekly_reviews w on w.space_id = p_space and w.user_id = v_user and w.week = s.day::date - 6
       where extract(isodow from s.day) = 7) end
  );
end;
$$;
