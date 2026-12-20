-- EVENTS (#27, Reviewer 20 Dec 12:50 and 12:45 Lagos): one reusable events feature. Goal-Setting Night is the first;
-- a pre-Ramadan webinar is next, set up by an owner or admin in Admin › Events with no code change.
--
-- 1. public.events: events are data. RLS on and no table access for anon or authenticated. Anyone reads published
--    events through public_events(), next_event() and event_page(key), which leave out the Meet and WhatsApp links.
-- 2. public.event_registrations (from #613, keyed by events.key): first name, email, WhatsApp, two unticked consent
--    ticks. One row per event and email; registering again updates it. Each row has a random calendar token.
-- 3. public.register_event(...): service_role only (the registration Worker, rate-limited by address). Only a
--    published, open event that hasn't ended. Returns the links and the calendar token: the links are shown only
--    after registering.
-- 4. public.event_calendar(key, token): service_role only. The event with its links for one registration's token,
--    so the Worker can serve that person a text/calendar file.
-- 5. Owners and admins of the event's Space, after their second sign-in step (private.has_role, F-10):
--    admin_events(), admin_save_event(key, fields), admin_set_event(key, published, status) and
--    admin_event_registrations(key).
-- 6. Seed: Goal-Setting Night 2027 (Wed 30 Dec, 8:30 to 9:30pm WAT), in the WMT Space where it exists.
-- No emails or messages are sent from any of this.

create table public.events (
  key           text primary key check (key ~ '^[a-z0-9][a-z0-9-]{2,58}[a-z0-9]$'),
  space_id      uuid not null references public.spaces (id) on delete cascade,
  title         text not null check (char_length(title) between 1 and 80 and title = btrim(title)),
  subline       text not null default '' check (char_length(subline) <= 140 and subline = btrim(subline)),
  description   text not null default '' check (char_length(description) <= 4000),
  starts_at     timestamptz not null,
  ends_at       timestamptz not null,
  meet_link     text check (meet_link is null or (char_length(meet_link) <= 300 and meet_link ~ '^https://[^[:space:]]+$')),
  whatsapp_link text check (whatsapp_link is null or whatsapp_link ~ '^https://chat\.whatsapp\.com/[A-Za-z0-9]{10,40}$'),
  -- One of the site's own photos (public/img/website/<name>-1x.webp and -2x.webp).
  hero_image    text not null default 'hero' check (hero_image ~ '^[a-z0-9-]{2,40}$'),
  -- Up to three more scenes after the first: [{ "title", "text", "image" }].
  scenes        jsonb not null default '[]'::jsonb,
  status        text not null default 'draft' check (status in ('draft', 'open', 'closed', 'past')),
  published     boolean not null default false,
  created_by    uuid,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (ends_at > starts_at and ends_at <= starts_at + interval '7 days')
);
alter table public.events enable row level security;
revoke all on public.events from public, anon, authenticated;
create index events_upcoming on public.events (starts_at) where published and status = 'open';

-- The scenes field: an array of at most three { title, text, image } objects with short, plain values.
create function private.event_scenes_ok(p_scenes jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(p_scenes) = 'array' and jsonb_array_length(p_scenes) <= 3
     and not exists (
       select 1 from jsonb_array_elements(p_scenes) x
        where jsonb_typeof(x) <> 'object'
           or (select count(*) from jsonb_object_keys(x) k where k not in ('title', 'text', 'image')) > 0
           or jsonb_typeof(x -> 'title') is distinct from 'string' or char_length(x ->> 'title') not between 1 and 80
           or jsonb_typeof(x -> 'text') is distinct from 'string' or char_length(x ->> 'text') > 200
           or jsonb_typeof(x -> 'image') is distinct from 'string' or (x ->> 'image') !~ '^[a-z0-9-]{2,40}$')
$$;
alter table public.events add constraint events_scenes_ok check (private.event_scenes_ok(scenes));

create table public.event_registrations (
  id             uuid primary key default gen_random_uuid(),
  event_key      text not null references public.events (key) on update cascade on delete cascade,
  first_name     text not null check (char_length(first_name) between 1 and 80 and first_name = btrim(first_name)),
  email          text not null check (char_length(email) <= 254 and email = lower(btrim(email))
                                      and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  whatsapp       text not null check (whatsapp ~ '^\+[1-9][0-9]{7,14}$'),
  reminder_ok    boolean not null default false,
  contact_ok     boolean not null default false,
  source         text not null default 'web' check (source in ('web', 'import')),
  calendar_token uuid not null default gen_random_uuid() unique,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (event_key, email)
);
alter table public.event_registrations enable row level security;
revoke all on public.event_registrations from public, anon, authenticated;

-- What anyone may see of an event: never the two links.
create function private.event_public(e public.events)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'key', e.key, 'title', e.title, 'subline', e.subline, 'description', e.description,
    'starts_at', e.starts_at, 'ends_at', e.ends_at, 'hero_image', e.hero_image, 'scenes', e.scenes,
    'status', e.status,
    'ended', e.status in ('closed', 'past') or e.ends_at <= now())
$$;
revoke execute on function private.event_public(public.events) from public, anon, authenticated;

-- Upcoming: published, open and not yet ended, soonest first (the home page uses the first, About up to three).
create function public.public_events(p_limit integer default 3)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(private.event_public(e) order by e.starts_at, e.key), '[]'::jsonb)
    from (select * from public.events e
           where e.published and e.status = 'open' and e.ends_at > now()
           order by e.starts_at, e.key
           limit least(greatest(coalesce(p_limit, 3), 1), 10)) e
$$;
revoke execute on function public.public_events(integer) from public;
grant execute on function public.public_events(integer) to anon, authenticated;

create function public.next_event()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select public.public_events(1) -> 0
$$;
revoke execute on function public.next_event() from public;
grant execute on function public.next_event() to anon, authenticated;

-- One published event's page, whatever its status (a closed event's page says it has ended). Null when not found.
create function public.event_page(p_key text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select private.event_public(e) from public.events e where e.key = p_key and e.published
$$;
revoke execute on function public.event_page(text) from public;
grant execute on function public.event_page(text) to anon, authenticated;

create function public.register_event(
  p_event text, p_first_name text, p_email text, p_whatsapp text,
  p_reminder boolean default false, p_contact boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event public.events;
  v_first text := btrim(regexp_replace(coalesce(p_first_name, ''), '\s+', ' ', 'g'));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_token uuid;
begin
  select * into v_event from public.events e where e.key = p_event;
  if not found or not v_event.published then
    raise exception 'event_not_found' using errcode = '22023';
  end if;
  if v_event.status <> 'open' or v_event.ends_at <= now() then
    raise exception 'event_closed' using errcode = '22023';
  end if;
  if char_length(v_first) not between 1 and 80
     or char_length(v_email) > 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or coalesce(p_whatsapp, '') !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'invalid_registration' using errcode = '22023';
  end if;
  insert into public.event_registrations as r (event_key, first_name, email, whatsapp, reminder_ok, contact_ok)
  values (p_event, v_first, v_email, p_whatsapp, coalesce(p_reminder, false), coalesce(p_contact, false))
  on conflict (event_key, email) do update
     set first_name = excluded.first_name, whatsapp = excluded.whatsapp, reminder_ok = excluded.reminder_ok,
         contact_ok = excluded.contact_ok, source = 'web', updated_at = now()
  returning r.calendar_token into v_token;
  return jsonb_build_object(
    'title', v_event.title, 'starts_at', v_event.starts_at, 'ends_at', v_event.ends_at,
    'meet_link', v_event.meet_link, 'whatsapp_link', v_event.whatsapp_link, 'token', v_token);
end
$$;
revoke execute on function public.register_event(text, text, text, text, boolean, boolean) from public, anon, authenticated;
grant execute on function public.register_event(text, text, text, text, boolean, boolean) to service_role;

create function public.event_calendar(p_event text, p_token uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
           'key', e.key, 'title', e.title, 'subline', e.subline, 'description', e.description,
           'starts_at', e.starts_at, 'ends_at', e.ends_at, 'meet_link', e.meet_link, 'whatsapp_link', e.whatsapp_link)
    from public.events e
    join public.event_registrations r on r.event_key = e.key and r.calendar_token = p_token
   where e.key = p_event and e.published
$$;
revoke execute on function public.event_calendar(text, uuid) from public, anon, authenticated;
grant execute on function public.event_calendar(text, uuid) to service_role;

-- Admin: every event of every Space the caller runs, with its links and registration count.
create function public.admin_events()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(private.event_public(e) || jsonb_build_object(
           'published', e.published, 'meet_link', e.meet_link, 'whatsapp_link', e.whatsapp_link,
           'count', (select count(*) from public.event_registrations r where r.event_key = e.key))
         order by e.starts_at desc, e.key), '[]'::jsonb)
    from public.events e
   where private.has_role(e.space_id, '{owner,admin}')
$$;
revoke execute on function public.admin_events() from public, anon;
grant execute on function public.admin_events() to authenticated;

-- Create or edit an event. A new event goes in the WMT Space, as a draft unless p_fields says otherwise.
create function public.admin_save_event(p_key text, p_fields jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existing public.events;
  v_space uuid;
  v_row public.events;
begin
  if jsonb_typeof(p_fields) is distinct from 'object' then
    raise exception 'invalid_event' using errcode = '22023';
  end if;
  select * into v_existing from public.events e where e.key = p_key;
  v_space := coalesce(v_existing.space_id, (select s.id from public.spaces s where s.slug = 'wmt'));
  if v_space is null or not private.has_role(v_space, '{owner,admin}') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  begin
    insert into public.events as e
           (key, space_id, title, subline, description, starts_at, ends_at, meet_link, whatsapp_link,
            hero_image, scenes, status, published, created_by)
    values (p_key, v_space,
            btrim(coalesce(p_fields ->> 'title', '')),
            btrim(coalesce(p_fields ->> 'subline', '')),
            coalesce(p_fields ->> 'description', ''),
            (p_fields ->> 'starts_at')::timestamptz,
            (p_fields ->> 'ends_at')::timestamptz,
            nullif(btrim(coalesce(p_fields ->> 'meet_link', '')), ''),
            nullif(btrim(coalesce(p_fields ->> 'whatsapp_link', '')), ''),
            coalesce(nullif(p_fields ->> 'hero_image', ''), 'hero'),
            coalesce(p_fields -> 'scenes', '[]'::jsonb),
            coalesce(p_fields ->> 'status', 'draft'),
            coalesce((p_fields ->> 'published')::boolean, false),
            private.current_user_id())
    on conflict (key) do update
       set title = excluded.title, subline = excluded.subline, description = excluded.description,
           starts_at = excluded.starts_at, ends_at = excluded.ends_at, meet_link = excluded.meet_link,
           whatsapp_link = excluded.whatsapp_link, hero_image = excluded.hero_image, scenes = excluded.scenes,
           status = coalesce(p_fields ->> 'status', e.status),
           published = coalesce((p_fields ->> 'published')::boolean, e.published),
           updated_at = now()
    returning * into v_row;
  exception
    when check_violation or not_null_violation or invalid_datetime_format or datetime_field_overflow
         or invalid_text_representation then
      raise exception 'invalid_event' using errcode = '22023';
  end;
  return private.event_public(v_row) || jsonb_build_object('published', v_row.published,
    'meet_link', v_row.meet_link, 'whatsapp_link', v_row.whatsapp_link);
end
$$;
revoke execute on function public.admin_save_event(text, jsonb) from public, anon;
grant execute on function public.admin_save_event(text, jsonb) to authenticated;

-- Publish or unpublish, and open, close or mark past. A closed event leaves the home page and About's list.
create function public.admin_set_event(p_key text, p_published boolean default null, p_status text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.events;
begin
  select * into v_row from public.events e where e.key = p_key;
  if not found or not private.has_role(v_row.space_id, '{owner,admin}') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_status is not null and p_status not in ('draft', 'open', 'closed', 'past') then
    raise exception 'invalid_event' using errcode = '22023';
  end if;
  update public.events e
     set published = coalesce(p_published, e.published), status = coalesce(p_status, e.status), updated_at = now()
   where e.key = p_key
  returning * into v_row;
  return private.event_public(v_row) || jsonb_build_object('published', v_row.published);
end
$$;
revoke execute on function public.admin_set_event(text, boolean, text) from public, anon;
grant execute on function public.admin_set_event(text, boolean, text) to authenticated;

create function public.admin_event_registrations(p_event text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_space uuid := (select e.space_id from public.events e where e.key = p_event);
begin
  if v_space is null or not private.has_role(v_space, '{owner,admin}') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'event', p_event,
    'count', (select count(*) from public.event_registrations r where r.event_key = p_event),
    'registrations', coalesce((
      select jsonb_agg(jsonb_build_object(
               'first_name', r.first_name, 'email', r.email, 'whatsapp', r.whatsapp,
               'reminder_ok', r.reminder_ok, 'contact_ok', r.contact_ok, 'source', r.source,
               'created_at', r.created_at)
             order by r.created_at desc, r.email)
        from public.event_registrations r where r.event_key = p_event), '[]'::jsonb));
end
$$;
revoke execute on function public.admin_event_registrations(text) from public, anon;
grant execute on function public.admin_event_registrations(text) to authenticated;

-- Seed: the first event, with today's content (Reviewer, #27 20 Dec). Only where the WMT Space exists.
insert into public.events (key, space_id, title, subline, description, starts_at, ends_at, meet_link, whatsapp_link,
                           hero_image, scenes, status, published)
select 'goal-setting-night-2027', s.id, 'Goal-Setting Night',
       'Wednesday 30 December · 8:30pm WAT. Online and free.',
       E'One evening to plan your 2027, together.\n\nWe look back on 2026 honestly, set goals for Faith, Health, Learning and Work, and leave with the first week of daily actions ready to tick from 1 January.',
       '2026-12-30T19:30:00Z', '2026-12-30T20:30:00Z',
       'https://meet.google.com/jnr-knyb-wja', 'https://chat.whatsapp.com/GOa5HllIyD5BNxTe30kqNe',
       'gsn-hero',
       '[{"title": "Look back on 2026", "text": "An honest hour on what worked, what didn’t, and why.", "image": "gsn-reflect"},
         {"title": "Plan 2027 together", "text": "Set your goals for Faith, Health, Learning and Work, with people setting theirs beside you.", "image": "gsn-together"},
         {"title": "Start on 1 January", "text": "Leave with your first week of daily actions, ready to tick.", "image": "gsn-dawn"}]'::jsonb,
       'open', true
  from public.spaces s
 where s.slug = 'wmt'
on conflict (key) do nothing;
