-- G-08 · C15 / Dec-12. These tables never tick actions, award rewards or create penalties.
create table public.quran_profiles (
  space_id uuid not null,
  user_id uuid not null,
  start_page integer not null default 1 check (start_page between 1 and 604),
  monthly_goal integer not null default 60 check (monthly_goal between 1 and 18604),
  focus text not null default '' check (char_length(focus) <= 120),
  unit text not null default 'ayat' check (char_length(btrim(unit)) between 1 and 30),
  target integer not null default 30 check (target between 1 and 10000),
  primary key (space_id, user_id),
  foreign key (space_id, user_id) references public.memberships (space_id, user_id) on delete cascade
);

create table public.quran_reading_days (
  space_id uuid not null,
  user_id uuid not null,
  day date not null,
  pages integer not null check (pages between 0 and 604),
  primary key (space_id, user_id, day),
  foreign key (space_id, user_id) references public.memberships (space_id, user_id) on delete cascade
);

create table public.quran_hifdh_logs (
  id uuid primary key,
  space_id uuid not null,
  user_id uuid not null,
  day date not null,
  portion text not null check (char_length(btrim(portion)) between 1 and 120),
  units integer not null check (units between 1 and 10000),
  unit text not null check (char_length(btrim(unit)) between 1 and 30),
  focus text not null default '' check (char_length(focus) <= 120),
  firmness integer not null check (firmness between 1 and 5),
  revises uuid,
  created_at timestamptz not null default now(),
  unique (id, space_id, user_id),
  foreign key (space_id, user_id) references public.memberships (space_id, user_id) on delete cascade,
  foreign key (revises, space_id, user_id) references public.quran_hifdh_logs (id, space_id, user_id) on delete cascade,
  check (revises is distinct from id)
);
create index quran_hifdh_member_day on public.quran_hifdh_logs (space_id, user_id, day desc);

create table public.quran_circles (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  goal text not null default '' check (char_length(goal) <= 160),
  unique (id, space_id),
  unique (space_id, name)
);

create table public.quran_circle_members (
  circle_id uuid not null,
  space_id uuid not null,
  user_id uuid not null,
  status text not null check (status in ('pending', 'active', 'declined', 'left')),
  role text not null default 'member' check (role in ('member', 'facilitator', 'deputy', 'checker')),
  joined_on date,
  goal_week date,
  primary key (circle_id, user_id),
  foreign key (circle_id, space_id) references public.quran_circles (id, space_id) on delete cascade,
  foreign key (space_id, user_id) references public.memberships (space_id, user_id) on delete cascade
);

create table public.quran_recitations (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null,
  space_id uuid not null,
  member_id uuid not null,
  checker_id uuid not null,
  portion text not null check (char_length(btrim(portion)) between 1 and 120),
  rating integer check (rating between 1 and 3),
  feedback text check (char_length(feedback) <= 500),
  created_at timestamptz not null default now(),
  checked_at timestamptz,
  revision_due_on date,
  foreign key (circle_id, space_id) references public.quran_circles (id, space_id) on delete cascade,
  foreign key (circle_id, member_id) references public.quran_circle_members (circle_id, user_id) on delete cascade,
  foreign key (circle_id, checker_id) references public.quran_circle_members (circle_id, user_id) on delete cascade,
  check (member_id <> checker_id)
);
create unique index quran_recitations_open on public.quran_recitations (circle_id, member_id, checker_id, portion) where checked_at is null;

create table public.quran_meetings (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null,
  space_id uuid not null,
  title text not null check (char_length(btrim(title)) between 1 and 100),
  starts_at timestamptz not null,
  unique (id, circle_id, space_id),
  foreign key (circle_id, space_id) references public.quran_circles (id, space_id) on delete cascade
);

create table public.quran_attendance (
  meeting_id uuid not null,
  circle_id uuid not null,
  space_id uuid not null,
  user_id uuid not null,
  primary key (meeting_id, user_id),
  foreign key (meeting_id, circle_id, space_id) references public.quran_meetings (id, circle_id, space_id) on delete cascade,
  foreign key (circle_id, user_id) references public.quran_circle_members (circle_id, user_id) on delete cascade
);

create table public.quran_peer_notes (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null,
  space_id uuid not null,
  sender_id uuid not null,
  recipient_id uuid not null,
  kind text not null check (kind in ('review', 'encouragement')),
  body text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now(),
  foreign key (circle_id, space_id) references public.quran_circles (id, space_id) on delete cascade,
  foreign key (circle_id, sender_id) references public.quran_circle_members (circle_id, user_id) on delete cascade,
  foreign key (circle_id, recipient_id) references public.quran_circle_members (circle_id, user_id) on delete cascade,
  check (sender_id <> recipient_id)
);

create function private.can_use_quran(p_space uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select private.is_member(p_space) and exists (
    select 1 from public.space_settings s where s.space_id = p_space and s.module_quran
  )
$$;

-- Active membership is required even when a user knows a circle or check ID.
create function private.quran_role(p_circle uuid)
returns text language sql stable security definer set search_path = '' as $$
  select role from public.quran_circle_members
  where circle_id = p_circle and user_id = private.current_user_id() and status = 'active'
    and private.can_use_quran(space_id)
$$;

do $$
declare t text;
begin
  foreach t in array array['quran_profiles','quran_reading_days','quran_hifdh_logs','quran_circles',
    'quran_circle_members','quran_recitations','quran_meetings','quran_attendance','quran_peer_notes']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
  foreach t in array array['quran_profiles','quran_reading_days','quran_hifdh_logs']
  loop
    execute format('create policy quran_personal on public.%I for select to authenticated using
      (user_id = (select private.current_user_id()) and private.can_use_quran(space_id))', t);
  end loop;
end $$;

create policy quran_discovery on public.quran_circles for select to authenticated
  using (private.can_use_quran(space_id));
create policy quran_member_status on public.quran_circle_members for select to authenticated using (
  private.can_use_quran(space_id) and (
    user_id = (select private.current_user_id())
    or private.quran_role(circle_id) in ('facilitator','deputy')
    or (status = 'active' and private.quran_role(circle_id) is not null)
  )
);
create policy quran_check_parties on public.quran_recitations for select to authenticated using (
  private.quran_role(circle_id) is not null and (select private.current_user_id()) in (member_id, checker_id)
);
create policy quran_meeting_members on public.quran_meetings for select to authenticated
  using (private.quran_role(circle_id) is not null);
create policy quran_attendance_member on public.quran_attendance for select to authenticated using (
  private.quran_role(circle_id) is not null and (
    user_id = (select private.current_user_id()) or private.quran_role(circle_id) in ('facilitator','deputy')
  )
);
create policy quran_note_parties on public.quran_peer_notes for select to authenticated using (
  private.quran_role(circle_id) is not null and (select private.current_user_id()) in (sender_id, recipient_id)
);

create function private.quran_day(p_space uuid, p_user uuid)
returns date language sql stable security definer set search_path = '' as $$
  select (private.rules_now() at time zone private.member_time_zone(p_space, p_user))::date
$$;

create function public.save_quran_profile(p_space uuid, p_start_page integer, p_goal integer, p_focus text, p_unit text, p_target integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  insert into public.quran_profiles (space_id,user_id,start_page,monthly_goal,focus,unit,target)
  values (p_space,private.current_user_id(),p_start_page,p_goal,btrim(p_focus),btrim(p_unit),p_target)
  on conflict (space_id,user_id) do update
    set start_page = excluded.start_page, monthly_goal = excluded.monthly_goal, focus = excluded.focus,
        unit = excluded.unit, target = excluded.target;
end $$;

create function public.log_quran_pages(p_space uuid, p_pages integer)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  insert into public.quran_reading_days (space_id,user_id,day,pages)
  values (p_space,u,private.quran_day(p_space,u),p_pages)
  on conflict (space_id,user_id,day) do update set pages = excluded.pages;
end $$;

create function public.log_quran_hifdh(p_space uuid, p_id uuid, p_day date, p_portion text, p_units integer, p_unit text, p_firmness integer, p_revises uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  v_day date := private.quran_day(p_space,u);
  original public.quran_hifdh_logs;
  v_focus text;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if p_day is null or p_day not between v_day - 30 and v_day then raise exception 'quran_log_date' using errcode = '22023'; end if;
  if p_revises is not null then
    select * into original from public.quran_hifdh_logs h
      where h.space_id = p_space and h.user_id = u and h.id = p_revises and h.revises is null and h.day <= p_day;
    if not found then raise exception 'portion_not_available' using errcode = '42501'; end if;
    p_portion := original.portion;
    p_unit := original.unit;
    p_units := original.units;
  end if;
  select focus into v_focus from public.quran_profiles where space_id = p_space and user_id = u;
  insert into public.quran_hifdh_logs (id,space_id,user_id,day,portion,units,unit,firmness,revises,focus)
  values (p_id,p_space,u,p_day,btrim(p_portion),p_units,btrim(p_unit),p_firmness,p_revises,coalesce(original.focus,v_focus,''))
  on conflict (id) do nothing;
end $$;

-- Aggregate the month and all-time position without downloading every reading log.
create function public.my_quran_progress(p_space uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  v_day date := private.quran_day(p_space,u);
  v_result jsonb;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  with reading as (
    select coalesce(sum(pages),0) as total,
      coalesce(sum(pages) filter (where date_trunc('month',day::timestamp) = date_trunc('month',v_day::timestamp)),0) as month_pages,
      coalesce(max(pages) filter (where day = v_day),0) as today_pages
    from public.quran_reading_days where space_id = p_space and user_id = u and day <= v_day
  ), logs as (
    select day, row_number() over (order by day desc) as n
    from (select distinct day from public.quran_hifdh_logs where space_id = p_space and user_id = u and day <= v_day) dates
  ), streak as (
    select count(*) filter (where day + n::integer - 1 = latest and latest >= v_day - 1) as days
    from (select *, max(day) over () as latest from logs) runs
  )
  select jsonb_build_object('today',v_day, 'today_pages',today_pages, 'month_pages',month_pages,
    'page', 1 + mod(coalesce(p.start_page,1) - 1 + reading.total,604),
    'streak',streak.days, 'start_page',coalesce(p.start_page,1), 'monthly_goal',coalesce(p.monthly_goal,60),
    'focus',coalesce(p.focus,''), 'unit',coalesce(p.unit,'ayat'), 'target',coalesce(p.target,30),
    'memorised',coalesce((select sum(h.units) from public.quran_hifdh_logs h
      where h.space_id = p_space and h.user_id = u and h.revises is null and h.day <= v_day
        and h.focus = coalesce(p.focus,'') and h.unit = coalesce(p.unit,'ayat')),0))
  into v_result from reading cross join streak
  left join public.quran_profiles p on p.space_id = p_space and p.user_id = u;
  return v_result;
end $$;

create function public.create_quran_circle(p_space uuid, p_name text, p_goal text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  c uuid;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  insert into public.quran_circles (space_id,name,goal)
  values (p_space,btrim(p_name),btrim(coalesce(p_goal,''))) returning id into c;
  insert into public.quran_circle_members (circle_id,space_id,user_id,status,role,joined_on)
  values (c,p_space,u,'active','facilitator',private.quran_day(p_space,u));
  return c;
end $$;

create function public.request_quran_circle(p_circle uuid, p_join boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  s uuid;
begin
  select space_id into s from public.quran_circles where id = p_circle and private.can_use_quran(space_id);
  if not found then raise exception 'circle_not_available' using errcode = '42501'; end if;
  if p_join then
    insert into public.quran_circle_members (circle_id,space_id,user_id,status)
    values (p_circle,s,u,'pending')
    on conflict (circle_id,user_id) do update set status = 'pending', role = 'member'
      where quran_circle_members.status in ('left','declined');
  else
    if private.quran_role(p_circle) = 'facilitator' then raise exception 'facilitator_cannot_leave' using errcode = '22023'; end if;
    update public.quran_circle_members set status = 'left', goal_week = null
      where circle_id = p_circle and user_id = u and status in ('pending','active');
  end if;
end $$;

create function public.review_quran_join(p_circle uuid, p_user uuid, p_approve boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(private.quran_role(p_circle),'') not in ('facilitator','deputy') then
    raise exception 'circle_role_required' using errcode = '42501';
  end if;
  update public.quran_circle_members set status = case when p_approve then 'active' else 'declined' end,
    joined_on = case when p_approve then private.quran_day(space_id,p_user) end
    where circle_id = p_circle and user_id = p_user and status = 'pending'
    and exists (select 1 from public.memberships m where m.space_id = quran_circle_members.space_id and m.user_id = p_user and m.status = 'active');
end $$;

create function public.set_quran_circle_role(p_circle uuid, p_user uuid, p_role text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.quran_role(p_circle) is distinct from 'facilitator' then raise exception 'circle_role_required' using errcode = '42501'; end if;
  if p_role is null or p_role not in ('member','deputy','checker') then raise exception 'invalid_circle_role' using errcode = '22023'; end if;
  update public.quran_circle_members set role = p_role
    where circle_id = p_circle and user_id = p_user and status = 'active' and role <> 'facilitator';
end $$;

-- Only circle peers see opted-in weekly totals; daily logs stay private.
create function public.quran_circle_week(p_circle uuid)
returns table (user_id uuid, first_name text, member_role text, member_status text, pages bigint, goal_done boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  r text := private.quran_role(p_circle);
  v_now timestamptz := private.rules_now();
begin
  if r is null then raise exception 'circle_role_required' using errcode = '42501'; end if;
  return query
    select m.user_id, p.first_name, m.role, m.status, coalesce(sum(d.pages),0), coalesce(m.goal_week = w.week, false)
      from public.quran_circle_members m
      join public.memberships ms on ms.space_id = m.space_id and ms.user_id = m.user_id and ms.status = 'active'
      join public.profiles p on p.id = m.user_id
      join public.space_settings s on s.space_id = m.space_id
      cross join lateral (select date_trunc('week',v_now at time zone s.default_time_zone)::date as week) w
      left join public.quran_reading_days d on d.space_id = m.space_id and d.user_id = m.user_id
        and d.day >= greatest(w.week,m.joined_on) and d.day < w.week + 7 and m.status = 'active'
     where m.circle_id = p_circle and (m.status = 'active' or (m.status = 'pending' and r in ('facilitator','deputy')))
     group by m.user_id,p.first_name,m.role,m.status,m.goal_week,w.week order by p.first_name,m.user_id;
end $$;

create function public.set_quran_circle_goal(p_circle uuid, p_done boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.quran_role(p_circle) is null then raise exception 'circle_role_required' using errcode = '42501'; end if;
  update public.quran_circle_members m set goal_week = case when p_done
      then date_trunc('week',private.rules_now() at time zone s.default_time_zone)::date end
    from public.space_settings s
   where m.circle_id = p_circle and m.user_id = private.current_user_id() and m.status = 'active' and s.space_id = m.space_id;
end $$;

create function public.assign_quran_check(p_circle uuid, p_member uuid, p_checker uuid, p_portion text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(private.quran_role(p_circle),'') not in ('facilitator','deputy') then
    raise exception 'circle_role_required' using errcode = '42501';
  end if;
  if p_member is not distinct from p_checker or not exists (
    select 1 from public.quran_circle_members m
    join public.memberships s on s.space_id = m.space_id and s.user_id = m.user_id and s.status = 'active'
    where m.circle_id = p_circle and m.user_id = p_member and m.status = 'active'
  ) then raise exception 'circle_member_not_available' using errcode = '42501'; end if;
  insert into public.quran_recitations (circle_id,space_id,member_id,checker_id,portion)
  select m.circle_id,m.space_id,p_member,m.user_id,btrim(p_portion)
  from public.quran_circle_members m
  join public.memberships s on s.space_id = m.space_id and s.user_id = m.user_id and s.status = 'active'
  where m.circle_id = p_circle and m.user_id = p_checker and m.status = 'active' and m.role in ('facilitator','deputy','checker')
  on conflict (circle_id,member_id,checker_id,portion) where checked_at is null do nothing;
  if not exists (select 1 from public.quran_recitations where circle_id = p_circle and member_id = p_member
      and checker_id = p_checker and portion = btrim(p_portion) and checked_at is null) then
    raise exception 'checker_not_available' using errcode = '42501';
  end if;
end $$;

create function public.complete_quran_check(p_check uuid, p_rating integer, p_feedback text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_rating is null then raise exception 'rating_required' using errcode = '22023'; end if;
  update public.quran_recitations set rating = p_rating, feedback = btrim(p_feedback), checked_at = private.rules_now(),
      revision_due_on = case when p_rating < 3 then private.quran_day(space_id,member_id) + 1 end
    where id = p_check and checker_id = private.current_user_id() and checked_at is null
      and private.quran_role(circle_id) in ('facilitator','deputy','checker')
      and exists (select 1 from public.quran_circle_members m where m.circle_id = quran_recitations.circle_id
        and m.user_id = quran_recitations.member_id and m.status = 'active');
  if not found then raise exception 'check_not_available' using errcode = '42501'; end if;
end $$;

create function public.add_quran_meeting(p_circle uuid, p_title text, p_start timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(private.quran_role(p_circle),'') not in ('facilitator','deputy') then raise exception 'circle_role_required' using errcode = '42501'; end if;
  if p_start <= private.rules_now() or not isfinite(p_start) then raise exception 'meeting_date_passed' using errcode = '22023'; end if;
  insert into public.quran_meetings (circle_id,space_id,title,starts_at)
  select id,space_id,btrim(p_title),p_start from public.quran_circles where id = p_circle;
end $$;

create function public.attend_quran_meeting(p_meeting uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare m public.quran_meetings;
begin
  select * into m from public.quran_meetings
    where id = p_meeting and starts_at <= private.rules_now() and private.quran_role(circle_id) is not null;
  if not found then raise exception 'meeting_not_available' using errcode = '42501'; end if;
  insert into public.quran_attendance (meeting_id,circle_id,space_id,user_id)
  values (m.id,m.circle_id,m.space_id,private.current_user_id()) on conflict do nothing;
end $$;

create function public.send_quran_peer_note(p_circle uuid, p_recipient uuid, p_kind text, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if private.quran_role(p_circle) is null then raise exception 'circle_role_required' using errcode = '42501'; end if;
  insert into public.quran_peer_notes (circle_id,space_id,sender_id,recipient_id,kind,body)
  select m.circle_id,m.space_id,private.current_user_id(),m.user_id,p_kind,btrim(p_body)
  from public.quran_circle_members m
  join public.memberships s on s.space_id = m.space_id and s.user_id = m.user_id and s.status = 'active'
  where m.circle_id = p_circle and m.user_id = p_recipient and m.status = 'active';
  if not found then raise exception 'circle_member_not_available' using errcode = '42501'; end if;
end $$;

revoke execute on function private.can_use_quran(uuid), private.quran_role(uuid) from public,anon;
grant execute on function private.can_use_quran(uuid), private.quran_role(uuid) to authenticated;
revoke execute on function private.quran_day(uuid,uuid) from public,anon,authenticated;
revoke execute on function public.save_quran_profile(uuid,integer,integer,text,text,integer), public.log_quran_pages(uuid,integer),
  public.log_quran_hifdh(uuid,uuid,date,text,integer,text,integer,uuid), public.my_quran_progress(uuid),
  public.create_quran_circle(uuid,text,text), public.request_quran_circle(uuid,boolean), public.review_quran_join(uuid,uuid,boolean),
  public.set_quran_circle_role(uuid,uuid,text), public.quran_circle_week(uuid), public.set_quran_circle_goal(uuid,boolean),
  public.assign_quran_check(uuid,uuid,uuid,text), public.complete_quran_check(uuid,integer,text), public.add_quran_meeting(uuid,text,timestamptz),
  public.attend_quran_meeting(uuid), public.send_quran_peer_note(uuid,uuid,text,text) from public,anon;
grant execute on function public.save_quran_profile(uuid,integer,integer,text,text,integer), public.log_quran_pages(uuid,integer),
  public.log_quran_hifdh(uuid,uuid,date,text,integer,text,integer,uuid), public.my_quran_progress(uuid),
  public.create_quran_circle(uuid,text,text), public.request_quran_circle(uuid,boolean), public.review_quran_join(uuid,uuid,boolean),
  public.set_quran_circle_role(uuid,uuid,text), public.quran_circle_week(uuid), public.set_quran_circle_goal(uuid,boolean),
  public.assign_quran_check(uuid,uuid,uuid,text), public.complete_quran_check(uuid,integer,text), public.add_quran_meeting(uuid,text,timestamptz),
  public.attend_quran_meeting(uuid), public.send_quran_peer_note(uuid,uuid,text,text) to authenticated;
