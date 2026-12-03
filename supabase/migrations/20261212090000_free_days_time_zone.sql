-- D-12: the free-days list (DEC-17) and the member's time zone setting (DEC-19).
--
-- Free days: owners and admins add a day (Eid, 1 November ...) with a reason; it doesn't count
-- for anyone in the Space (the day engine scores it 'free', D-03). Days can be added for today or
-- later and removed while still ahead. Both are in the audit log.
--
-- Time zone: a member's change starts the next day, at most once in 30 days, and is logged
-- (07 C1, DEC-19). The new zone waits in profiles.time_zone_next until the member's own date
-- (in the old zone) reaches time_zone_from; every rule reads the zone through
-- private.profile_time_zone(), so the switch happens on its own at the member's midnight.

alter table public.profiles
  add column time_zone_next text check (time_zone_next is null or private.is_valid_time_zone(time_zone_next)),
  add column time_zone_from date,
  add column time_zone_changed_at timestamptz,
  add constraint profiles_time_zone_next check ((time_zone_next is null) = (time_zone_from is null));

-- Members change their zone only through set_my_time_zone() now (onboarding too, D-11).
revoke update (time_zone) on public.profiles from authenticated;

-- The zone in force for a member now: the waiting one once its day has come in BOTH zones. Moving
-- west, the old zone's midnight comes first; switching then would make the day that just locked
-- "today" again in the new zone. Waiting for both makes the first day longer (west) or shorter
-- (east), and no day is ever opened twice.
create function private.profile_time_zone(p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select case when p.time_zone_next is not null
                      and (private.rules_now() at time zone p.time_zone)::date >= p.time_zone_from
                      and (private.rules_now() at time zone p.time_zone_next)::date >= p.time_zone_from
                 then p.time_zone_next else p.time_zone end
       from public.profiles p where p.id = p_user),
    'Africa/Lagos')
$$;

-- The rules' clock reads the zone in force (replacing D-01's, D-07's and D-03's direct reads).
create or replace function private.member_today(p_user uuid default private.current_user_id())
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (private.rules_now() at time zone private.profile_time_zone(p_user))::date
$$;

create or replace function private.goal_window_open(p_month date, p_user uuid default private.current_user_id())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  with local as (select (private.rules_now() at time zone private.profile_time_zone(p_user)) as ts)
  select ts >= (p_month - 1) + time '12:00' and ts < p_month + time '12:00' from local
$$;

create or replace function private.member_time_zone(p_space uuid, p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select case when s.use_member_time_zone then private.profile_time_zone(p_user) else s.default_time_zone end
       from public.space_settings s where s.space_id = p_space),
    private.profile_time_zone(p_user))
$$;

-- A member sets their zone: from tomorrow (their date in the zone they're in now), once in 30 days.
-- Returns the day the new zone starts.
create function public.set_my_time_zone(p_time_zone text)
returns date
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_now_zone text := private.profile_time_zone(v_user);
  v_from date;
  v_last timestamptz;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if p_time_zone is null or not private.is_valid_time_zone(p_time_zone) then
    raise exception 'invalid_time_zone' using errcode = '22023';
  end if;
  select time_zone_changed_at into v_last from public.profiles where id = v_user;
  if v_last is not null and v_last > private.rules_now() - interval '30 days' then
    raise exception 'too_soon' using errcode = 'P0001';
  end if;
  if p_time_zone = v_now_zone then
    -- Back to the zone in force: drop any change still waiting.
    update public.profiles set time_zone = v_now_zone, time_zone_next = null, time_zone_from = null where id = v_user;
    return null;
  end if;
  v_from := (private.rules_now() at time zone v_now_zone)::date + 1;
  update public.profiles
     set time_zone = v_now_zone, time_zone_next = p_time_zone, time_zone_from = v_from,
         time_zone_changed_at = private.rules_now()
   where id = v_user;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (null, v_user, 'profile.time_zone_changed', 'profiles', v_user,
          jsonb_build_object('from', v_now_zone, 'to', p_time_zone, 'starts', v_from));
  return v_from;
end;
$$;

-- Free days (DEC-17) -------------------------------------------------------------------------

-- The Space's "today" for free days: in the Space's default zone (a free day is the same date for
-- everyone; each member's own day engine then treats that date as free).
create function private.space_today(p_space uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (private.rules_now() at time zone coalesce(
            (select default_time_zone from public.space_settings where space_id = p_space), 'Africa/Lagos'))::date
$$;

create function public.add_free_day(p_space uuid, p_day date, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.has_role(p_space, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_day < private.space_today(p_space) then raise exception 'day_passed' using errcode = 'P0001'; end if;
  if p_reason is null or char_length(btrim(p_reason)) < 2 then raise exception 'reason_needed' using errcode = 'P0001'; end if;
  insert into public.free_days (space_id, day, reason, created_by)
  values (p_space, p_day, btrim(p_reason), private.current_user_id());
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'free_day.added', 'free_days', null,
          jsonb_build_object('day', p_day, 'reason', btrim(p_reason)));
exception when unique_violation then
  raise exception 'already_free' using errcode = 'P0001';
end;
$$;

-- Only while still ahead: a day that has started (or closed) stays as it was.
create function public.remove_free_day(p_space uuid, p_day date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.has_role(p_space, '{owner,admin}') then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_day <= private.space_today(p_space) then raise exception 'day_passed' using errcode = 'P0001'; end if;
  delete from public.free_days where space_id = p_space and day = p_day;
  if not found then raise exception 'not_found' using errcode = 'P0001'; end if;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, private.current_user_id(), 'free_day.removed', 'free_days', null, jsonb_build_object('day', p_day));
end;
$$;

revoke execute on function public.set_my_time_zone(text), public.add_free_day(uuid, date, text),
  public.remove_free_day(uuid, date) from public, anon;
grant execute on function public.set_my_time_zone(text), public.add_free_day(uuid, date, text),
  public.remove_free_day(uuid, date) to authenticated;
revoke execute on function private.profile_time_zone(uuid), private.space_today(uuid) from public, anon, authenticated;
