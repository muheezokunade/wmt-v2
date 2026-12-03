-- D-14: built-in salah (Dec-36, Dec-38; 07 App Spec C1, C3).
--
-- Every member of a Space with salah_built_in (WMT: on) gets Fajr, Dhuhr, Asr, Maghrib and Isha to
-- tick every day without setting anything up. They are ordinary actions to the day engine (they
-- count toward the day like any other; none is MUST unless the member marks it), but they belong
-- to no monthly goal: tasks.goal_id is null and tasks.builtin names the prayer. So Goals, Plan the
-- month and the goal counts are unchanged. Today places them at the real prayer times (G-17).
-- They start the day after they are created (Dec-37: new actions start tomorrow).
--
-- Dec-38 (sisters on days they don't pray) is in the app only: the "Excused days" switch lives on
-- the phone and changes only the labels; a tick is a tick, and nothing about it is stored here.
--
-- Also (reviewer, #27): queue_due_notifications skips paused days (D-06), like leave and free days.

alter table public.space_settings add column salah_built_in boolean not null default false;
grant update (salah_built_in) on public.space_settings to authenticated;
update public.space_settings s set salah_built_in = true
  from public.spaces sp where sp.id = s.space_id and sp.slug = 'wmt';

alter table public.tasks alter column goal_id drop not null;
alter table public.tasks
  add column builtin text check (builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha')),
  add constraint tasks_goal_or_builtin check ((goal_id is null) = (builtin is not null));
-- One open version of each prayer per member.
create unique index tasks_builtin_open on public.tasks (space_id, owner_id, builtin) where builtin is not null and effective_to is null;

-- The day's actions: goal actions of that month, and the built-in prayers while the Space has them.
create or replace function private.tasks_on(p_space uuid, p_user uuid, p_day date)
returns setof public.tasks
language sql
stable
security definer
set search_path = ''
as $$
  select t.*
    from public.tasks t
    left join public.goals g on g.id = t.goal_id
   where t.space_id = p_space and t.owner_id = p_user
     and (case when t.builtin is not null
               then coalesce((select s.salah_built_in from public.space_settings s where s.space_id = p_space), false)
               else g.month = date_trunc('month', p_day)::date and (g.dropped_from is null or p_day < g.dropped_from)
          end)
     and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
     and case t.schedule
           when 'daily' then true
           when 'weekdays' then extract(isodow from p_day) between 1 and 5
           else extract(dow from p_day)::smallint = any (t.days)
         end
$$;

-- Gives a member the five prayers (from tomorrow, their time) if the Space has them and they don't yet.
create function private.ensure_built_in_salah(p_space uuid, p_user uuid)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not coalesce((select salah_built_in from public.space_settings where space_id = p_space), false) then return 0; end if;
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active') then return 0; end if;
  insert into public.tasks (space_id, owner_id, goal_id, builtin, title, schedule, anchor, must, effective_from)
  select p_space, p_user, null, b.key, b.title, 'daily', b.anchor::public.time_anchor, false, private.member_date(p_space, p_user) + 1
    from (values ('fajr', 'Fajr', 'after_fajr'), ('dhuhr', 'Dhuhr', 'after_zuhr'), ('asr', 'Asr', 'after_asr'),
                 ('maghrib', 'Maghrib', 'after_maghrib'), ('isha', 'Isha', 'after_isha')) as b (key, title, anchor)
   where not exists (select 1 from public.tasks t where t.space_id = p_space and t.owner_id = p_user
                        and t.builtin = b.key and t.effective_to is null);
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

-- New members get them when they join; everyone does when an owner turns the setting on.
create function private.salah_for_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'active' then perform private.ensure_built_in_salah(new.space_id, new.user_id); end if;
  return new;
end;
$$;
create trigger memberships_built_in_salah after insert or update of status on public.memberships
  for each row execute function private.salah_for_member();

create function private.salah_for_space()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.salah_built_in and not old.salah_built_in then
    perform private.ensure_built_in_salah(new.space_id, m.user_id)
       from public.memberships m where m.space_id = new.space_id and m.status = 'active';
  end if;
  return new;
end;
$$;
create trigger space_settings_built_in_salah after update of salah_built_in on public.space_settings
  for each row execute function private.salah_for_space();

-- Everyone already in a Space that has them.
select private.ensure_built_in_salah(m.space_id, m.user_id)
  from public.memberships m
  join public.space_settings s on s.space_id = m.space_id and s.salah_built_in
 where m.status = 'active';

-- A member marks a prayer MUST (or not), from tomorrow: the current version ends today and a new
-- one starts tomorrow, like any action change (Dec-37). A version that hasn't started is changed.
create function public.set_salah_must(p_space uuid, p_prayer text, p_must boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_task public.tasks;
  v_today date;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into v_task from public.tasks
   where space_id = p_space and owner_id = v_user and builtin = p_prayer and effective_to is null;
  if v_task.id is null then raise exception 'not_found' using errcode = 'P0001'; end if;
  if v_task.must = p_must then return; end if;
  v_today := private.member_date(p_space, v_user);
  if v_task.effective_from > v_today then
    update public.tasks set must = p_must where id = v_task.id;
  else
    update public.tasks set effective_to = v_today where id = v_task.id;
    insert into public.tasks (space_id, owner_id, goal_id, series_id, builtin, title, schedule, anchor, must, effective_from)
    values (p_space, v_user, null, v_task.series_id, v_task.builtin, v_task.title, 'daily', v_task.anchor, p_must, v_today + 1);
  end if;
end;
$$;

revoke execute on function private.ensure_built_in_salah(uuid, uuid), private.salah_for_member(), private.salah_for_space()
  from public, anon, authenticated;
revoke execute on function public.set_salah_must(uuid, text, boolean) from public, anon;
grant execute on function public.set_salah_must(uuid, text, boolean) to authenticated;

-- Today's one read: the built-in prayers have no goal (pillar Faith) and say which prayer they are.
create or replace function public.my_day(p_space uuid)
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
           'must', t.must, 'goal_id', t.goal_id, 'pillar', coalesce(g.pillar, 'faith'), 'builtin', t.builtin,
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
                       then v_next end,
    -- D-06: a day that doesn't count (free, paused or leave), and comeback mode's focus actions.
    'day_off', case
      when exists (select 1 from public.free_days where space_id = p_space and day = v_day) then 'free'
      when exists (select 1 from public.pauses where space_id = p_space and user_id = v_user and cancelled_at is null
                    and v_day between start_day and end_day) then 'paused'
      when exists (select 1 from public.leave_days where space_id = p_space and user_id = v_user and day = v_day and status = 'booked') then 'leave'
    end,
    'focus', (select to_jsonb(c.task_ids) from public.comeback_plans c
               where c.space_id = p_space and c.user_id = v_user and v_day between c.start_day and c.end_day
               order by c.created_at desc limit 1)
  );
end;
$$;

-- Notifications: no reminders on a paused day.
create or replace function private.queue_due_notifications()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := private.rules_now();
  m record;
  v_tz text;
  v_local timestamp;
  v_day date;
  v_lock timestamptz;
  v_total integer;
  v_done integer;
  v_standard integer;
  v_item record;
  v_before integer;
  v_queued integer := 0;
  v_first text;
  v_need integer;
begin
  for m in
    select ms.space_id, ms.user_id from public.memberships ms
      join public.spaces sp on sp.id = ms.space_id and sp.status = 'active'
     where ms.status = 'active'
  loop
    v_tz := private.member_time_zone(m.space_id, m.user_id);
    v_local := v_now at time zone v_tz;
    v_day := v_local::date;
    if v_now < private.lock_at(m.space_id, m.user_id, v_day - 1) then v_day := v_day - 1; end if;
    v_lock := private.lock_at(m.space_id, m.user_id, v_day);
    v_standard := coalesce((select daily_standard_pct from public.space_settings where space_id = m.space_id), 80);
    select count(*), count(*) filter (where d.done) into v_total, v_done
      from private.tasks_on(m.space_id, m.user_id, v_day) t
      left join public.task_days d on d.task_id = t.id and d.day = v_day;
    v_need := greatest(1, ceil(v_standard * v_total / 100.0)::int - v_done);

    if v_total > 0 and v_now < v_lock and not exists (select 1 from public.free_days where space_id = m.space_id and day = v_day)
       and not exists (select 1 from public.leave_days where space_id = m.space_id and user_id = m.user_id and day = v_day and status = 'booked')
       -- D-14 (reviewer, #27): a paused day (D-06) gets no reminders either.
       and not exists (select 1 from public.pauses where space_id = m.space_id and user_id = m.user_id and cancelled_at is null
                        and v_day between start_day and end_day) then
      -- Morning plan: 5:30 to 9am. Wording from the 03 Copy Deck (Notifications).
      if v_local::time >= time '05:30' and v_local::time < time '09:00' then
        select t.title into v_first from private.tasks_on(m.space_id, m.user_id, v_day) t
         order by coalesce(t.at_time, case t.anchor when 'after_fajr' then time '05:40' when 'morning' then time '07:00'
                                         when 'after_zuhr' then time '13:15' when 'after_asr' then time '16:30'
                                         when 'after_maghrib' then time '18:45' when 'after_isha' then time '20:15'
                                         when 'evening' then time '21:00' else time '14:00' end), t.title
         limit 1;
        perform private.queue_notification(m.space_id, m.user_id, 'morning', 'Your day is ready',
          left(format('%s action%s today. First up: %s.', v_total, case when v_total = 1 then '' else 's' end, v_first), 200),
          '/today', 'morning:' || v_day);
        v_queued := v_queued + 1;
      end if;
      -- 8pm nudge if under 50%: 8pm to 9pm.
      if v_local::time >= time '20:00' and v_local::time < time '21:00' and v_done * 100 < 50 * v_total then
        perform private.queue_notification(m.space_id, m.user_id, 'nudge', 'Still time today',
          format('%s action%s left. You need %s more for %s%%.', v_total - v_done, case when v_total - v_done = 1 then '' else 's' end,
                 v_need, v_standard), '/today', 'nudge:' || v_day);
        v_queued := v_queued + 1;
      end if;
      -- The lock warning: in the last hour, if under the standard. Urgent.
      if v_now >= v_lock - interval '1 hour' and v_done * 100 < v_standard * v_total then
        perform private.queue_notification(m.space_id, m.user_id, 'last_call', 'One hour to the lock',
          format('%s more and today counts.', v_need), '/today', 'lastcall:' || v_day, true);
        v_queued := v_queued + 1;
      end if;
    end if;

    -- Missed-day deadlines (C5): urgent.
    if to_regclass('public.miss_items') is not null then
      for v_item in
        execute 'select i.id, i.kind::text as kind, i.due_at, p.first_name as member_name from public.miss_items i
                  join public.profiles p on p.id = i.member_id
                  where i.space_id = $1 and i.owner_id = $2 and i.status = ''open'' and i.due_at > $3' using m.space_id, m.user_id, v_now
      loop
        v_before := case when v_item.kind = 'donation' then 6 when v_item.due_at - v_now <= interval '1 hour' then 1 else 2 end;
        if v_item.due_at - v_now <= make_interval(hours => v_before) then
          perform private.queue_notification(m.space_id, m.user_id, 'deadline',
            left(case v_item.kind when 'donation' then 'Donation proof due soon'
                                  when 'buddy_note' then coalesce(v_item.member_name, 'Your buddy') || ' needs you'
                                  else 'Your reflection is due' end, 80),
            case v_item.kind
              when 'donation' then 'Upload the proof by ' || to_char(v_item.due_at at time zone v_tz, 'FMHH12am Dy') || ', or ticking pauses.'
              when 'buddy_note' then 'Send them a 2-minute voice note by ' || to_char(v_item.due_at at time zone v_tz, 'FMHH12am') || '.'
              else '5 minutes on yesterday. Due ' || to_char(v_item.due_at at time zone v_tz, 'FMHH12am') || '.' end,
            '/today/item/' || v_item.id, 'item:' || v_item.id || ':' || v_before || 'h', true);
          v_queued := v_queued + 1;
        end if;
      end loop;
    end if;
  end loop;
  return v_queued;
end;
$$;
