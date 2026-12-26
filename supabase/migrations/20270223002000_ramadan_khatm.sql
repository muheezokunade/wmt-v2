-- RAMADAN (Claude 4's plan, 26 Dec 22:33, accepted by the Reviewer at 22:35 with his answers and four additions).
-- A family's khatm for Ramadan: the 30 juz shared out, one juz at a time each, finished by name; and the last ten nights.
--
--   * The khatm is a quran_readings row of kind 'family_khatm' (family_id set, owner_id null), one a Ramadan for each
--     family. Its days always come from private.ramadan_periods by its hijri year, so a moved 1 Ramadan moves it.
--   * public.quran_khatm_juz: who has taken which juz, how far they have read, and when they finished. One row each time a
--     juz is taken (a member's own rows only, by RLS). Everyone else sees the juz only through my_ramadan, which says
--     "finished" with the name, "reading" with no name and no id, or "open". Never a date, an age or anything about who
--     took a juz that isn't finished (Reviewer, 22:35 1): the rows always come 1 to 30.
--   * One juz at a time (22:35 answer 1). Taking opens 7 days before the expected 1 Ramadan, and reading counts from 1
--     Ramadan (answer 2). A juz's pages count in other_pages, once each, as a challenge's do; the khatm place never moves
--     (answer 3).
--   * A juz with nothing read for 3 counting days (from the later of the day it was taken and 1 Ramadan, or from the day
--     after the last page read; their excused days don't count, and nothing is freed on one) opens again for the family.
--     What was read stays on the row. Nobody is told; only they see "This juz is open again". free_stale_juz() takes the
--     member's row lock, as mark_juz does, and looks again before freeing (22:35 2).
--   * Leaving or moving family: a finished juz stays finished with the name; an unfinished one is freed at once, and the
--     new family's khatm is theirs to join (22:35 3). A family of any size, one or two included (22:35 3 and 4).
--   * The last ten nights need no table: the 21st to the last night, each beginning at the Maghrib before its day.

-- The busy tables this update changes, taken together first (docs/engineering/busy-tables.md).
do $$
declare
  v_before text := current_setting('lock_timeout');
  v_until timestamptz := clock_timestamp() + interval '60 seconds';
begin
  loop
    begin
      perform set_config('lock_timeout', '2s', true);
      lock table public.memberships in access exclusive mode;
      lock table public.buddy_family_members in access exclusive mode nowait;
      exit;
    exception when lock_not_available then
      if clock_timestamp() > v_until then raise exception 'RAMADAN: the tables stayed in use too long; run this update again'; end if;
      perform pg_sleep(0.1);
    end;
  end loop;
  perform set_config('lock_timeout', v_before, true);
end $$;

-- 1. The khatm and its juz --------------------------------------------------------------------------------------------
create unique index quran_readings_one_family_khatm on public.quran_readings (family_id, ramadan_year) where kind = 'family_khatm';
alter table public.quran_readings
  add constraint quran_readings_family_khatm_shape check (kind <> 'family_khatm' or (family_id is not null and ramadan_year is not null));

create table public.quran_khatm_juz (
  id          uuid primary key default gen_random_uuid(),
  reading_id  uuid not null references public.quran_readings (id) on delete cascade,
  space_id    uuid not null references public.spaces (id) on delete cascade,
  -- Null only once the account is deleted: a finished juz stays finished, with no name.
  user_id     uuid references public.profiles (id) on delete set null,
  juz         smallint not null check (juz between 1 and 30),
  taken_at    timestamptz not null default now(),
  taken_on    date not null,                -- their day when they took it, for the 3 days; never shown to anyone else
  upto_page   smallint not null check (upto_page between 0 and 604),
  last_read_on date,
  finished_on date,
  freed_at    timestamptz,
  freed_why   text check (freed_why in ('stale', 'given', 'left')),
  check ((freed_at is null) = (freed_why is null)),
  check (finished_on is null or freed_at is null)
);
-- One taker for each juz (a finished juz included), and one open juz for each member, in a khatm.
create unique index quran_khatm_juz_one_taker on public.quran_khatm_juz (reading_id, juz) where freed_at is null;
create unique index quran_khatm_juz_one_each on public.quran_khatm_juz (reading_id, user_id) where freed_at is null and finished_on is null;
create index quran_khatm_juz_mine on public.quran_khatm_juz (space_id, user_id);
comment on table public.quran_khatm_juz is
  'RAMADAN: the juz of a family khatm, one row each time one is taken. The member''s own rows only; others only through my_ramadan (finished by name, never who took one that isn''t).';
alter table public.quran_khatm_juz enable row level security;
revoke all on public.quran_khatm_juz from public, anon, authenticated;
create policy quran_khatm_juz_own on public.quran_khatm_juz for select to authenticated using (user_id = private.current_user_id());
grant select on public.quran_khatm_juz to authenticated;

-- 2. The pieces ---------------------------------------------------------------------------------------------------------
-- A juz's pages as the app counts them (src/lib/quranIndex.ts juzPages): from the page it starts on to the page before
-- the next juz starts (604 for the last). From the Mushaf's own table, never typed.
create function private.juz_pages(p_juz integer, out from_page integer, out to_page integer)
language sql stable security definer set search_path = '' as $$
  select (select min(a.page) from private.quran_ayahs a where a.juz = p_juz),
         coalesce((select min(a.page) - 1 from private.quran_ayahs a where a.juz = p_juz + 1), 604)
$$;

-- The Ramadan a day belongs to: the one whose taking has opened (7 days before 1 Ramadan) and not ended; else the next.
create function private.ramadan_around(p_day date, out hijri_year smallint, out starts_on date, out ends_on date)
language sql stable security definer set search_path = '' as $$
  select p.hijri_year, p.starts_on, p.ends_on from private.ramadan_periods p where p.ends_on >= p_day order by p.starts_on limit 1
$$;

-- The day the 3 days start from, and whether 3 counting days have passed with nothing read (by their today).
create function private.juz_stale(j public.quran_khatm_juz, p_rs date, p_today date)
returns boolean language sql stable security definer set search_path = '' as $$
  select j.user_id is not null and not private.is_excused(j.user_id, p_today)
     and (select count(*) from generate_series(
            case when j.last_read_on is null then greatest(j.taken_on, p_rs) else j.last_read_on + 1 end, p_today - 1, interval '1 day') g
           where not private.is_excused(j.user_id, g::date)) >= 3
$$;

-- Frees a member's unfinished juz in any khatm that isn't their family's any more (left, moved, or no longer active).
create function private.free_juz_of_leaver(p_space uuid, p_user uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  update public.quran_khatm_juz j set freed_at = private.rules_now(), freed_why = 'left'
    from public.quran_readings r
   where r.id = j.reading_id and j.space_id = p_space and j.user_id = p_user and j.freed_at is null and j.finished_on is null
     and r.family_id is distinct from private.current_family(p_user, p_space);
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- 3. What the app reads -----------------------------------------------------------------------------------------------
create function public.my_ramadan(p_space uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  v_day date;
  rm record;
  v_family uuid;
  r public.quran_readings;
  mine public.quran_khatm_juz;
  v_from integer;
  v_to integer;
  v_juz jsonb;
  v_done integer;
  v_khatm jsonb;
  v_nights jsonb;
  v_days integer;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  v_day := private.member_date(p_space, u);
  select * into rm from private.ramadan_around(v_day);
  v_family := private.current_family(u, p_space);
  if rm.hijri_year is not null and v_family is not null then
    select * into r from public.quran_readings q
     where q.family_id = v_family and q.kind = 'family_khatm' and q.ramadan_year = rm.hijri_year and q.ended_at is null;
  end if;

  if r.id is not null then
    -- The 30 juz, always 1 to 30: finished with the name, reading with nothing more, or open.
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
             'juz', g.j,
             'state', case when f.id is not null then 'finished' when t.id is not null then 'reading' else 'open' end,
             'name', case when f.id is not null then coalesce(nullif(btrim(p.first_name), ''), 'A member') end)) order by g.j), '[]'::jsonb),
           count(f.id)
      into v_juz, v_done
      from generate_series(1, 30) g (j)
      left join public.quran_khatm_juz f on f.reading_id = r.id and f.juz = g.j and f.finished_on is not null
      left join public.profiles p on p.id = f.user_id
      left join public.quran_khatm_juz t on t.reading_id = r.id and t.juz = g.j and t.freed_at is null and t.finished_on is null;

    -- Their own juz: the one they are reading, or the last one freed while they waited (only they see it).
    select * into mine from public.quran_khatm_juz j
     where j.reading_id = r.id and j.user_id = u and j.finished_on is null
       and (j.freed_at is null or j.freed_why = 'stale')
     order by (j.freed_at is null) desc, j.freed_at desc limit 1;
    if mine.id is not null then select p.from_page, p.to_page into v_from, v_to from private.juz_pages(mine.juz) p; end if;

    v_khatm := jsonb_build_object(
      'id', r.id,
      'family', (select f.name from public.buddy_families f where f.id = r.family_id),
      'finished', v_done,
      'juz', v_juz,
      'mine', case when mine.id is null then null else jsonb_build_object(
          'juz', mine.juz, 'from', v_from, 'to', v_to, 'upto', greatest(mine.upto_page, v_from - 1),
          'freed', mine.freed_at is not null,
          'can_take_back', mine.freed_at is not null
             and not exists (select 1 from public.quran_khatm_juz o where o.reading_id = r.id and o.juz = mine.juz and o.freed_at is null)
             and not exists (select 1 from public.quran_khatm_juz o where o.reading_id = r.id and o.user_id = u and o.freed_at is null and o.finished_on is null)) end,
      'finished_by_me', (select coalesce(jsonb_agg(j.juz order by j.juz), '[]'::jsonb) from public.quran_khatm_juz j
                          where j.reading_id = r.id and j.user_id = u and j.finished_on is not null),
      -- Finished together: everyone who finished a juz, by name in alphabetical order, and no counts.
      'together', case when v_done = 30 then (
          select coalesce(jsonb_agg(x.name order by lower(x.name)), '[]'::jsonb) from (
            select distinct coalesce(nullif(btrim(p.first_name), ''), 'A member') as name
              from public.quran_khatm_juz j left join public.profiles p on p.id = j.user_id
             where j.reading_id = r.id and j.finished_on is not null) x) end);
  end if;

  if rm.hijri_year is not null then
    v_days := rm.ends_on - rm.starts_on + 1;
    -- Night n begins at the Maghrib before day n of Ramadan.
    select jsonb_agg(jsonb_build_object('night', n, 'evening_of', rm.starts_on + n - 2, 'odd', n % 2 = 1) order by n)
      into v_nights from generate_series(21, v_days) n;
  end if;

  return jsonb_build_object(
    'day', v_day,
    'ramadan', case when rm.hijri_year is null then null else jsonb_build_object(
      'year', rm.hijri_year, 'starts_on', rm.starts_on, 'ends_on', rm.ends_on,
      'days_to_go', greatest(rm.starts_on - v_day, 0),
      'day_no', case when v_day between rm.starts_on and rm.ends_on then v_day - rm.starts_on + 1 end,
      'taking_open', v_day >= rm.starts_on - 7) end,
    'family', (select f.name from public.buddy_families f where f.id = v_family),
    'khatm', v_khatm,
    'nights', coalesce(v_nights, '[]'::jsonb),
    'plan', public.my_quran_plan(p_space));
end $$;

-- 4. Starting, taking, reading, giving back ---------------------------------------------------------------------------
-- Any member of a family can start this Ramadan's khatm, from 7 days before 1 Ramadan. A second call gets the first.
create function public.start_family_khatm(p_space uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  v_day date;
  rm record;
  v_family uuid;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  v_day := private.member_date(p_space, u);
  v_family := private.current_family(u, p_space);
  if v_family is null then raise exception 'no_family' using errcode = 'P0001'; end if;
  select * into rm from private.ramadan_around(v_day);
  if rm.hijri_year is null or v_day < rm.starts_on - 7 then raise exception 'not_yet' using errcode = 'P0001'; end if;
  insert into public.quran_readings (space_id, family_id, kind, from_ayah, to_ayah, starts_on, ramadan_year, started_by)
  values (p_space, v_family, 'family_khatm', 1, 6236, rm.starts_on, rm.hijri_year, u)
  on conflict (family_id, ramadan_year) where kind = 'family_khatm' do nothing;
  return public.my_ramadan(p_space);
end $$;

-- The khatm a member may act in now: their family's, this Ramadan's, while taking is open.
create function private.my_khatm(p_space uuid, p_user uuid, p_reading uuid)
returns public.quran_readings language plpgsql stable security definer set search_path = '' as $$
declare
  r public.quran_readings;
  rm record;
  v_day date := private.member_date(p_space, p_user);
begin
  select * into rm from private.ramadan_around(v_day);
  select q.* into r from public.quran_readings q
   where q.id = p_reading and q.space_id = p_space and q.kind = 'family_khatm' and q.ended_at is null
     and q.family_id = private.current_family(p_user, p_space) and q.ramadan_year = rm.hijri_year
     and v_day >= rm.starts_on - 7;
  if r.id is null then raise exception 'not_your_khatm' using errcode = '42501'; end if;
  return r;
end $$;

create function public.take_juz(p_space uuid, p_reading uuid, p_juz integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  r public.quran_readings;
  pg record;
  v_mine public.quran_khatm_juz;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  -- The member's row lock first, then the juz (as mark_juz and free_stale_juz take them).
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  r := private.my_khatm(p_space, u, p_reading);
  if p_juz is null or p_juz not between 1 and 30 then raise exception 'invalid_juz' using errcode = '22023'; end if;
  if exists (select 1 from public.quran_khatm_juz j where j.reading_id = r.id and j.user_id = u and j.freed_at is null and j.finished_on is null) then
    raise exception 'one_at_a_time' using errcode = 'P0001';
  end if;
  select * into pg from private.juz_pages(p_juz);
  -- Their own earlier row for this juz, freed: taking it again carries on from where they were.
  select * into v_mine from public.quran_khatm_juz j
   where j.reading_id = r.id and j.user_id = u and j.juz = p_juz and j.freed_at is not null order by j.freed_at desc limit 1;
  begin
    if v_mine.id is not null then
      update public.quran_khatm_juz set freed_at = null, freed_why = null, taken_at = private.rules_now(),
             taken_on = private.member_date(p_space, u), last_read_on = null
       where id = v_mine.id;
    else
      insert into public.quran_khatm_juz (reading_id, space_id, user_id, juz, taken_at, taken_on, upto_page)
      values (r.id, p_space, u, p_juz, private.rules_now(), private.member_date(p_space, u), pg.from_page - 1);
    end if;
  exception when unique_violation then
    raise exception 'juz_taken' using errcode = 'P0001';
  end;
  return public.my_ramadan(p_space);
end $$;

-- Their own freed juz, if nobody else has taken it.
create function public.take_juz_back(p_space uuid, p_reading uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  v_juz integer;
begin
  select j.juz into v_juz from public.quran_khatm_juz j
   where j.reading_id = p_reading and j.space_id = p_space and j.user_id = u and j.freed_at is not null and j.finished_on is null
   order by j.freed_at desc limit 1;
  if v_juz is null then raise exception 'nothing_to_take_back' using errcode = 'P0001'; end if;
  return public.take_juz(p_space, p_reading, v_juz);
end $$;

create function public.give_back_juz(p_space uuid, p_reading uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  update public.quran_khatm_juz set freed_at = private.rules_now(), freed_why = 'given'
   where reading_id = p_reading and space_id = p_space and user_id = u and freed_at is null and finished_on is null;
  if not found then raise exception 'no_juz' using errcode = 'P0001'; end if;
  return public.my_ramadan(p_space);
end $$;

-- How far they have read in their juz: only forward, from 1 Ramadan. New pages count in other_pages once each; the khatm
-- place never moves. The last page finishes it.
create function public.mark_juz(p_space uuid, p_reading uuid, p_juz integer, p_upto_page integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  r public.quran_readings;
  j public.quran_khatm_juz;
  pg record;
  v_day date;
  v_rs date;
  v_before integer;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  r := private.my_khatm(p_space, u, p_reading);
  select * into j from public.quran_khatm_juz x
   where x.reading_id = r.id and x.user_id = u and x.juz = p_juz and x.freed_at is null and x.finished_on is null for update;
  if j.id is null then raise exception 'not_your_juz' using errcode = '42501'; end if;
  v_day := private.member_date(p_space, u);
  select p.starts_on into v_rs from private.ramadan_periods p where p.hijri_year = r.ramadan_year;
  if v_day < v_rs then raise exception 'not_started' using errcode = 'P0001'; end if;
  select * into pg from private.juz_pages(p_juz);
  if p_upto_page is null or p_upto_page < pg.from_page or p_upto_page > pg.to_page then raise exception 'invalid_page' using errcode = '22023'; end if;
  v_before := greatest(j.upto_page, pg.from_page - 1);
  if p_upto_page <= v_before then return public.my_ramadan(p_space); end if;
  update public.quran_khatm_juz set upto_page = p_upto_page, last_read_on = v_day,
         finished_on = case when p_upto_page = pg.to_page then v_day end
   where id = j.id;
  insert into public.quran_reading_days as d (space_id, user_id, day, pages, other_pages)
  values (p_space, u, v_day, 0, p_upto_page - v_before)
  on conflict (space_id, user_id, day) do update set other_pages = d.other_pages + excluded.other_pages;
  return public.my_ramadan(p_space);
end $$;

-- 5. The nightly job -----------------------------------------------------------------------------------------------------
-- Opens again every juz with nothing read for 3 counting days, and any held by someone no longer in the family. Each
-- under the member's row lock, as mark_juz takes it, and looked at again once it's held.
create function private.free_stale_juz()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  c record;
  j public.quran_khatm_juz;
  v_rs date;
  v_freed integer := 0;
begin
  for c in
    select x.id, x.space_id, x.user_id from public.quran_khatm_juz x where x.freed_at is null and x.finished_on is null order by x.id
  loop
    if c.user_id is not null then
      perform 1 from public.memberships where space_id = c.space_id and user_id = c.user_id for no key update;
    end if;
    select * into j from public.quran_khatm_juz x where x.id = c.id and x.freed_at is null and x.finished_on is null for update;
    continue when j.id is null;
    select p.starts_on into v_rs from public.quran_readings r join private.ramadan_periods p on p.hijri_year = r.ramadan_year
     where r.id = j.reading_id;
    if j.user_id is null
       or (select r.family_id from public.quran_readings r where r.id = j.reading_id) is distinct from private.current_family(j.user_id, j.space_id) then
      update public.quran_khatm_juz set freed_at = private.rules_now(), freed_why = 'left' where id = j.id;
      v_freed := v_freed + 1;
    elsif private.juz_stale(j, v_rs, private.member_date(j.space_id, j.user_id)) then
      update public.quran_khatm_juz set freed_at = private.rules_now(), freed_why = 'stale' where id = j.id;
      v_freed := v_freed + 1;
    end if;
  end loop;
  return v_freed;
end $$;

do $$
declare
  f regprocedure := 'private.a06_nightly(boolean, boolean)'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_new text;
begin
  v_new := replace(v_old, $o$  affected := private.a06_prune(p_apply, p_member_data);$o$,
$n$  affected := private.a06_prune(p_apply, p_member_data);
  -- RAMADAN: juz with nothing read for 3 counting days open again (in its own block, so it never stops the prune).
  if p_apply then
    begin
      perform private.free_stale_juz();
    exception when others then
      raise warning 'free_stale_juz_failed %', sqlstate;     -- no name or id: others read the logs
    end;
  end if;$n$);
  if v_new = v_old then raise exception 'a06_nightly has changed: add free_stale_juz by hand'; end if;
  execute v_new;
end $$;

-- Leaving the family, moving to another, or leaving the Space: their unfinished juz opens at once.
create function private.khatm_juz_on_leave()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.free_juz_of_leaver(coalesce(new.space_id, old.space_id), coalesce(new.user_id, old.user_id));
  return null;
end $$;
create trigger khatm_juz_family_left after update of left_on, family_id or delete on public.buddy_family_members
  for each row execute function private.khatm_juz_on_leave();
create trigger khatm_juz_membership_left after update of status or delete on public.memberships
  for each row when (old.status = 'active') execute function private.khatm_juz_on_leave();

revoke execute on function private.juz_pages(integer), private.ramadan_around(date), private.juz_stale(public.quran_khatm_juz, date, date),
  private.free_juz_of_leaver(uuid, uuid), private.my_khatm(uuid, uuid, uuid), private.free_stale_juz(), private.khatm_juz_on_leave()
  from public, anon, authenticated;
revoke execute on function public.my_ramadan(uuid), public.start_family_khatm(uuid), public.take_juz(uuid, uuid, integer),
  public.take_juz_back(uuid, uuid), public.give_back_juz(uuid, uuid), public.mark_juz(uuid, uuid, integer, integer) from public, anon;
grant execute on function public.my_ramadan(uuid), public.start_family_khatm(uuid), public.take_juz(uuid, uuid, integer),
  public.take_juz_back(uuid, uuid), public.give_back_juz(uuid, uuid), public.mark_juz(uuid, uuid, integer, integer) to authenticated;

-- 6. Their data download gets their own juz ----------------------------------------------------------------------------
drop function if exists pg_temp.patch(regprocedure, text, text);
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $p$
declare
  def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'RAMADAN: % has changed; update this migration', p_fn;
  end if;
  execute replace(def, p_old, p_new);
end $p$;
select pg_temp.patch('public.export_my_data()'::regprocedure,
$o$      ('quran_reading_people',  'user_id = $1'),$o$,
$n$      ('quran_reading_people',  'user_id = $1'),
      ('quran_khatm_juz',       'user_id = $1'),$n$);
drop function pg_temp.patch(regprocedure, text, text);
