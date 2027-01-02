-- SALAH-ALERTS (Muheez's decisions on #830; Reviewer, 25 Dec 19:26, 20:26 and 26 Dec 15:06): an alert at each salah.
--
--   * On from the start for whoever gets WMT notifications, off in one tap (notification_settings, topic 'salah': a missing
--     row means on, only they can read or change theirs). The whole thing waits behind the platform flag `salah_alerts`,
--     off until Muheez turns it on.
--   * Times come from Aladhan, as on Today, so the alert and the arc show the same minute. They are kept by place
--     (the app's place key: a city or a rounded position, with the method), never by person, in private.prayer_days.
--     The notify Worker fetches what private.prayer_wanted asks for. Missing a day, the last times from the 3 days before
--     are used, 2 minutes later for each day of age so an alert is never early; with none, nothing is queued.
--   * Queued from the 15-minute reminders sweep, each at its prayer's exact time (send_after), with the dedupe key
--     salah:<day>:<prayer>. Every one comes at its time, inside quiet hours too, and neither counts towards the daily
--     limit nor is stopped by it. Only for a prayer that has its built-in action that day, and in one Space only.
--   * Checked again at the claim. Their switch off, an excused day, the prayer ticked, a pause, or no longer active: the row
--     is deleted, so nothing about it is left for anyone. Reached more than 20 minutes late: expired, never sent late
--     (the push itself lives 20 minutes, workers/notify/src/webpush.ts).
--   * No member name, id or place goes into a log.

select private.allow_feature_flag('salah_alerts', 'SALAH-ALERTS: off until Muheez turns salah alerts on');

-- 1. The kind ----------------------------------------------------------------------------------------------------------
alter table public.notifications drop constraint notifications_kind_check,
  add constraint notifications_kind_check check (kind in ('morning', 'nudge', 'last_call', 'deadline', 'system', 'salah'));

-- 2. Times by place ----------------------------------------------------------------------------------------------------
create table private.prayer_days (
  place_key  text not null check (char_length(place_key) between 3 and 300),
  day        date not null,
  tz         text not null check (char_length(tz) between 1 and 64),
  fajr       time not null,
  dhuhr      time not null,
  asr        time not null,
  maghrib    time not null,
  isha       time not null,
  fetched_at timestamptz not null default now(),
  primary key (place_key, day)
);
comment on table private.prayer_days is
  'SALAH-ALERTS: one day of Aladhan times for one place (the app''s place key, with the method), on the place''s own clock (tz). Never a person.';

create table private.prayer_wanted (
  place_key  text not null check (char_length(place_key) between 3 and 300),
  day        date not null,
  lat        numeric(5,2),
  lng        numeric(6,2),
  city       text check (city is null or char_length(city) between 1 and 120),
  country    text check (country is null or char_length(country) between 1 and 120),
  method     smallint not null check (method between 0 and 99),
  tries      smallint not null default 0,
  next_try   timestamptz not null default now(),
  asked_at   timestamptz not null default now(),
  -- ALADHAN-DOWN (Reviewer, #830 28 Dec 06:50): set once a member's alerts for that day found no times to use, so the log
  -- says so once per place and day (no place or person in the line), not on every sweep.
  missing_logged boolean not null default false,
  primary key (place_key, day),
  check ((lat is not null and lng is not null) or (city is not null and country is not null))
);
comment on table private.prayer_wanted is
  'SALAH-ALERTS: places and days whose times the notify Worker should fetch. The place only, never who asked for it.';
revoke all on private.prayer_days, private.prayer_wanted from public, anon, authenticated;

-- 3. Where a member's times come from: as the app's prayerPlaceOf and placeKey (src/lib/prayer*.ts) ---------------------
create function private.salah_place(p_user uuid)
returns table (place_key text, lat numeric, lng numeric, city text, country text, method smallint)
language sql
stable
security definer
set search_path = ''
as $$
  select case when l.user_id is not null then '@' || l.lat::text || ',' || l.lng::text || '|' || x.method
              else lower(btrim(p.prayer_city)) || '|' || lower(btrim(p.prayer_country)) || '|' || x.method end,
         l.lat, l.lng,
         case when l.user_id is null then btrim(p.prayer_city) end,
         case when l.user_id is null then btrim(p.prayer_country) end,
         x.method
    from public.profiles p
    cross join lateral (select coalesce(p.prayer_method, 3)::smallint as method) x
    left join public.prayer_locations l on l.user_id = p.id
   where p.id = p_user
     and (l.user_id is not null or (nullif(btrim(p.prayer_city), '') is not null and nullif(btrim(p.prayer_country), '') is not null))
$$;
revoke execute on function private.salah_place(uuid) from public, anon, authenticated;

-- The one Space whose Today the alerts open: the oldest active membership whose Space has built-in salah and the flag on.
create function private.salah_space(p_user uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select ms.space_id from public.memberships ms
    join public.spaces sp on sp.id = ms.space_id and sp.status = 'active'
    join public.space_settings ss on ss.space_id = ms.space_id and ss.salah_built_in
   where ms.user_id = p_user and ms.status = 'active' and public.feature_enabled('salah_alerts', ms.space_id)
   order by ms.created_at, ms.space_id
   limit 1
$$;
revoke execute on function private.salah_space(uuid) from public, anon, authenticated;

-- Whether one alert may still go: the same rules when it is queued and again when it is claimed.
create function private.salah_may_send(p_space uuid, p_user uuid, p_day date, p_prayer text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_space is not distinct from private.salah_space(p_user)
     and coalesce((select pr.push_enabled from public.profiles pr where pr.id = p_user), false)
     and not exists (select 1 from public.notification_settings s where s.user_id = p_user and s.topic = 'salah' and not s.enabled)
     and not private.is_excused(p_user, p_day)
     and not exists (select 1 from public.pauses pa where pa.space_id = p_space and pa.user_id = p_user and pa.cancelled_at is null
                       and p_day between pa.start_day and pa.end_day)
     -- PAUSE-PRAYERS (20270222915000): a pause of every action pauses the prayers too, even one approved after queueing.
     and not exists (select 1 from public.tasks t
                      where t.space_id = p_space and t.owner_id = p_user and t.builtin = p_prayer
                        and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
                        and private.action_paused(p_space, p_user, t.series_id, p_day))
     and not exists (select 1 from public.task_days d join public.tasks t on t.id = d.task_id
                      where d.owner_id = p_user and d.space_id = p_space and d.day = p_day and d.done and t.builtin = p_prayer)
$$;
revoke execute on function private.salah_may_send(uuid, uuid, date, text) from public, anon, authenticated;

-- 4. Queueing: once a day, from the reminders sweep ----------------------------------------------------------------------
create table private.salah_queued (
  user_id   uuid not null references public.profiles (id) on delete cascade,
  day       date not null,
  place_key text not null,
  primary key (user_id, day)
);
comment on table private.salah_queued is
  'SALAH-ALERTS: the days whose alerts are queued, and from which place''s times, so the sweep does it once (again if the place changes). Pruned after a week.';
revoke all on private.salah_queued from public, anon, authenticated;

create function private.want_prayer_day(p_key text, p_lat numeric, p_lng numeric, p_city text, p_country text,
                                        p_method smallint, p_day date)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into private.prayer_wanted (place_key, day, lat, lng, city, country, method)
  select p_key, p_day, p_lat, p_lng, p_city, p_country, p_method
   where not exists (select 1 from private.prayer_days d where d.place_key = p_key and d.day = p_day)
  on conflict (place_key, day) do nothing
$$;
revoke execute on function private.want_prayer_day(text, numeric, numeric, text, text, smallint, date) from public, anon, authenticated;

create function private.queue_salah_alerts(p_space uuid, p_user uuid, p_now timestamptz)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_place record;
  v_tz text;
  v_day date;
  v_times private.prayer_days%rowtype;
  v_prayer record;
  v_at timestamptz;
  v_count integer := 0;
  v_queued_key text;
begin
  if p_space is distinct from private.salah_space(p_user) then return 0; end if;
  if not coalesce((select pr.push_enabled from public.profiles pr where pr.id = p_user), false)
     or not exists (select 1 from public.push_subscriptions ps where ps.user_id = p_user)
     or exists (select 1 from public.notification_settings s where s.user_id = p_user and s.topic = 'salah' and not s.enabled) then
    return 0;
  end if;
  select * into v_place from private.salah_place(p_user);
  if v_place.place_key is null then return 0; end if;
  v_tz := private.member_time_zone(p_space, p_user);
  v_day := (p_now at time zone v_tz)::date;
  -- SALAH-REQUEUE (Reviewer, 27 Dec 12:07): once a day, unless their city, location or method changed since.
  select q.place_key into v_queued_key from private.salah_queued q where q.user_id = p_user and q.day = v_day;
  if v_queued_key = v_place.place_key then return 0; end if;

  -- Today's times, or else the last of the 3 days before (as Today does when Aladhan is down). Tomorrow's are asked for now.
  perform private.want_prayer_day(v_place.place_key, v_place.lat, v_place.lng, v_place.city, v_place.country, v_place.method, d)
     from (values (v_day), (v_day + 1)) as x (d);
  select * into v_times from private.prayer_days d
   where d.place_key = v_place.place_key and d.day between v_day - 3 and v_day
   order by d.day desc limit 1;
  if v_times.place_key is null then
    -- ALADHAN-DOWN: no times today and none from the 3 days before, so nothing is sent for this place today until they come.
    -- Said once per place and day: no name, id or place in the line.
    update private.prayer_wanted w set missing_logged = true
     where w.place_key = v_place.place_key and w.day = v_day and not w.missing_logged;
    if found then
      raise warning 'salah_alerts_no_times: no prayer times for a place today or the 3 days before (tries %)',
        (select w.tries from private.prayer_wanted w where w.place_key = v_place.place_key and w.day = v_day);
    end if;
    return 0;
  end if;
  -- Excused days wait, and so does a paused day: looked at again on the next sweep, and nothing is written down.
  if private.is_excused(p_user, v_day)
     or exists (select 1 from public.pauses pa where pa.space_id = p_space and pa.user_id = p_user and pa.cancelled_at is null
                  and v_day between pa.start_day and pa.end_day) then
    return 0;
  end if;

  -- A new place today, with its times in hand: what hasn't gone yet is queued again from them. What has gone stays, and the
  -- dedupe key keeps it from coming twice.
  if v_queued_key is not null then
    delete from public.notifications n
     where n.user_id = p_user and n.kind = 'salah' and n.dedupe_key like 'salah:' || v_day || ':%' and n.push_status = 'queued';
  end if;

  for v_prayer in
    select x.key, x.label, x.at from (values
      ('fajr', 'Fajr', v_times.fajr), ('dhuhr', case when extract(isodow from v_day) = 5 then 'Jumu’ah or Dhuhr' else 'Dhuhr' end, v_times.dhuhr),
      ('asr', 'Asr', v_times.asr), ('maghrib', 'Maghrib', v_times.maghrib), ('isha', 'Isha', v_times.isha)) as x (key, label, at)
  loop
    -- An older day's times are never early (Reviewer, 27 Dec 00:11): 2 minutes later for each day of age, up to 3.
    v_at := (v_day + v_prayer.at) at time zone v_times.tz + make_interval(mins => 2 * (v_day - v_times.day));
    continue when v_at < p_now - interval '5 minutes';
    continue when not exists (select 1 from private.tasks_on(p_space, p_user, v_day) t where t.builtin = v_prayer.key);
    continue when not private.salah_may_send(p_space, p_user, v_day, v_prayer.key);
    insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, urgent, send_after, push_status, topic)
    values (p_space, p_user, 'salah',
            v_prayer.label || ' · ' || to_char(((v_day + v_prayer.at) at time zone v_times.tz) at time zone v_tz, 'FMHH12:MIam'),  -- the prayer's own minute
            'It’s time to pray. Tick it when you’ve prayed.', '/today', 'salah:' || v_day || ':' || v_prayer.key, false, v_at, 'queued', 'salah')
    on conflict (space_id, user_id, dedupe_key) do nothing;
    v_count := v_count + 1;
  end loop;
  insert into private.salah_queued (user_id, day, place_key) values (p_user, v_day, v_place.place_key)
  on conflict (user_id, day) do update set place_key = excluded.place_key;
  return v_count;
exception when others then
  raise warning 'salah_alerts_queue_failed %', sqlstate;     -- no name, id or place: others read the logs
  return 0;
end;
$$;
revoke execute on function private.queue_salah_alerts(uuid, uuid, timestamptz) from public, anon, authenticated;

-- In the sweep, beside NOTIF-1 and NOTIF-3.
do $$
declare
  f regprocedure := 'private.queue_due_notifications()'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_new text;
begin
  v_new := replace(v_old,
    'v_queued := v_queued + private.queue_whatsapp_waiting(m.space_id, m.user_id, v_now) + private.queue_missed_morning(m.space_id, m.user_id, v_now);',
    'v_queued := v_queued + private.queue_whatsapp_waiting(m.space_id, m.user_id, v_now) + private.queue_missed_morning(m.space_id, m.user_id, v_now);
    v_queued := v_queued + private.queue_salah_alerts(m.space_id, m.user_id, v_now);   -- SALAH-ALERTS');
  if v_new = v_old then raise exception 'queue_due_notifications has changed: add queue_salah_alerts by hand'; end if;
  execute v_new;
end $$;

-- The bell's first count (today_start) leaves salah alerts out, as the bell's list does (src/lib/inbox.ts): five a day
-- would bury everything else, and they live on the phone only.
do $$
declare
  f regprocedure := 'public.today_start(uuid, text)'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_new text;
begin
  v_new := replace(v_old, $o$from public.notifications n where n.read_at is null and n.send_after <= now())$o$,
                          $n$from public.notifications n where n.read_at is null and n.send_after <= now() and n.kind <> 'salah')$n$);
  if v_new = v_old then raise exception 'today_start has changed: leave salah alerts out of its count by hand'; end if;
  execute v_new;
end $$;

-- 5. The Worker's two calls: what to fetch, and what it found ------------------------------------------------------------
create function public.prayer_days_wanted(p_limit integer default 4)
returns table (place_key text, day date, lat numeric, lng numeric, city text, country text, method smallint)
language sql
security definer
set search_path = ''
as $$
  select w.place_key, w.day, w.lat, w.lng, w.city, w.country, w.method
    from private.prayer_wanted w
   where w.next_try <= private.rules_now() and w.day >= (private.rules_now() at time zone 'UTC')::date - 1
   order by w.day, w.asked_at, w.place_key
   limit least(greatest(coalesce(p_limit, 4), 0), 10)
$$;

-- p_rows: [{place_key, day, tz, fajr, dhuhr, asr, maghrib, isha}] for times found, or [{place_key, day, failed: true}].
create function public.save_prayer_days(p_rows jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  r jsonb;
  v_saved integer := 0;
  v_now timestamptz := private.rules_now();
  hhmm constant text := '^([01][0-9]|2[0-3]):[0-5][0-9]$';
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 20 then
    raise exception 'bad_rows' using errcode = '22023';
  end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    continue when not exists (select 1 from private.prayer_wanted w where w.place_key = r->>'place_key' and w.day = (r->>'day')::date);
    if coalesce((r->>'failed')::boolean, false)
       or not (r->>'fajr' ~ hhmm and r->>'dhuhr' ~ hhmm and r->>'asr' ~ hhmm and r->>'maghrib' ~ hhmm and r->>'isha' ~ hhmm)
       or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = r->>'tz')
       -- ALADHAN-DOWN: times out of order are nonsense, never sent. Isha may fall after midnight (before Fajr).
       or not ((r->>'fajr')::time < (r->>'dhuhr')::time and (r->>'dhuhr')::time < (r->>'asr')::time
               and (r->>'asr')::time < (r->>'maghrib')::time
               and ((r->>'isha')::time > (r->>'maghrib')::time or (r->>'isha')::time < (r->>'fajr')::time)) then
      -- Aladhan down or an answer that isn't times: try again later, more slowly each time, up to 6 hours apart.
      update private.prayer_wanted w
         set tries = least(w.tries + 1, 30),
             next_try = v_now + least(interval '5 minutes' * power(2, least(w.tries, 7)), interval '6 hours')
       where w.place_key = r->>'place_key' and w.day = (r->>'day')::date;
      continue;
    end if;
    insert into private.prayer_days (place_key, day, tz, fajr, dhuhr, asr, maghrib, isha, fetched_at)
    values (r->>'place_key', (r->>'day')::date, r->>'tz', (r->>'fajr')::time, (r->>'dhuhr')::time, (r->>'asr')::time,
            (r->>'maghrib')::time, (r->>'isha')::time, v_now)
    on conflict (place_key, day) do update
      set tz = excluded.tz, fajr = excluded.fajr, dhuhr = excluded.dhuhr, asr = excluded.asr,
          maghrib = excluded.maghrib, isha = excluded.isha, fetched_at = excluded.fetched_at;
    delete from private.prayer_wanted w where w.place_key = r->>'place_key' and w.day = (r->>'day')::date;
    v_saved := v_saved + 1;
  end loop;
  -- Kept a week, so an outage of a few days still has times to fall back on.
  delete from private.prayer_days d where d.day < (v_now at time zone 'UTC')::date - 7;
  delete from private.prayer_wanted w where w.day < (v_now at time zone 'UTC')::date - 2;
  delete from private.salah_queued q where q.day < (v_now at time zone 'UTC')::date - 7;
  return v_saved;
end;
$$;
revoke execute on function public.prayer_days_wanted(integer), public.save_prayer_days(jsonb) from public, anon, authenticated;
grant execute on function public.prayer_days_wanted(integer), public.save_prayer_days(jsonb) to service_role;

-- 6. The claim: salah alerts first, outside the daily limit, checked again, never late; and their kind for the Worker ------
-- p_others_first (Reviewer, #830 27 Dec 01:12): the cron's own run takes the other notices before salah alerts while the
-- queue's runs take the salah alerts, so everything else keeps moving at prayer time too.
-- It takes one person at a time, so runs side by side lock only who they are about to send to: a claim that locked a page of
-- people and sent to three left the others for a later minute.
-- seconds_left: a salah alert's 20 minutes, less how late it already is, so a phone that was off never shows it after them.
drop function public.claim_notification_batch(integer);
create function public.claim_notification_batch(p_budget integer default 50, p_others_first boolean default false)
returns table (id uuid, user_id uuid, title text, body text, url text, urgent boolean, devices jsonb, kind text, seconds_left integer)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_now timestamptz := private.rules_now();
  v_budget integer := least(greatest(coalesce(p_budget, 50), 3), 50);
  v_calls integer := 2; -- This claim and the one batch report.
  n record;
  v_devices jsonb;
  v_cost integer;
  v_omitted integer := 0;
  v_seen uuid[] := '{}';
begin
  loop
    exit when v_calls >= v_budget or cardinality(v_seen) >= 100;
    select x.* into n from public.notifications x
     where ((x.push_status = 'queued' and x.send_after <= v_now)
         or (x.push_status = 'sending'
             and coalesce(x.push_claimed_at, x.send_after) <= v_now - interval '10 minutes'))
       and x.id <> all (v_seen)
       -- Once someone is in, only people whose devices still fit.
       and (v_calls = 2 or (select count(*) from public.push_subscriptions p where p.user_id = x.user_id) <= v_budget - v_calls)
     order by case when p_others_first then x.kind = 'salah' else not (x.urgent or x.kind = 'salah') end, x.urgent desc, x.send_after, x.id
     limit 1
     for update skip locked;
    exit when not found;
    v_seen := v_seen || n.id;
    -- SALAH-ALERTS: a time, not a nudge. Never late, and checked again now: what no longer applies leaves no row.
    if n.kind = 'salah' then
      if n.send_after < v_now - interval '20 minutes' then
        update public.notifications x set push_status = 'expired', push_claimed_at = null where x.id = n.id;
        continue;
      end if;
      if not private.salah_may_send(n.space_id, n.user_id, split_part(n.dedupe_key, ':', 2)::date, split_part(n.dedupe_key, ':', 3)) then
        delete from public.notifications x where x.id = n.id;
        continue;
      end if;
    end if;
    -- The same rules as claim_notifications (A-03): daily cap, no device, too old, attempt limit.
    -- SALAH-ALERTS: salah alerts neither count towards the cap nor stop at it.
    if not n.urgent and n.kind <> 'salah'
       and (select count(*) from public.notifications s
             where s.user_id = n.user_id and s.push_status = 'sent' and not s.urgent and s.kind <> 'salah'
               and s.sent_at > v_now - interval '24 hours') >= 3 then
      update public.notifications set push_status = 'capped' where public.notifications.id = n.id;
      continue;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth)
              order by p.created_at desc, p.id desc), '[]'::jsonb)
      into v_devices from public.push_subscriptions p where p.user_id = n.user_id;
    if jsonb_array_length(v_devices) = 0 then
      update public.notifications set push_status = 'no_device' where public.notifications.id = n.id;
      continue;
    end if;
    if n.send_after < v_now - interval '3 hours' then
      update public.notifications x set push_status = 'expired', push_claimed_at = null where x.id = n.id;
      continue;
    end if;
    if n.push_attempts >= 3 then
      update public.notifications x set push_status = 'failed', push_claimed_at = null, error = 'delivery attempt limit reached'
       where x.id = n.id;
      continue;
    end if;
    v_cost := jsonb_array_length(v_devices);
    -- The beta sender reserves one claim and one report, leaving three pushes.
    -- Never cut a smaller list just to fill a partially occupied run.
    if v_budget = 5 and v_cost > 3 then
      if v_calls > 2 then
        continue;
      end if;
      v_omitted := v_cost - 3;
      v_devices := jsonb_build_array(v_devices->0, v_devices->1, v_devices->2);
      v_cost := 3;
    end if;
    if v_calls + v_cost > v_budget then
      if v_cost + 2 > 50 then
        update public.notifications x set push_status = 'failed', error = 'notification exceeds device budget'
         where x.id = n.id;
      end if;
      continue; -- Left queued for the next run.
    end if;
    v_calls := v_calls + v_cost;
    update public.notifications x
       set push_status = 'sending', push_claimed_at = v_now, push_attempts = x.push_attempts + 1
     where x.id = n.id;
    id := n.id; user_id := n.user_id; title := n.title; body := n.body; url := n.url; urgent := n.urgent; devices := v_devices;
    kind := n.kind;
    seconds_left := case when n.kind = 'salah' then floor(extract(epoch from n.send_after + interval '20 minutes' - v_now))::integer end;
    if v_omitted > 0 then
      raise log 'AUD-03: omitted % older push subscriptions', v_omitted;
    end if;
    return next;
  end loop;
end;
$$;
revoke execute on function public.claim_notification_batch(integer, boolean) from public, anon, authenticated;
grant execute on function public.claim_notification_batch(integer, boolean) to service_role;

-- 7. More runs in a prayer's minute (Reviewer, #830 27 Dec 01:12): the notify Worker puts one "run once" message on a
-- Cloudflare queue for every three devices with a salah alert due, up to 60, and each queued run does one ordinary run.
-- A run never splits a person, so this counts runs: one for everyone with two or more devices, and one for every three people
-- with one. That is always enough, whoever shares a run; a spare run finds nobody and ends. This says how many messages to put in, and keeps the day's count under the free plan's operations (about 3 a message):
-- 2,000 messages a UTC day, so 6,000 operations. Past that, the Worker's own extra runs carry on, as before.
create table private.salah_queue_days (
  day      date primary key,
  messages integer not null default 0 check (messages >= 0)
);
comment on table private.salah_queue_days is 'SALAH-ALERTS: queued runs used each UTC day, under the free plan''s operations. No person.';
revoke all on private.salah_queue_days from public, anon, authenticated;

create function public.salah_fanout(p_most integer default 60, p_day_cap integer default 2000)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := private.rules_now();
  v_day date := (private.rules_now() at time zone 'UTC')::date;
  v_runs integer;
  v_used integer;
  v_messages integer;
begin
  select (count(*) filter (where d.n >= 2) + ceil(count(*) filter (where d.n = 1) / 3.0))::integer into v_runs
    from public.notifications x
    cross join lateral (select count(*) as n from public.push_subscriptions p where p.user_id = x.user_id) d
   where x.kind = 'salah' and x.push_status = 'queued' and x.send_after <= v_now and x.send_after > v_now - interval '20 minutes';
  if v_runs = 0 then return 0; end if;
  insert into private.salah_queue_days (day) values (v_day) on conflict (day) do nothing;
  select q.messages into v_used from private.salah_queue_days q where q.day = v_day for update;
  v_messages := greatest(0, least(coalesce(p_most, 60), v_runs, coalesce(p_day_cap, 2000) - v_used));
  if v_messages > 0 then update private.salah_queue_days set messages = messages + v_messages where day = v_day; end if;
  delete from private.salah_queue_days where day < v_day - 7;
  return v_messages;
end $$;
revoke execute on function public.salah_fanout(integer, integer) from public, anon, authenticated;
grant execute on function public.salah_fanout(integer, integer) to service_role;
