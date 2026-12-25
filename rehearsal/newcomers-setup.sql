-- NEWCOMERS (Reviewer, #830 25 Dec 09:56, item 2): six made-up people who sign up on Saturday 26 December, on tonight's version,
-- from the Join page on, as the app and the registration Worker ask the database. Local throwaway database only.
--   all      does everything: Welcome with goals, ticks every action every evening
--   nogoals  Welcome up to the plan, then "Save and finish later" (no goals, rules never accepted); ticks the five prayers
--   noticks  Welcome with goals, never ticks
--   some     Welcome with goals, ticks every action on odd days and one action on even days
--   pays     as "all", and pays by transfer on day 2 (Monday 28 December)
--   never    as "all", never pays
-- No family and no buddy until 2 January, when a made-up owner puts all six in one new family and pairs them.
-- Run on a database made from tonight's 276 update files, in order:
--   psql -f rehearsal/newcomers-setup.sql; psql -f rehearsal/newcomers-welcome.sql; psql -f rehearsal/newcomers-days.sql
-- Then rehearsal.seen holds what each was told and did, and rehearsal.daily what Today read at 8am and 10:50pm.
\set ON_ERROR_STOP on
set client_min_messages = warning;
create schema if not exists rehearsal;
drop table if exists rehearsal.nc, rehearsal.seen, rehearsal.noted, rehearsal.daily cascade;
create table rehearsal.nc (n int primary key, kind text not null, id uuid not null default gen_random_uuid(), name text not null, gender text not null);
create table rehearsal.seen (at timestamptz, day date, n int, kind text, what text, detail text);
create table rehearsal.noted (id uuid primary key);
create table rehearsal.daily (at timestamptz, day date, n int, kind text, what text, v jsonb);
insert into rehearsal.nc (n, kind, name, gender) values
  (0, 'owner', 'Owner', 'brother'), (1, 'all', 'Test Ada', 'sister'), (2, 'nogoals', 'Test Bola', 'sister'), (3, 'noticks', 'Test Chidi', 'brother'),
  (4, 'some', 'Test Dayo', 'brother'), (5, 'pays', 'Test Efe', 'sister'), (6, 'never', 'Test Femi', 'brother');

create or replace function rehearsal.as_user(p_id uuid) returns void language sql as $$
  select set_config('request.jwt.claims', case when p_id is null then '' else json_build_object('sub', p_id, 'role', 'authenticated', 'aal', 'aal2')::text end, false) $$;
grant usage on schema rehearsal to authenticated;
grant all on all tables in schema rehearsal to authenticated;
create or replace function rehearsal.note(p_at timestamptz, p_n int, p_what text, p_detail text) returns void language sql as $$
  insert into rehearsal.seen select p_at, (p_at at time zone 'Africa/Lagos')::date, p_n, (select kind from rehearsal.nc where n = p_n), p_what, p_detail $$;

-- The owner: a made-up account, owner of WMT.
select set_config('wmt.test_now', '2026-12-20 09:00+00', false);
insert into auth.users (id, email, email_confirmed_at) select id, 'qa-new-' || n || '@example.test', now() from rehearsal.nc where n = 0;
update public.profiles set first_name = 'Owner', gender = 'brother', adult_confirmed_at = now(), time_zone = 'Africa/Lagos'
 where id = (select id from rehearsal.nc where n = 0);
insert into public.memberships (space_id, user_id, role, status) select (select id from public.spaces where slug = 'wmt'), id, 'owner', 'active'
  from rehearsal.nc where n = 0 on conflict do nothing;

-- Saturday 26 December, 10:00 Lagos: each saves a place on Join (the Worker calls register_website_season), then signs in by
-- email (Auth makes the account) and "Open the app" joins them (join_open_season).
select set_config('wmt.test_now', '2026-12-26 09:00+00', false);
do $$
declare r record; v_space uuid;
begin
  for r in select * from rehearsal.nc where n > 0 order by n loop
    perform public.register_website_season('2027', r.name, 'qa-new-' || r.n || '@example.test', '+2348100000' || lpad(r.n::text, 3, '0'),
      array['Pray on time', 'Fitness'], null);
    insert into auth.users (id, email, email_confirmed_at) values (r.id, 'qa-new-' || r.n || '@example.test', now());
    perform rehearsal.as_user(r.id);
    execute 'set local role authenticated';
    v_space := public.join_open_season('2027', null);
    execute 'reset role';
    perform rehearsal.as_user(null);
    perform rehearsal.note('2026-12-26 09:00+00', r.n, 'joined', v_space::text);
  end loop;
end $$;
