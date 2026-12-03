-- D-08: notifications (07 App Spec C13; 01 Engineering Design 10).
--
-- One outbox, which is also the member's inbox (the bell and Notifications screen are G-20):
-- every notification is a row with a dedupe key, so nothing is sent twice. The schedule (C13,
-- on each member's own clock, DEC-19), queued by pg_cron every 15 minutes:
--   - morning plan, from 5:30am (after Fajr; real prayer times come with G-17);
--   - 8pm nudge if the day is under 50%;
--   - last call an hour before the lock (10pm for WMT) if under the standard (80%): the lock warning;
--   - missed-day deadlines (C5): 2 hours and 1 hour before a 9am voice note (7am and 8am), and
--     6 hours before the donation proof is due.
-- Quiet hours 11:30pm to 5am, member's time: anything else waits until 5am. The lock warning and
-- the deadline reminders are urgent: they ignore quiet hours and the daily cap of 4 pushes.
-- The sender (workers/notify) claims due rows, sends web push, and reports back. Email comes when
-- an email key is set up (see the PR); its column is ready.

create table public.notifications (
  id            uuid primary key default gen_random_uuid(),
  space_id      uuid not null references public.spaces (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  kind          text not null check (kind in ('morning', 'nudge', 'last_call', 'deadline', 'system')),
  title         text not null check (char_length(title) between 1 and 80),
  body          text not null check (char_length(body) between 1 and 200),
  url           text not null default '/today' check (url like '/%'),
  dedupe_key    text not null,
  urgent        boolean not null default false,
  send_after    timestamptz not null default now(),
  push_status   text not null default 'queued' check (push_status in ('queued', 'sending', 'sent', 'no_device', 'capped', 'expired', 'failed', 'off')),
  email_status  text not null default 'off' check (email_status in ('queued', 'sent', 'failed', 'off')),
  sent_at       timestamptz,
  error         text,
  read_at       timestamptz,
  created_at    timestamptz not null default now(),
  constraint notifications_once unique (user_id, dedupe_key)
);
create index notifications_due_idx on public.notifications (send_after) where push_status = 'queued';
create index notifications_inbox_idx on public.notifications (user_id, created_at desc);

-- A member's devices (installed app or browser) that accept web push.
create table public.push_subscriptions (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references public.profiles (id) on delete cascade,
  endpoint      text not null unique check (endpoint like 'https://%'),
  p256dh        text not null,
  auth          text not null,
  user_agent    text check (char_length(user_agent) <= 300),
  created_at    timestamptz not null default now(),
  last_used_at  timestamptz
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- Per member: push on unless turned off.
alter table public.profiles add column push_enabled boolean not null default true;
grant update (push_enabled) on public.profiles to authenticated;

-- Quiet hours (C13): 11:30pm to 5am, member's time. Returns when p_at may be sent.
create function private.after_quiet_hours(p_space uuid, p_user uuid, p_at timestamptz)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  with z as (select private.member_time_zone(p_space, p_user) as tz),
       l as (select (p_at at time zone z.tz) as local, z.tz from z)
  select case
    when l.local::time >= time '23:30' then ((l.local::date + 1) + time '05:00') at time zone l.tz
    when l.local::time < time '05:00' then (l.local::date + time '05:00') at time zone l.tz
    else p_at
  end
  from l
$$;

-- Queues one notification, once per dedupe key. Urgent ones go out now, whatever the hour.
create function private.queue_notification(p_space uuid, p_user uuid, p_kind text, p_title text, p_body text,
                                           p_url text, p_key text, p_urgent boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, urgent, send_after, push_status)
  values (p_space, p_user, p_kind, p_title, p_body, coalesce(p_url, '/today'), p_key, p_urgent,
          case when p_urgent then private.rules_now() else private.after_quiet_hours(p_space, p_user, private.rules_now()) end,
          case when (select push_enabled from public.profiles where id = p_user) then 'queued' else 'off' end)
  on conflict (user_id, dedupe_key) do nothing;
end;
$$;

-- The 15-minute schedule (C13, C5). Each reminder has a window, so a late run still sends it once.
create function private.queue_due_notifications()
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
       and not exists (select 1 from public.leave_days where space_id = m.space_id and user_id = m.user_id and day = v_day and status = 'booked') then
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

-- For the sender (service role only). Claims due rows with the member's devices; a non-urgent
-- one past the member's 4 pushes today is capped, and one with no device is marked so.
create function public.claim_notifications(p_limit integer default 100)
returns table (id uuid, user_id uuid, title text, body text, url text, urgent boolean, devices jsonb)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_now timestamptz := private.rules_now();
  n record;
  v_devices jsonb;
begin
  for n in
    select x.* from public.notifications x
     where x.push_status = 'queued' and x.send_after <= v_now
     order by x.urgent desc, x.send_after
     limit greatest(1, least(p_limit, 500))
     for update skip locked
  loop
    if not n.urgent and (select count(*) from public.notifications s
                          where s.user_id = n.user_id and s.push_status = 'sent' and not s.urgent
                            and s.sent_at > v_now - interval '24 hours') >= 4 then
      update public.notifications set push_status = 'capped' where public.notifications.id = n.id;
      continue;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth)), '[]'::jsonb)
      into v_devices from public.push_subscriptions p where p.user_id = n.user_id;
    if jsonb_array_length(v_devices) = 0 then
      update public.notifications set push_status = 'no_device' where public.notifications.id = n.id;
      continue;
    end if;
    -- Too late to be useful (the sender was off or behind): a lock warning or morning plan from
    -- hours ago is noise, so it expires instead of going out in a burst when sending starts.
    if n.send_after < v_now - interval '3 hours' then
      update public.notifications set push_status = 'expired' where public.notifications.id = n.id;
      continue;
    end if;
    update public.notifications set push_status = 'sending' where public.notifications.id = n.id;
    id := n.id; user_id := n.user_id; title := n.title; body := n.body; url := n.url; urgent := n.urgent; devices := v_devices;
    return next;
  end loop;
end;
$$;

-- The sender reports each notification, and devices that are gone (HTTP 404/410).
create function public.report_notification(p_id uuid, p_sent boolean, p_error text default null, p_gone_endpoints text[] default '{}')
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.notifications
     set push_status = case when p_sent then 'sent' else 'failed' end,
         sent_at = case when p_sent then private.rules_now() end,
         error = left(p_error, 300)
   where id = p_id and push_status = 'sending';
  delete from public.push_subscriptions where endpoint = any (p_gone_endpoints);
  update public.push_subscriptions set last_used_at = now()
   where p_sent and user_id = (select user_id from public.notifications where id = p_id);
end;
$$;

-- For the app: a device turns push on or off.
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (v_user, p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300))
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent;
end;
$$;

create function public.remove_push_subscription(p_endpoint text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = private.current_user_id()
$$;

-- RLS: a member sees their own notifications (the inbox, G-20) and devices.
alter table public.notifications enable row level security;
alter table public.push_subscriptions enable row level security;
revoke all on public.notifications, public.push_subscriptions from public, anon, authenticated;
grant select on public.notifications, public.push_subscriptions to authenticated;
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = (select private.current_user_id()));
create policy push_subscriptions_select on public.push_subscriptions for select to authenticated
  using (user_id = (select private.current_user_id()));

revoke execute on function public.claim_notifications(integer), public.report_notification(uuid, boolean, text, text[])
  from public, anon, authenticated;
grant execute on function public.claim_notifications(integer), public.report_notification(uuid, boolean, text, text[]) to service_role;
revoke execute on function public.save_push_subscription(text, text, text, text), public.remove_push_subscription(text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text), public.remove_push_subscription(text) to authenticated;
revoke execute on function private.after_quiet_hours(uuid, uuid, timestamptz), private.queue_notification(uuid, uuid, text, text, text, text, text, boolean),
  private.queue_due_notifications() from public, anon, authenticated;

-- Every 15 minutes, a few minutes after the day close.
select cron.schedule('wmt-queue-notifications', '5,20,35,50 * * * *', 'select private.queue_due_notifications()');
