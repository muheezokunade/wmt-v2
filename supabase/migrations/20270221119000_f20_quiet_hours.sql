-- F-20 part 3 (#273): each Space sets its own quiet hours.
--
-- Non-urgent reminders were held from 23:30 to 05:00 local in every Space. A Space now keeps its own
-- window in space_settings. The defaults are the old fixed hours, so WMT and every existing Space are
-- unchanged. A window may cross midnight (21:00 to 07:00) or not (13:00 to 15:00). Start = end means no
-- quiet hours. Urgent reminders (deadlines, the lock warning) still ignore quiet hours.

alter table public.space_settings
  add column quiet_start time not null default '23:30',
  add column quiet_end time not null default '05:00';
comment on column public.space_settings.quiet_start is 'F-20: non-urgent reminders made from this local time wait until quiet_end. Equal to quiet_end: no quiet hours.';
comment on column public.space_settings.quiet_end is 'F-20: when held reminders go out, in the member''s local time.';

-- The owner changes them, like the Space's other settings (space_settings_update is owner-only).
grant update (quiet_start, quiet_end) on public.space_settings to authenticated;

create or replace function private.after_quiet_hours(p_space uuid, p_user uuid, p_at timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  with z as (select private.member_time_zone(p_space, p_user) as tz),
       q as (select coalesce(ss.quiet_start, time '23:30') as qs, coalesce(ss.quiet_end, time '05:00') as qe
               from (select 1) one left join public.space_settings ss on ss.space_id = p_space),
       l as (select (p_at at time zone z.tz) as local, z.tz, q.qs, q.qe from z, q)
  select case
    when l.qs = l.qe then p_at
    -- A window that crosses midnight, such as 23:30 to 05:00.
    when l.qs > l.qe and l.local::time >= l.qs then ((l.local::date + 1) + l.qe) at time zone l.tz
    when l.qs > l.qe and l.local::time < l.qe then (l.local::date + l.qe) at time zone l.tz
    -- A window inside one day, such as 13:00 to 15:00.
    when l.qs < l.qe and l.local::time >= l.qs and l.local::time < l.qe then (l.local::date + l.qe) at time zone l.tz
    else p_at
  end
  from l
$$;
revoke execute on function private.after_quiet_hours(uuid, uuid, timestamptz) from public, anon, authenticated;
