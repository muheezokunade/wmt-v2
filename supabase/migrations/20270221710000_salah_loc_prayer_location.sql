-- SALAH-LOC (Muheez, 18 Dec; Reviewer's 4:45pm note): prayer times from the phone's location.
-- The phone rounds its position to 2 decimals (about 1 km) before it leaves the phone; Aladhan works out the times from
-- that, and only the rounded position, the place's time zone and a short label are kept here, so the times follow the
-- member on every device. Never an exact position.
--
-- Its own table, not columns on profiles: profiles can be read by anyone who shares a Space with the member
-- (profiles_select), and a location is hers alone. She reads her own row; writes only through the two functions
-- below, on her own row. In "Download my data".
-- Typing a city in Settings deletes the row, so the city is used again. Deleting the account deletes it (cascade).

create table public.prayer_locations (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  -- numeric(5,2) and (6,2) can't hold more than 2 decimals: even a client that sent more is stored at about 1 km.
  lat numeric(5,2) not null check (lat between -90 and 90),
  lng numeric(6,2) not null check (lng between -180 and 180),
  label text not null default 'Near you' check (char_length(btrim(label)) between 2 and 80),
  -- The place's own time zone (Aladhan's meta.timezone), the clock its prayer times are on.
  tz text check (tz is null or tz ~ '^[A-Za-z_]+(/[A-Za-z0-9_+-]+){0,2}$'),
  updated_at timestamptz not null default now()
);
comment on table public.prayer_locations is
  'SALAH-LOC: where a member''s prayer times are worked out, rounded to 2 decimals (about 1 km) on the phone. Own row only.';

alter table public.prayer_locations enable row level security;
-- She reads her own row. Every write goes through the two functions below, which only ever touch the caller's own
-- row: members get no table-wide write grant at all (F19-R6; TRUNCATE isn't stopped by row-level security).
create policy prayer_locations_select on public.prayer_locations for select to authenticated
  using (user_id = (select private.current_user_id()));
revoke all on public.prayer_locations from public, anon, authenticated;
grant select on public.prayer_locations to authenticated;

-- "Use my location": keep her rounded position and the place's time zone. Rounded again here, whatever was sent.
create function public.save_prayer_location(p_lat numeric, p_lng numeric, p_tz text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  insert into public.prayer_locations as l (user_id, lat, lng, label, tz)
  values (v_user, round(p_lat, 2), round(p_lng, 2), 'Near you', nullif(btrim(p_tz), ''))
  on conflict (user_id) do update set lat = excluded.lat, lng = excluded.lng, label = excluded.label, tz = excluded.tz;
end;
$$;

-- "Stop using my location", or a city typed in Settings: her row goes, and her city is used again.
create function public.clear_prayer_location()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  delete from public.prayer_locations where user_id = v_user;
end;
$$;
revoke execute on function public.save_prayer_location(numeric, numeric, text), public.clear_prayer_location() from public, anon;
grant execute on function public.save_prayer_location(numeric, numeric, text), public.clear_prayer_location() to authenticated;

create trigger prayer_locations_touch before update on public.prayer_locations
  for each row execute function private.set_updated_at();

-- "Download my data": her prayer location too.
do $$
declare
  v_old text := pg_get_functiondef('public.export_my_data()'::regprocedure);
  v_new text := replace(v_old, '(''weekly_reviews'',        ''user_id = $1''),   -- G-WR',
    '(''weekly_reviews'',        ''user_id = $1''),   -- G-WR' || chr(10) || '      (''prayer_locations'',      ''user_id = $1''),   -- SALAH-LOC');
begin
  if v_new = v_old then raise exception 'export_my_data has changed: add prayer_locations to it by hand'; end if;
  execute v_new;
end $$;
