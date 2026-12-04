-- G-07, C16. Course commitments are separate from Today, penalties and rewards.
create table public.learn_courses (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null,
  user_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  provider text not null default '' check (char_length(provider) <= 120),
  starts_on date not null check (isfinite(starts_on)),
  created_at timestamptz not null default now(),
  unique (id, space_id, user_id),
  foreign key (space_id, user_id) references public.memberships (space_id, user_id) on delete cascade
);

create table public.learn_schedules (
  course_id uuid not null,
  space_id uuid not null,
  user_id uuid not null,
  effective_on date not null check (isfinite(effective_on)),
  weekdays integer[] not null,
  frequency integer not null check (frequency between 1 and 7),
  target_minutes integer not null check (target_minutes between 1 and 1440),
  due_time time not null check (due_time < time '24:00'),
  primary key (course_id, effective_on),
  foreign key (course_id, space_id, user_id) references public.learn_courses (id, space_id, user_id) on delete cascade
);

create table public.learn_lessons (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null,
  space_id uuid not null,
  user_id uuid not null,
  position integer not null check (position between 1 and 200),
  title text not null check (char_length(btrim(title)) between 1 and 120),
  study_on date not null check (isfinite(study_on)),
  completed_at timestamptz,
  unique (course_id, position),
  foreign key (course_id, space_id, user_id) references public.learn_courses (id, space_id, user_id) on delete cascade
);

create table public.learn_study_days (
  course_id uuid not null,
  space_id uuid not null,
  user_id uuid not null,
  study_on date not null check (isfinite(study_on)),
  minutes integer not null check (minutes between 0 and 1440),
  primary key (course_id, study_on),
  foreign key (course_id, space_id, user_id) references public.learn_courses (id, space_id, user_id) on delete cascade
);

create table public.learn_breaks (
  course_id uuid not null,
  space_id uuid not null,
  user_id uuid not null,
  starts_on date not null,
  ends_on date not null,
  check (isfinite(starts_on) and isfinite(ends_on) and ends_on >= starts_on),
  primary key (course_id, starts_on, ends_on),
  foreign key (course_id, space_id, user_id) references public.learn_courses (id, space_id, user_id) on delete cascade
);

create table public.learn_milestones (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null,
  space_id uuid not null,
  user_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 120),
  due_on date not null check (isfinite(due_on)),
  foreign key (course_id, space_id, user_id) references public.learn_courses (id, space_id, user_id) on delete cascade
);

create index learn_courses_member_idx on public.learn_courses (space_id, user_id, created_at);
create index learn_milestones_due_idx on public.learn_milestones (due_on);

-- Per-course details are private to the member and cease to be accessible when the module is disabled.
create function private.can_use_learn(p_space uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_member(p_space) and exists (
    select 1 from public.space_settings s where s.space_id = p_space and s.module_courses
  )
$$;
revoke execute on function private.can_use_learn(uuid) from public, anon;
grant execute on function private.can_use_learn(uuid) to authenticated;

do $$
declare t text;
begin
  foreach t in array array['learn_courses', 'learn_schedules', 'learn_lessons', 'learn_study_days', 'learn_breaks', 'learn_milestones'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format(
      'create policy own_course_select on public.%I for select to authenticated using
       (user_id = (select private.current_user_id()) and private.can_use_learn(space_id))', t
    );
  end loop;
end $$;

create function private.require_own_course(p_course uuid)
returns public.learn_courses language plpgsql stable security definer set search_path = '' as $$
declare c public.learn_courses;
begin
  select * into c from public.learn_courses
    where id = p_course and user_id = private.current_user_id() and private.can_use_learn(space_id);
  if not found then raise exception 'course_not_available' using errcode = '42501'; end if;
  return c;
end;
$$;

create function private.save_learn_schedule(
  c public.learn_courses, p_frequency integer, p_weekdays integer[], p_target_minutes integer, p_due_time time
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_today date := (private.rules_now() at time zone private.member_time_zone(c.space_id, c.user_id))::date;
begin
  if p_frequency is null or p_frequency not between 1 and 7
     or array_ndims(p_weekdays) is distinct from 1
     or cardinality(p_weekdays) is distinct from p_frequency
     or (select count(distinct d) from unnest(p_weekdays) d where d between 1 and 7) <> p_frequency then
    raise exception 'choose_matching_study_days' using errcode = '22023';
  end if;
  insert into public.learn_schedules (course_id, space_id, user_id, effective_on, frequency, weekdays, target_minutes, due_time)
  values (c.id, c.space_id, c.user_id,
    case when exists (select 1 from public.learn_schedules where course_id = c.id)
      then v_today else least(c.starts_on, v_today) end,
    p_frequency, p_weekdays, p_target_minutes, p_due_time)
  on conflict (course_id, effective_on) do update
    set frequency = excluded.frequency, weekdays = excluded.weekdays,
        target_minutes = excluded.target_minutes, due_time = excluded.due_time;
end;
$$;

create function public.create_learn_course(
  p_space uuid, p_title text, p_provider text, p_starts_on date,
  p_frequency integer, p_weekdays integer[], p_target_minutes integer, p_due_time time, p_lessons jsonb
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c public.learn_courses;
begin
  if not private.can_use_learn(p_space) then raise exception 'course_not_available' using errcode = '42501'; end if;
  if jsonb_typeof(p_lessons) is distinct from 'array' then
    raise exception 'add_course_lessons' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lessons) not between 1 and 200 or exists (
    select 1 from jsonb_array_elements(p_lessons) lesson
    where (lesson->>'study_on')::date < p_starts_on
  ) then raise exception 'invalid_course_lessons' using errcode = '22023'; end if;

  insert into public.learn_courses (space_id, user_id, title, provider, starts_on)
  values (p_space, private.current_user_id(), btrim(p_title), btrim(coalesce(p_provider, '')), p_starts_on)
  returning * into c;
  perform private.save_learn_schedule(c, p_frequency, p_weekdays, p_target_minutes, p_due_time);
  insert into public.learn_lessons (course_id, space_id, user_id, position, title, study_on)
  select c.id, c.space_id, c.user_id, l.position, btrim(l.lesson->>'title'), (l.lesson->>'study_on')::date
  from jsonb_array_elements(p_lessons) with ordinality l(lesson, position);
  return c.id;
end;
$$;

create function public.set_learn_schedule(
  p_course uuid, p_frequency integer, p_weekdays integer[], p_target_minutes integer, p_due_time time
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.save_learn_schedule(private.require_own_course(p_course), p_frequency, p_weekdays, p_target_minutes, p_due_time);
end;
$$;

create function public.set_learn_lesson(p_course uuid, p_lesson uuid, p_done boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.learn_courses := private.require_own_course(p_course);
begin
  update public.learn_lessons
     set completed_at = case when p_done then coalesce(completed_at, private.rules_now()) end
   where course_id = c.id and id = p_lesson;
  if not found then raise exception 'lesson_not_available' using errcode = '42501'; end if;
end;
$$;

create function public.log_learn_study(p_course uuid, p_day date, p_minutes integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  c public.learn_courses := private.require_own_course(p_course);
  v_today date := (private.rules_now() at time zone private.member_time_zone(c.space_id, c.user_id))::date;
begin
  if p_day is null or p_day not between greatest(c.starts_on, v_today - 7) and v_today then
    raise exception 'study_date_outside_window' using errcode = '22023';
  end if;
  insert into public.learn_study_days (course_id, space_id, user_id, study_on, minutes)
  values (c.id, c.space_id, c.user_id, p_day, p_minutes)
  on conflict (course_id, study_on) do update set minutes = excluded.minutes;
end;
$$;

create function public.add_learn_break(p_course uuid, p_starts_on date, p_ends_on date)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.learn_courses := private.require_own_course(p_course);
begin
  if p_starts_on < (private.rules_now() at time zone private.member_time_zone(c.space_id, c.user_id))::date then
    raise exception 'break_date_passed' using errcode = '22023';
  end if;
  insert into public.learn_breaks (course_id, space_id, user_id, starts_on, ends_on)
  values (c.id, c.space_id, c.user_id, p_starts_on, p_ends_on) on conflict do nothing;
end;
$$;

create function public.add_learn_milestone(p_course uuid, p_title text, p_due_on date)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.learn_courses := private.require_own_course(p_course);
begin
  if p_due_on <= (private.rules_now() at time zone private.member_time_zone(c.space_id, c.user_id))::date then
    raise exception 'milestone_date_passed' using errcode = '22023';
  end if;
  insert into public.learn_milestones (course_id, space_id, user_id, title, due_on)
  values (c.id, c.space_id, c.user_id, btrim(p_title), p_due_on);
end;
$$;

-- The latest effective version for each date preserves historical commitments when the rhythm changes.
create function public.learn_plan(p_course uuid)
returns table (day date, target_minutes integer, minutes integer, status text)
language plpgsql stable security definer set search_path = '' as $$
declare
  c public.learn_courses := private.require_own_course(p_course);
  v_now timestamptz := private.rules_now();
  v_tz text := private.member_time_zone(c.space_id, c.user_id);
  v_today date := (v_now at time zone v_tz)::date;
begin
  return query
  with dates as (
    select (v_today + n) as d from generate_series(-7, 21) n
    where v_today + n >= c.starts_on
  ), plan as (
    select d, s.target_minutes as target, coalesce(l.minutes, 0) as logged,
           coalesce(extract(isodow from d)::integer = any(s.weekdays), false) as scheduled,
           (d + s.due_time) at time zone v_tz as due_at,
           exists (select 1 from public.leave_days ld
                   where ld.space_id = c.space_id and ld.user_id = c.user_id and ld.day = d)
           or exists (select 1 from public.learn_breaks b
                      where b.course_id = c.id and d between b.starts_on and b.ends_on) as excused
    from dates
    left join lateral (
      select ls.weekdays, ls.target_minutes, ls.due_time from public.learn_schedules ls
      where ls.course_id = c.id and ls.effective_on <= d order by ls.effective_on desc limit 1
    ) s on true
    left join public.learn_study_days l on l.course_id = c.id and l.study_on = d
  )
  select d, case when scheduled then target else 0 end, logged,
    case when not scheduled then 'voluntary'
         when excused then 'excused'
         when logged * 100 >= target * 80 then 'met'
         when v_now >= due_at then 'below_standard'
         else 'planned' end
  from plan where scheduled or logged > 0 order by d;
end;
$$;

-- The existing outbox applies push preferences, quiet hours and deduplication.
create function private.queue_learn_milestones()
returns void language plpgsql security definer set search_path = '' as $$
declare m record;
begin
  for m in
    select lm.* from public.learn_milestones lm
    join public.space_settings s on s.space_id = lm.space_id and s.module_courses
    join public.memberships ms on ms.space_id = lm.space_id and ms.user_id = lm.user_id and ms.status = 'active'
    where lm.due_on between (private.rules_now() at time zone 'UTC')::date - 1
                        and (private.rules_now() at time zone 'UTC')::date + 2
      and lm.due_on = (private.rules_now() at time zone private.member_time_zone(lm.space_id, lm.user_id))::date + 1
  loop
    perform private.queue_notification(m.space_id, m.user_id, 'system', 'Course milestone tomorrow',
      m.title, '/grow/learn/' || m.course_id, 'learn-milestone:' || m.id);
  end loop;
end;
$$;

revoke execute on function private.require_own_course(uuid),
  private.save_learn_schedule(public.learn_courses, integer, integer[], integer, time),
  private.queue_learn_milestones() from public, anon, authenticated;
revoke execute on function public.create_learn_course(uuid, text, text, date, integer, integer[], integer, time, jsonb),
  public.set_learn_schedule(uuid, integer, integer[], integer, time), public.set_learn_lesson(uuid, uuid, boolean),
  public.log_learn_study(uuid, date, integer), public.add_learn_break(uuid, date, date),
  public.add_learn_milestone(uuid, text, date), public.learn_plan(uuid) from public, anon;
grant execute on function public.create_learn_course(uuid, text, text, date, integer, integer[], integer, time, jsonb),
  public.set_learn_schedule(uuid, integer, integer[], integer, time), public.set_learn_lesson(uuid, uuid, boolean),
  public.log_learn_study(uuid, date, integer), public.add_learn_break(uuid, date, date),
  public.add_learn_milestone(uuid, text, date), public.learn_plan(uuid) to authenticated;

select cron.schedule('queue-learn-milestones', '12 * * * *', 'select private.queue_learn_milestones();');

create function public.learn_today(p_space uuid)
returns date language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.can_use_learn(p_space) then raise exception 'course_not_available' using errcode = '42501'; end if;
  return (private.rules_now() at time zone private.member_time_zone(p_space, private.current_user_id()))::date;
end;
$$;
revoke execute on function public.learn_today(uuid) from public, anon;
grant execute on function public.learn_today(uuid) to authenticated;
