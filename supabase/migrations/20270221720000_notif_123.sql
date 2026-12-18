-- NOTIF-1/2/3 (Muheez, 18 Dec; Reviewer on #27): three notifications for the beta, and the shared parts NOTIF-4/5
-- (Claude 3) build on.
--
-- Shared:
--   * notifications.topic: what a notification is about, so a member can turn that kind off. Null for the older ones.
--   * notification_settings (user_id, topic, enabled): the member's own; a missing row means on.
--   * private.queue_notification(…, p_urgent, p_topic): one signature. A topic she turned off queues nothing.
--     Non-urgent ones still wait out quiet hours (after_quiet_hours), as before.
--   * At most 3 non-urgent notifications sent to a member in 24 hours (was 4), at the claim. Urgent ones (last call,
--     deadlines) don't count and are never capped.
-- The three:
--   * NOTIF-1 (voice_notes_waiting): at 21:00 in the Space's time, the owner and admins hear how many WhatsApp voice
--     notes are still waiting for them to confirm, once a day, never counting their own.
--   * NOTIF-2 (buddy): a buddy voice note sent in the app tells the member it's for; a family nudge says so too, at most
--     once a day from each sender.
--   * NOTIF-3 (missed_day): in her morning window, if yesterday closed as missed and she still owes something for it,
--     one line with what she owes and by when.

-- 1. Topics and the member's settings ---------------------------------------------------------------------------------
alter table public.notifications add column topic text check (topic is null or topic ~ '^[a-z][a-z_]{1,39}$');
comment on column public.notifications.topic is
  'NOTIF-1/2/3: what it is about, so the member can turn it off (notification_settings). Null: a reminder with no setting of its own.';

create table public.notification_settings (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  topic      text not null check (topic ~ '^[a-z][a-z_]{1,39}$'),
  enabled    boolean not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, topic)
);
comment on table public.notification_settings is 'NOTIF-1/2/3: the member''s own choice per notification topic. A missing row means on.';
alter table public.notification_settings enable row level security;
revoke all on public.notification_settings from public, anon, authenticated;
-- Column grants only (F19-R6: no table-wide writes for members). The app upserts her row; nothing deletes one.
grant select on public.notification_settings to authenticated;
grant insert (user_id, topic, enabled, updated_at), update (user_id, topic, enabled, updated_at) on public.notification_settings to authenticated;
create policy notification_settings_own on public.notification_settings for all to authenticated
  using (user_id = (select private.current_user_id()))
  with check (user_id = (select private.current_user_id()));

-- 2. One way in --------------------------------------------------------------------------------------------------------
drop function private.queue_notification(uuid, uuid, text, text, text, text, text, boolean);
create function private.queue_notification(p_space uuid, p_user uuid, p_kind text, p_title text, p_body text,
                                           p_url text, p_key text, p_urgent boolean default false, p_topic text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_user is null then
    return;
  end if;
  -- NOTIF: a topic she turned off sends nothing.
  if p_topic is not null and exists (select 1 from public.notification_settings s
                                      where s.user_id = p_user and s.topic = p_topic and not s.enabled) then
    return;
  end if;
  insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, urgent, send_after, push_status, topic)
  values (p_space, p_user, p_kind, p_title, p_body, coalesce(p_url, '/today'), p_key, p_urgent,
          case when p_urgent then private.rules_now() else private.after_quiet_hours(p_space, p_user, private.rules_now()) end,
          case when (select push_enabled from public.profiles where id = p_user) then 'queued' else 'off' end, p_topic)
  on conflict (space_id, user_id, dedupe_key) do nothing;
end;
$$;
revoke execute on function private.queue_notification(uuid, uuid, text, text, text, text, text, boolean, text) from public, anon, authenticated;

-- 3. The cap: 3 non-urgent in 24 hours, at both claims ------------------------------------------------------------------
do $$
declare
  f regprocedure;
  v_old text;
  v_new text;
begin
  foreach f in array array['public.claim_notification_batch(integer)'::regprocedure, 'public.claim_notifications(integer)'::regprocedure] loop
    v_old := pg_get_functiondef(f);
    v_new := replace(v_old, E'and s.sent_at > v_now - interval ''24 hours'') >= 4 then',
                            E'and s.sent_at > v_now - interval ''24 hours'') >= 3 then');
    if v_new = v_old then raise exception '% has changed: set its daily cap to 3 by hand', f; end if;
    execute v_new;
  end loop;
end $$;

-- 4. NOTIF-1: WhatsApp voice notes waiting, for the owner and admins ----------------------------------------------------
create function private.queue_whatsapp_waiting(p_space uuid, p_user uuid, p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tz text;
  v_local timestamp;
  v_lock time;
  v_count integer;
begin
  if not exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = p_user
                   and m.status = 'active' and m.role in ('owner', 'admin')) then
    return 0;
  end if;
  select coalesce(c.default_time_zone, 'Africa/Lagos'), c.lock_time into v_tz, v_lock
    from public.space_settings c where c.space_id = p_space;
  v_local := p_now at time zone coalesce(v_tz, 'Africa/Lagos');
  -- From 21:00 in the Space's time, until midnight.
  if v_local::time < time '21:00' then return 0; end if;
  select count(*) into v_count from public.miss_items i
   where i.space_id = p_space and i.status = 'submitted' and i.submitted_via = 'whatsapp' and i.owner_id <> p_user;
  if v_count = 0 then return 0; end if;
  perform private.queue_notification(p_space, p_user, 'system',
    left(format('%s WhatsApp voice note%s waiting', v_count, case when v_count = 1 then ' is' else 's are' end), 80),
    format('Waiting for you to confirm before %s.', lower(to_char(coalesce(v_lock, time '23:00'), 'FMHH12am'))),
    '/admin/missed-days', 'wa-waiting:' || v_local::date, false, 'voice_notes_waiting');
  return 1;
end;
$$;
revoke execute on function private.queue_whatsapp_waiting(uuid, uuid, timestamptz) from public, anon, authenticated;

-- 5. NOTIF-3: the morning after a missed day ------------------------------------------------------------------------------
create function private.queue_missed_morning(p_space uuid, p_user uuid, p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tz text := private.member_time_zone(p_space, p_user);
  v_local timestamp := p_now at time zone v_tz;
  v_yesterday date := (p_now at time zone v_tz)::date - 1;
  v_owe text;
  v_due timestamptz;
begin
  -- Her morning window, as for the morning plan.
  if v_local::time < time '05:30' or v_local::time >= time '09:00' then return 0; end if;
  if not exists (select 1 from public.day_results r where r.space_id = p_space and r.user_id = p_user
                   and r.day = v_yesterday and r.status = 'missed') then
    return 0;
  end if;
  -- What she still owes for yesterday, and the soonest deadline. Nothing while a pardon is being decided.
  if exists (select 1 from public.pardon_requests q where q.space_id = p_space and q.member_id = p_user
               and q.day = v_yesterday and q.status = 'open') then
    return 0;
  end if;
  select string_agg(case i.kind
                      when 'reflection_note' then format('a %s-minute voice note', greatest(1, ceil(coalesce(i.min_seconds, 120) / 60.0)::int))
                      when 'buddy_note' then format('a voice note to %s', coalesce(nullif(btrim(p.first_name), ''), 'your buddy'))
                      else format('the proof of a ₦%s donation', to_char(coalesce(i.amount_kobo, 0) / 100, 'FM999,999,990'))
                    end, ' and ' order by i.due_at, i.kind),
         min(i.due_at)
    into v_owe, v_due
    from public.miss_items i
    left join public.profiles p on p.id = i.member_id
   where i.space_id = p_space and i.owner_id = p_user and i.day = v_yesterday and i.status = 'open' and i.due_at > p_now;
  if v_owe is null then return 0; end if;
  perform private.queue_notification(p_space, p_user, 'system', 'Yesterday was missed',
    left(format('You owe %s by %s.', v_owe, lower(to_char(v_due at time zone v_tz, 'FMHH12am'))), 200),
    '/today', 'missed-morning:' || v_yesterday, false, 'missed_day');
  return 1;
end;
$$;
revoke execute on function private.queue_missed_morning(uuid, uuid, timestamptz) from public, anon, authenticated;

-- NOTIF-1 and NOTIF-3 go out from the reminder job (every 15 minutes, every member, in pages of 500: AP-08).
do $$
declare
  v_old text := pg_get_functiondef('private.queue_due_notifications()'::regprocedure);
  v_new text := replace(v_old, E'  end loop;\n  return v_queued;',
    E'    -- NOTIF-1 and NOTIF-3.\n    v_queued := v_queued + private.queue_whatsapp_waiting(m.space_id, m.user_id, v_now)'
    || E' + private.queue_missed_morning(m.space_id, m.user_id, v_now);\n  end loop;\n  return v_queued;');
begin
  if v_new = v_old then raise exception 'queue_due_notifications has changed: add NOTIF-1 and NOTIF-3 to it by hand'; end if;
  execute v_new;
end $$;

-- 6. NOTIF-2: a buddy voice note, and family nudges -----------------------------------------------------------------------
create function private.notify_buddy_note()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare v_name text;
begin
  if new.kind = 'buddy_note' and new.status = 'submitted' and old.status is distinct from 'submitted'
     and new.submitted_via = 'app' and new.member_id is distinct from new.owner_id then
    select nullif(btrim(first_name), '') into v_name from public.profiles where id = new.owner_id;
    perform private.queue_notification(new.space_id, new.member_id, 'system',
      left(format('%s sent you a voice note', coalesce(v_name, 'Your buddy')), 80),
      'Listen to it in Community, Voice notes.', '/community?tab=voices', 'buddy-note:' || new.id, false, 'buddy');
  end if;
  return new;
end;
$$;
revoke execute on function private.notify_buddy_note() from public, anon, authenticated;
create trigger miss_items_notify_buddy_note after update of status on public.miss_items
  for each row execute function private.notify_buddy_note();

-- A nudge: "Your family nudged you", at most once a day from each sender (she can still nudge up to 3 times).
do $$
declare
  v_old text := pg_get_functiondef('public.nudge_family_member(uuid, uuid)'::regprocedure);
  v_new text := replace(v_old,
    E'perform private.queue_notification(p_space, p_member, ''system'',\n    left(format(''%s is checking on you'', coalesce(v_name, ''Your family'')), 80),\n    ''A nudge from your family. Open your day and tick one thing.'', ''/today'', ''nudge:'' || v_id);',
    E'perform private.queue_notification(p_space, p_member, ''system'', ''Your family nudged you'',\n    left(format(''%s is checking on you. Open your day and tick one thing.'', coalesce(v_name, ''Someone'')), 200),\n    ''/today'', ''nudge:'' || v_user || '':'' || v_today, false, ''buddy'');');
begin
  if v_new = v_old then raise exception 'nudge_family_member has changed: add NOTIF-2 to it by hand'; end if;
  execute v_new;
end $$;

-- 7. Download my data ---------------------------------------------------------------------------------------------------
do $$
declare
  v_old text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  v_new text := replace(v_old, '(''weekly_reviews'',        ''user_id = $1''),',
    '(''weekly_reviews'',        ''user_id = $1''),' || chr(10) || '      (''notification_settings'', ''user_id = $1''),   -- NOTIF');
begin
  if v_new = v_old then raise exception 'export_my_data has changed: add notification_settings to it by hand'; end if;
  execute v_new;
end $$;
