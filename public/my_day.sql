-- public.my_day(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20261210090000_today.sql
--   20261216090000_grace.sql
--   20261221090000_built_in_salah.sql
--   20270128094000_jumuah_taraweeh.sql
--   20270221125000_a02_family_space.sql
--   20270221880000_family_pct.sql
--   20270221890000_excused_periods.sql
--   20270221950000_miss_reason.sql
--   20270222167000_rules_first.sql
--   20270222170000_family_must_left.sql
--   20270222420000_goals_carry_on.sql
--   20270222890000_first_day.sql
--   20270222898000_first_prayers.sql
--   20270222920000_solo.sql
--   20270222997500_prayers_apart.sql

CREATE OR REPLACE FUNCTION public.my_day(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  v_now timestamptz := private.rules_now();
  v_tz text;
  v_day date;
  v_lock timestamptz;
  v_standard integer;
  v_next date;
  v_tasks jsonb;
  v_stats jsonb;
  v_family jsonb;
  v_prayers jsonb;   -- PRAYERS-APART
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;

  v_tz := private.member_time_zone(p_space, v_user);
  v_day := (v_now at time zone v_tz)::date;
  if v_now < private.lock_at(p_space, v_user, v_day - 1) then
    v_day := v_day - 1;
  end if;
  v_lock := private.lock_at(p_space, v_user, v_day);
  v_standard := coalesce((select daily_standard_pct from public.space_settings where space_id = p_space), 80);
  v_next := (date_trunc('month', v_day) + interval '1 month')::date;
  v_prayers := private.prayers_apart_block(p_space, v_user, v_day);   -- PRAYERS-APART

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'title', t.title, 'anchor', t.anchor, 'at_time', to_char(t.at_time, 'HH24:MI'),
           'must', t.must or (t.builtin is not null and coalesce((v_prayers ->> 'compulsory')::boolean, false)),   -- PRAYERS-APART
           'goal_id', t.goal_id, 'pillar', coalesce(g.pillar, 'faith'), 'builtin', t.builtin,
           'done', coalesce(d.done, false))
           order by t.title), '[]'::jsonb)
    into v_tasks
    from private.tasks_on(p_space, v_user, v_day) t
    left join public.goals g on g.id = t.goal_id
    left join public.task_days d on d.task_id = t.id and d.day = v_day;

  select jsonb_build_object('coins', coalesce(m.coins, 0), 'xp', coalesce(m.xp, 0),
                            'streak', coalesce(m.streak, 0), 'best_streak', coalesce(m.best_streak, 0))
    into v_stats
    from (select 1) one
    left join public.member_stats m on m.space_id = p_space and m.user_id = v_user;

  -- The member's current family: everyone in it, with today's progress where they may see it.
  select jsonb_build_object(
           'id', f.id, 'name', f.name,
           'members', coalesce((
             select jsonb_agg(jsonb_build_object(
                      'user_id', fm.user_id, 'first_name', p.first_name, 'me', fm.user_id = v_user,
                      'buddy', exists (select 1 from public.buddy_pairs bp
                                        where bp.family_id = f.id and bp.kind = 'buddy'
                                          and v_user in (bp.member_a, bp.member_b) and fm.user_id in (bp.member_a, bp.member_b)
                                          and fm.user_id <> v_user and bp.started_on <= v_day
                                          and (bp.ended_on is null or v_day < bp.ended_on)),
                      'must_left', case when fm.user_id <> v_user and private.family_sees_day(fm.user_id, p_space) then private.family_must_left(p_space, fm.user_id) end,
                      'pct', case when fm.user_id = v_user or private.family_sees_day(fm.user_id, p_space) then (
                               select case when count(*) = 0 then null
                                           else floor(count(*) filter (where d.done) * 100.0 / count(*))::int end
                                 from private.tasks_on(p_space, fm.user_id, v_day) t
                                 left join public.task_days d on d.task_id = t.id and d.day = v_day
                                where t.builtin is null or not private.prayers_apart_on(p_space, v_day))   -- PRAYERS-APART
                             end)
                      order by fm.user_id <> v_user, p.first_name)
               from public.buddy_family_members fm
               join public.profiles p on p.id = fm.user_id
              where fm.family_id = f.id and fm.joined_on <= v_day and (fm.left_on is null or fm.left_on > v_day)), '[]'::jsonb))
    into v_family
    from public.buddy_family_members me
    join public.buddy_families f on f.id = me.family_id
   where me.space_id = p_space and me.user_id = v_user
     and me.joined_on <= v_day and (me.left_on is null or me.left_on > v_day)
   limit 1;

  return jsonb_build_object(
    'day', v_day,
    'now', v_now,
    'lock_at', v_lock,
    'time_zone', v_tz,
    'standard_pct', v_standard,
    'tasks', v_tasks,
    -- MISS-REASON: why the close made it a missed day (null if it isn't one).
    'result', (select jsonb_build_object('status', r.status, 'pct', r.pct, 'reason', private.my_missed_reason(r)) from public.day_results r
                where r.space_id = p_space and r.user_id = v_user and r.day = v_day),
    'yesterday', (select jsonb_build_object('status', r.status, 'pct', r.pct) from public.day_results r
                   where r.space_id = p_space and r.user_id = v_user and r.day = v_day - 1),
    'stats', v_stats,
    -- This week (Monday to the open day): days on track so far.
    'week', (select jsonb_build_object('on_track', count(*) filter (where r.status in ('met', 'perfect')),
                                       'closed', count(*) filter (where r.status <> 'no_tasks'))   -- NEWCOMERS
               from public.day_results r
              where r.space_id = p_space and r.user_id = v_user
                and r.day >= v_day - (extract(isodow from v_day)::int - 1) and r.day < v_day),
    'family', v_family,
    -- SOLO: the buddy wherever they are, and whether she's solo (860000).
    'solo', coalesce((select m.solo_since is not null from public.memberships m where m.space_id = p_space and m.user_id = v_user), false),
    'buddy', private.buddy_card(p_space, v_user, true),
    'rules_first', not private.shows_on(p_space, v_user, v_day + 1),
    'first_day', private.first_counted_day(p_space, v_user),   -- NEWCOMERS
    'prayers_first', private.is_first_prayer_day(p_space, v_user, v_day),   -- FIRST-PRAYERS
    'prayers', v_prayers,   -- PRAYERS-APART
    -- EXCUSED-2: her excused period, and the actions it sets aside today.
    'excused', private.excused_state(v_user, v_day),
    'set_aside', private.set_aside_on(p_space, v_user, v_day),
    'has_goals', exists (select 1 from public.goals where space_id = p_space and owner_id = v_user
                          and month = date_trunc('month', v_day)::date and dropped_from is null),
    -- The month-end window is open and next month has no goals yet (C7): plan it.
    'plan_month', case when private.goal_window_open(v_next, v_user)
                         and not exists (select 1 from public.goals where space_id = p_space and owner_id = v_user and month = v_next)
                         and not exists (select 1 from private.month_plans mp where mp.space_id = p_space and mp.user_id = v_user
                                            and mp.month = v_next and mp.planned_at is not null)
                       then v_next
                       else (select mp.month from private.month_plans mp                       -- GOALS-CARRY
                              where mp.space_id = p_space and mp.user_id = v_user and mp.planned_at is null
                                and mp.month between v_day and v_next and private.goal_window_open(mp.month, v_user)) end,
    'plan_carried', exists (select 1 from private.month_plans mp where mp.space_id = p_space and mp.user_id = v_user
                              and mp.planned_at is null and mp.month between v_day and v_next
                              and private.goal_window_open(mp.month, v_user)),
    -- D-06: a day that doesn't count (free, paused or leave), and comeback mode's focus actions.
    'day_off', case
      when exists (select 1 from public.free_days where space_id = p_space and day = v_day) then 'free'
      when exists (select 1 from public.pauses where space_id = p_space and user_id = v_user and cancelled_at is null
                    and v_day between start_day and end_day) then 'paused'
      when exists (select 1 from public.leave_days where space_id = p_space and user_id = v_user and day = v_day and status = 'booked') then 'leave'
    end,
    'focus', (select to_jsonb(c.task_ids) from public.comeback_plans c
               where c.space_id = p_space and c.user_id = v_user and v_day between c.start_day and c.end_day
               order by c.created_at desc limit 1),
    -- D-19: Taraweeh on a Ramadan night. A bonus: on Today and the arc, never in the day's count.
    'bonus', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', t.id, 'title', t.title, 'anchor', t.anchor, 'at_time', null, 'must', false, 'goal_id', null,
                'pillar', 'faith', 'builtin', t.builtin, 'done', coalesce(d.done, false), 'bonus', true)), '[]'::jsonb)
                from private.bonus_on(p_space, v_user, v_day) t
                left join public.task_days d on d.task_id = t.id and d.day = v_day)
  );
end;
$function$;
