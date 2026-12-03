-- D-02: Today (07 App Spec C1, C2; canvas "Today (chosen)").
--
-- my_day(space) is the Today screen's one read (01 Engineering Design 6, "one bootstrap call"):
-- the member's open day and its actions with their ticks, the lock time, the Space's standard,
-- coins, XP and streak, this week so far, yesterday's result, the Buddy Family's progress today
-- (only members who consented, DEC-15) and whether a month needs planning. Ticks are written by
-- set_task_done (D-03).
--
-- "The open day" is the member's date in their own time zone (DEC-19), except that with a lock
-- after midnight the day before stays open until its lock.

create function public.my_day(p_space uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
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

  select coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'title', t.title, 'anchor', t.anchor, 'at_time', to_char(t.at_time, 'HH24:MI'),
           'must', t.must, 'goal_id', t.goal_id, 'pillar', g.pillar, 'done', coalesce(d.done, false))
           order by t.title), '[]'::jsonb)
    into v_tasks
    from private.tasks_on(p_space, v_user, v_day) t
    join public.goals g on g.id = t.goal_id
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
                      'pct', case when fm.user_id = v_user or private.family_can_see(fm.user_id) then (
                               select case when count(*) = 0 then null
                                           else floor(count(*) filter (where d.done) * 100.0 / count(*))::int end
                                 from private.tasks_on(p_space, fm.user_id, v_day) t
                                 left join public.task_days d on d.task_id = t.id and d.day = v_day)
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
    'result', (select jsonb_build_object('status', r.status, 'pct', r.pct) from public.day_results r
                where r.space_id = p_space and r.user_id = v_user and r.day = v_day),
    'yesterday', (select jsonb_build_object('status', r.status, 'pct', r.pct) from public.day_results r
                   where r.space_id = p_space and r.user_id = v_user and r.day = v_day - 1),
    'stats', v_stats,
    -- This week (Monday to the open day): days on track so far.
    'week', (select jsonb_build_object('on_track', count(*) filter (where r.status in ('met', 'perfect')),
                                       'closed', count(*))
               from public.day_results r
              where r.space_id = p_space and r.user_id = v_user
                and r.day >= v_day - (extract(isodow from v_day)::int - 1) and r.day < v_day),
    'family', v_family,
    'has_goals', exists (select 1 from public.goals where space_id = p_space and owner_id = v_user
                          and month = date_trunc('month', v_day)::date and dropped_from is null),
    -- The month-end window is open and next month has no goals yet (C7): plan it.
    'plan_month', case when private.goal_window_open(v_next, v_user)
                         and not exists (select 1 from public.goals where space_id = p_space and owner_id = v_user and month = v_next)
                       then v_next end
  );
end;
$$;

revoke execute on function public.my_day(uuid) from public, anon;
grant execute on function public.my_day(uuid) to authenticated;
