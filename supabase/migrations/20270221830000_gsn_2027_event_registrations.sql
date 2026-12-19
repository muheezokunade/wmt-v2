-- GSN-2027 (#27, Reviewer 19 Dec 22:45): registrations for the 2027 Goal-Setting Night page at /2027.
--
-- 1. public.event_registrations: one row per event and email (registering again updates it). RLS on and no table
--    access for anon or authenticated: the page writes through the registration Worker (rate-limited by address, the
--    same path as the season sign-up, G-14) and owners and admins read through admin_event_registrations.
-- 2. private.event_space(key): which Space an event belongs to. Only 'gsn-2027' (WMT) for now.
-- 3. public.register_event(...): service_role only (the Worker). Checks every field; one row per (event, email).
-- 4. public.admin_event_registrations(key): owners and admins of the event's Space, after their second sign-in step
--    (private.has_role already asks for it, F-10). Read-only.
-- No emails or messages are sent from any of this.

create table public.event_registrations (
  id           uuid primary key default gen_random_uuid(),
  event_key    text not null check (event_key ~ '^[a-z0-9-]{3,40}$'),
  first_name   text not null check (char_length(first_name) between 1 and 80 and first_name = btrim(first_name)),
  last_name    text not null check (char_length(last_name) between 1 and 80 and last_name = btrim(last_name)),
  email        text not null check (char_length(email) <= 254 and email = lower(btrim(email))
                                    and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  whatsapp     text not null check (whatsapp ~ '^\+[1-9][0-9]{7,14}$'),
  gender       text not null check (gender in ('brother', 'sister')),
  pillars      text[] not null check (cardinality(pillars) between 1 and 2
                                      and pillars <@ array['faith', 'health', 'learning', 'work']::text[]),
  reminder_ok  boolean not null default false,
  contact_ok   boolean not null default false,
  source       text not null default 'web' check (source in ('web', 'import')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (event_key, email)
);
alter table public.event_registrations enable row level security;
revoke all on public.event_registrations from public, anon, authenticated;

create function private.event_space(p_event text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.id from public.spaces s where p_event = 'gsn-2027' and s.slug = 'wmt'
$$;
revoke execute on function private.event_space(text) from public, anon, authenticated;

create function public.register_event(
  p_event text, p_first_name text, p_last_name text, p_email text, p_whatsapp text, p_gender text,
  p_pillars text[], p_reminder boolean default false, p_contact boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_first text := btrim(regexp_replace(coalesce(p_first_name, ''), '\s+', ' ', 'g'));
  v_last text := btrim(regexp_replace(coalesce(p_last_name, ''), '\s+', ' ', 'g'));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_pillars text[];
begin
  if private.event_space(p_event) is null then
    raise exception 'event_not_found' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct lower(btrim(x)) order by lower(btrim(x))), '{}') into v_pillars
    from unnest(coalesce(p_pillars, '{}')) x;
  if char_length(v_first) not between 1 and 80 or char_length(v_last) not between 1 and 80
     or char_length(v_email) > 254 or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
     or coalesce(p_whatsapp, '') !~ '^\+[1-9][0-9]{7,14}$'
     or coalesce(p_gender, '') not in ('brother', 'sister')
     or cardinality(v_pillars) not between 1 and 2
     or not v_pillars <@ array['faith', 'health', 'learning', 'work']::text[] then
    raise exception 'invalid_registration' using errcode = '22023';
  end if;
  insert into public.event_registrations as r
         (event_key, first_name, last_name, email, whatsapp, gender, pillars, reminder_ok, contact_ok)
  values (p_event, v_first, v_last, v_email, p_whatsapp, p_gender, v_pillars,
          coalesce(p_reminder, false), coalesce(p_contact, false))
  on conflict (event_key, email) do update
     set first_name = excluded.first_name, last_name = excluded.last_name, whatsapp = excluded.whatsapp,
         gender = excluded.gender, pillars = excluded.pillars, reminder_ok = excluded.reminder_ok,
         contact_ok = excluded.contact_ok, source = 'web', updated_at = now();
end
$$;
revoke execute on function public.register_event(text, text, text, text, text, text, text[], boolean, boolean)
  from public, anon, authenticated;
grant execute on function public.register_event(text, text, text, text, text, text, text[], boolean, boolean)
  to service_role;

create function public.admin_event_registrations(p_event text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_space uuid := private.event_space(p_event);
begin
  if v_space is null or not private.has_role(v_space, '{owner,admin}') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'event', p_event,
    'count', (select count(*) from public.event_registrations r where r.event_key = p_event),
    'registrations', coalesce((
      select jsonb_agg(jsonb_build_object(
               'first_name', r.first_name, 'last_name', r.last_name, 'email', r.email, 'whatsapp', r.whatsapp,
               'gender', r.gender, 'pillars', to_jsonb(r.pillars), 'reminder_ok', r.reminder_ok,
               'contact_ok', r.contact_ok, 'source', r.source, 'created_at', r.created_at)
             order by r.created_at desc, r.email)
        from public.event_registrations r where r.event_key = p_event), '[]'::jsonb));
end
$$;
revoke execute on function public.admin_event_registrations(text) from public, anon;
grant execute on function public.admin_event_registrations(text) to authenticated;
