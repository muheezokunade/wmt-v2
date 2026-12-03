-- G-17: prayer times on Today's arc (07 App Spec C3). The member sets a city and a calculation
-- method (Settings; onboarding later); the app fetches the day's times for that city from the free
-- Aladhan API and caches them, falling back to the last cached times if the API is down. Only the
-- city, country and method leave WMT, never who the member is.

alter table public.profiles
  add column prayer_city text check (prayer_city is null or char_length(btrim(prayer_city)) between 2 and 80),
  add column prayer_country text check (prayer_country is null or char_length(btrim(prayer_country)) between 2 and 80),
  add column prayer_method smallint not null default 3 check (prayer_method between 0 and 23);   -- 3: Muslim World League

grant update (prayer_city, prayer_country, prayer_method) on public.profiles to authenticated;
