-- FOCUS-NIGHT, part 1 of Focus (Reviewer, #830 25 Dec 17:46 and 26 Dec 15:00; plan docs/design/focus-data-plan.md, be67dc81).
-- Tonight's recitation (Al-Mulk, As-Sajdah, the last two ayat of Al-Baqarah) and Friday's Al-Kahf, read one ayah at a time,
-- each finished part with the time it was read, and the matching daily action ticked when the list is done.
-- Only part 1's tables: a reading and its marks, the ayah reference, and the reading days' other_pages. The rules (c434):
--   * Al-Kahf and Al-Mulk never move the khatm place: their pages go to quran_reading_days.other_pages, which
--     my_quran_progress doesn't count; only a 'plan' reading may move it (part 3), and a check refuses it on any other kind.
--   * Nothing goes back to zero: a mark is how far she read today; a day not read is a day with less read.
--   * Readings store ayah numbers, never words. The text comes only from the source, as the reader shows it.
-- Behind a build switch in the app (VITE_FOCUS_NIGHT); with it off nothing calls these.
-- Opened to people one at a time (Muheez, 2 January 2027): only who is in private.focus_night_people, until
-- private.focus_night_settings.everyone is true. To anyone else my_focus_night answers null and the app shows nothing.

-- 1. The ayah reference: ayah number (1 to 6236) to surah, ayah, page and juz, from the metadata the app ships
--    (scripts/quran/ayah-reference.mjs prints the arrays; src/lib/quranAyahReference.test.ts checks they still agree).
create table private.quran_ayahs (
  n smallint primary key check (n between 1 and 6236),
  surah smallint not null check (surah between 1 and 114),
  ayah smallint not null check (ayah >= 1),
  page smallint not null check (page between 1 and 604),
  juz smallint not null check (juz between 1 and 30),
  unique (surah, ayah)
);
revoke all on private.quran_ayahs from public, anon, authenticated;
do $$
declare
  surah_first int[] := array[1,8,294,494,670,790,955,1161,1236,1365,1474,1597,1708,1751,1803,1902,2030,2141,2251,2349,2484,2596,2674,2792,2856,2933,3160,3253,3341,3410,3470,3504,3534,3607,3661,3706,3789,3971,4059,4134,4219,4273,4326,4415,4474,4511,4546,4584,4613,4631,4676,4736,4785,4847,4902,4980,5076,5105,5127,5151,5164,5178,5189,5200,5218,5230,5242,5272,5324,5376,5420,5448,5476,5496,5552,5592,5623,5673,5713,5759,5801,5830,5849,5885,5910,5932,5949,5968,5994,6024,6044,6059,6080,6091,6099,6107,6126,6131,6139,6147,6158,6169,6177,6180,6189,6194,6198,6205,6208,6214,6217,6222,6226,6231];
  page_first int[] := array[1,8,13,24,32,37,45,56,65,69,77,84,91,96,101,109,113,120,127,134,142,149,153,161,171,177,184,189,194,198,204,210,218,223,227,232,238,241,245,253,256,260,264,267,272,277,282,289,290,294,303,309,316,323,331,339,346,355,364,371,377,385,394,402,409,415,426,434,442,447,451,459,467,474,480,488,494,500,505,508,513,517,520,527,531,538,545,553,559,568,573,580,585,588,595,599,607,615,621,628,634,641,648,656,664,669,672,675,679,683,687,693,701,706,711,715,720,727,734,740,747,753,760,765,773,778,783,790,798,808,817,825,834,842,849,858,863,871,880,884,891,900,908,914,920,927,932,936,941,947,955,966,977,985,992,998,1006,1012,1022,1028,1036,1042,1050,1059,1075,1085,1092,1098,1104,1110,1114,1118,1125,1133,1142,1150,1161,1169,1177,1186,1194,1201,1206,1213,1222,1230,1236,1242,1249,1256,1262,1267,1272,1276,1283,1290,1297,1304,1308,1315,1322,1329,1335,1342,1347,1353,1358,1365,1371,1379,1385,1390,1398,1407,1418,1426,1435,1443,1453,1462,1471,1479,1486,1493,1502,1511,1519,1527,1536,1545,1555,1562,1571,1582,1591,1601,1611,1619,1627,1634,1640,1649,1660,1666,1675,1683,1692,1700,1708,1713,1721,1726,1736,1742,1750,1756,1761,1769,1775,1784,1793,1803,1818,1834,1854,1873,1893,1908,1916,1928,1936,1944,1956,1966,1974,1981,1989,1995,2004,2012,2020,2030,2037,2047,2057,2068,2079,2088,2096,2105,2116,2126,2134,2145,2156,2161,2168,2175,2186,2194,2202,2215,2224,2238,2251,2262,2276,2289,2302,2315,2327,2346,2361,2386,2400,2413,2425,2436,2447,2462,2474,2484,2494,2508,2519,2528,2541,2556,2565,2574,2585,2596,2601,2611,2619,2626,2634,2642,2651,2660,2668,2674,2691,2701,2716,2733,2748,2763,2778,2792,2802,2812,2819,2823,2828,2835,2845,2850,2853,2858,2867,2876,2888,2899,2911,2923,2933,2952,2972,2993,3016,3044,3069,3092,3116,3139,3160,3173,3182,3195,3204,3215,3223,3236,3248,3258,3266,3274,3281,3288,3296,3303,3312,3323,3330,3337,3347,3355,3364,3371,3379,3386,3393,3404,3415,3425,3434,3442,3451,3460,3470,3481,3489,3498,3504,3515,3524,3534,3540,3549,3556,3564,3569,3577,3584,3588,3596,3607,3614,3621,3629,3638,3646,3655,3664,3672,3679,3691,3699,3705,3718,3733,3746,3760,3776,3789,3813,3840,3865,3891,3915,3942,3971,3987,3997,4013,4032,4054,4064,4069,4080,4090,4099,4106,4115,4126,4133,4141,4150,4159,4167,4174,4183,4192,4200,4211,4219,4230,4239,4248,4257,4265,4273,4283,4288,4295,4304,4317,4324,4336,4348,4359,4373,4386,4399,4415,4433,4454,4474,4487,4496,4506,4516,4525,4531,4539,4546,4557,4565,4575,4584,4593,4599,4607,4612,4617,4624,4631,4646,4666,4682,4706,4727,4750,4767,4785,4811,4829,4853,4874,4896,4920,4943,4971,4996,5030,5056,5079,5087,5094,5100,5105,5111,5116,5126,5130,5136,5143,5151,5156,5162,5169,5178,5186,5193,5200,5209,5218,5223,5230,5237,5242,5254,5268,5288,5314,5332,5359,5386,5416,5430,5448,5461,5476,5495,5514,5543,5571,5597,5617,5642,5673,5703,5729,5759,5799,5830,5853,5882,5909,5932,5959,5990,6016,6042,6068,6093,6119,6136,6152,6177,6194,6208,6222];
  juz_first int[] := array[1,149,260,386,517,641,751,900,1042,1201,1328,1479,1649,1803,2030,2215,2484,2674,2876,3215,3386,3564,3733,4090,4265,4511,4706,5105,5242,5673];
begin
  insert into private.quran_ayahs (n, surah, ayah, page, juz)
  select n, s, n - surah_first[s] + 1, p, j
    from generate_series(1, 6236) n
    cross join lateral (select max(i) as s from generate_subscripts(surah_first, 1) i where surah_first[i] <= n) a
    cross join lateral (select max(i) as p from generate_subscripts(page_first, 1) i where page_first[i] <= n) b
    cross join lateral (select max(i) as j from generate_subscripts(juz_first, 1) i where juz_first[i] <= n) c;
end $$;

-- 2. A reading, and how far she has read it each day.
create table public.quran_readings (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null,
  owner_id uuid,
  family_id uuid references public.buddy_families (id) on delete cascade,
  kind text not null check (kind in ('night', 'kahf', 'challenge', 'plan', 'family_khatm', 'last_ten')),
  from_ayah smallint not null check (from_ayah between 1 and 6236),
  to_ayah smallint not null check (to_ayah between 1 and 6236),
  starts_on date not null,
  ends_on date,
  ramadan_year smallint,
  days smallint[] check (days is null or days <@ array[1, 2, 3, 4, 5, 6, 7]::smallint[]),  -- ISO weekdays; null = every day
  split_by_prayer boolean not null default false,
  moves_khatm boolean not null default false,
  action_series uuid,
  position smallint not null default 0,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  check (from_ayah <= to_ayah),
  check (ends_on is null or ends_on >= starts_on),
  -- Al-Kahf and Al-Mulk never move the khatm place: only a plan may (c434).
  constraint quran_readings_only_a_plan_moves_khatm check (not moves_khatm or kind = 'plan'),
  constraint quran_readings_own_or_family check ((owner_id is not null) <> (family_id is not null)),
  foreign key (space_id, owner_id) references public.memberships (space_id, user_id) on delete cascade
);
create index quran_readings_owner on public.quran_readings (space_id, owner_id) where ended_at is null;
create table public.quran_reading_marks (
  reading_id uuid not null references public.quran_readings (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  day date not null,
  upto_ayah smallint not null check (upto_ayah between 1 and 6236),
  read_at timestamptz,                 -- when the day's part was finished, for the timeline; null until then
  via text not null default 'reader' check (via in ('reader', 'logged')),
  updated_at timestamptz not null default now(),
  primary key (reading_id, user_id, day)
);
alter table public.quran_readings enable row level security;
alter table public.quran_reading_marks enable row level security;
revoke all on public.quran_readings, public.quran_reading_marks from public, anon, authenticated;
grant select on public.quran_readings, public.quran_reading_marks to authenticated;
create policy quran_readings_own on public.quran_readings for select to authenticated
  using (owner_id = (select private.current_user_id()));
create policy quran_reading_marks_own on public.quran_reading_marks for select to authenticated
  using (user_id = (select private.current_user_id()));

-- 3. Pages read through a reading that doesn't move the khatm: counted apart from 'pages' (my_quran_progress reads 'pages').
alter table public.quran_reading_days add column other_pages integer not null default 0 check (other_pages >= 0);

-- Who has it. Nobody until a one-off adds them; everyone once the setting says so.
create table private.focus_night_people (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  added_at timestamptz not null default now()
);
create table private.focus_night_settings (
  only_row boolean primary key default true check (only_row),
  everyone boolean not null default false
);
insert into private.focus_night_settings default values;
alter table private.focus_night_people enable row level security;
alter table private.focus_night_settings enable row level security;
revoke all on private.focus_night_people, private.focus_night_settings from public, anon, authenticated, service_role;
create function private.focus_night_open(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select s.everyone from private.focus_night_settings s), false)
      or exists (select 1 from private.focus_night_people p where p.user_id = p_user)
$$;
revoke all on function private.focus_night_open(uuid) from public, anon, authenticated;

-- 4. Tonight, as she sees it: each reading with how far she read it today and when she finished.
create function private.focus_reading(r public.quran_readings, p_user uuid, p_day date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', r.id, 'kind', r.kind, 'from', r.from_ayah, 'to', r.to_ayah,
    'upto', m.upto_ayah, 'read_at', m.read_at, 'marked_at', m.updated_at,
    'pages', (select count(distinct a.page) from private.quran_ayahs a where a.n between r.from_ayah and r.to_ayah))
    from (select 1) one
    left join public.quran_reading_marks m on m.reading_id = r.id and m.user_id = p_user and m.day = p_day
$$;
revoke all on function private.focus_reading(public.quran_readings, uuid, date) from public, anon, authenticated;

create function public.my_focus_night(p_space uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  v_day date;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if not private.focus_night_open(u) then return null; end if;
  v_day := private.member_date(p_space, u);
  return jsonb_build_object(
    'day', v_day,
    'friday', extract(isodow from v_day) = 5,
    'night', coalesce((select jsonb_agg(private.focus_reading(r, u, v_day) order by r.position)
                         from public.quran_readings r
                        where r.space_id = p_space and r.owner_id = u and r.kind = 'night' and r.ended_at is null), '[]'::jsonb),
    'kahf', (select private.focus_reading(r, u, v_day) from public.quran_readings r
              where r.space_id = p_space and r.owner_id = u and r.kind = 'kahf' and r.ended_at is null limit 1),
    'night_action', (select r.action_series from public.quran_readings r
                      where r.space_id = p_space and r.owner_id = u and r.kind = 'night' and r.ended_at is null limit 1),
    'kahf_action', (select r.action_series from public.quran_readings r
                     where r.space_id = p_space and r.owner_id = u and r.kind = 'kahf' and r.ended_at is null limit 1),
    -- Each linked action by its name ("Ticked on Today: Night recitation"), and her own actions to choose from.
    'night_action_title', (select t.title from public.quran_readings r join public.tasks t on t.series_id = r.action_series and t.owner_id = u
                            where r.space_id = p_space and r.owner_id = u and r.kind = 'night' and r.ended_at is null
                            order by t.effective_from desc limit 1),
    'kahf_action_title', (select t.title from public.quran_readings r join public.tasks t on t.series_id = r.action_series and t.owner_id = u
                           where r.space_id = p_space and r.owner_id = u and r.kind = 'kahf' and r.ended_at is null
                           order by t.effective_from desc limit 1),
    -- Whether each linked action is ticked today, so the finish page says "Ticked on Today" only when it is.
    'night_ticked', exists (select 1 from public.quran_readings r join private.tasks_on(p_space, u, v_day) t on t.series_id = r.action_series
                             join public.task_days d on d.task_id = t.id and d.day = v_day and d.done
                            where r.space_id = p_space and r.owner_id = u and r.kind = 'night' and r.ended_at is null),
    'kahf_ticked', exists (select 1 from public.quran_readings r join private.tasks_on(p_space, u, v_day) t on t.series_id = r.action_series
                            join public.task_days d on d.task_id = t.id and d.day = v_day and d.done
                           where r.space_id = p_space and r.owner_id = u and r.kind = 'kahf' and r.ended_at is null),
    -- c538 1: every action of hers that hasn't ended, whatever today's weekday (a Friday-only one on a Thursday, one that
    -- starts tomorrow, one set aside today), and always the ones already linked, so Save never drops a link unasked.
    'actions', coalesce((select jsonb_agg(jsonb_build_object('series', x.series_id, 'title', x.title) order by x.title)
                           from (select distinct on (t.series_id) t.series_id, t.title, t.effective_to from public.tasks t
                                  where t.space_id = p_space and t.owner_id = u and t.builtin is null and t.series_id is not null
                                  order by t.series_id, t.effective_from desc) x
                          where coalesce(x.effective_to, 'infinity') >= v_day
                             or x.series_id in (select r.action_series from public.quran_readings r
                                                 where r.space_id = p_space and r.owner_id = u and r.ended_at is null)), '[]'::jsonb),
    -- c538 2: when today closes (the group's own lock, on her clock), whether it has, and whether something overdue waits,
    -- so the setup and the finish page can say why an action wasn't ticked.
    'closes_at', to_char(private.lock_at(p_space, u, v_day) at time zone private.member_time_zone(p_space, u), 'HH24:MI'),
    'closed', private.rules_now() >= private.lock_at(p_space, u, v_day),
    'overdue', exists (select 1 from private.overdue_items(p_space, u, private.rules_now())));
end $$;

-- 5. Turning them on or off, and which of her daily actions each ticks (one of her own, or none).
create function public.set_focus_night(p_space uuid, p_night boolean, p_kahf boolean, p_night_action uuid default null,
  p_kahf_action uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  v_day date;
  v_now timestamptz := private.rules_now();
  a uuid;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if not private.focus_night_open(u) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  foreach a in array array_remove(array[p_night_action, p_kahf_action], null) loop
    if not exists (select 1 from public.tasks t where t.series_id = a and t.space_id = p_space and t.owner_id = u) then
      raise exception 'not_your_action' using errcode = '42501';
    end if;
  end loop;
  -- One at a time per member, so two phones can't both make tonight's list.
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  v_day := private.member_date(p_space, u);
  update public.quran_readings set ended_at = v_now
   where space_id = p_space and owner_id = u and ended_at is null
     and ((kind = 'night' and not p_night) or (kind = 'kahf' and not p_kahf));
  update public.quran_readings set action_series = case kind when 'night' then p_night_action else p_kahf_action end
   where space_id = p_space and owner_id = u and ended_at is null and kind in ('night', 'kahf');
  if p_night and not exists (select 1 from public.quran_readings where space_id = p_space and owner_id = u and kind = 'night' and ended_at is null) then
    insert into public.quran_readings (space_id, owner_id, kind, from_ayah, to_ayah, starts_on, position, action_series)
    select p_space, u, 'night', f.n, t.n, v_day, x.pos, p_night_action
      from (values (1, 67, 1, 30), (2, 32, 1, 30), (3, 2, 285, 286)) x (pos, surah, first, last)
      join private.quran_ayahs f on f.surah = x.surah and f.ayah = x.first
      join private.quran_ayahs t on t.surah = x.surah and t.ayah = x.last;
  end if;
  if p_kahf and not exists (select 1 from public.quran_readings where space_id = p_space and owner_id = u and kind = 'kahf' and ended_at is null) then
    insert into public.quran_readings (space_id, owner_id, kind, from_ayah, to_ayah, starts_on, days, action_series)
    select p_space, u, 'kahf', f.n, t.n, v_day, array[5]::smallint[], p_kahf_action
      from private.quran_ayahs f, private.quran_ayahs t where f.surah = 18 and f.ayah = 1 and t.surah = 18 and t.ayah = 110;
  end if;
  return public.my_focus_night(p_space);
end $$;

-- 6. She read up to this ayah. Never backwards; its new pages count as other_pages; finishing a part keeps the time; the
--    whole list, or Friday's Al-Kahf, finished ticks its action as the reader's does (before the lock, nothing overdue).
create function public.mark_focus_reading(p_space uuid, p_reading uuid, p_upto integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  r public.quran_readings;
  v_day date;
  v_now timestamptz := private.rules_now();
  v_before integer;
  v_pages integer;
  v_task uuid;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if not private.focus_night_open(u) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  select * into r from public.quran_readings
   where id = p_reading and space_id = p_space and owner_id = u and ended_at is null and kind in ('night', 'kahf');
  if not found then raise exception 'not_your_reading' using errcode = '42501'; end if;
  v_day := private.member_date(p_space, u);
  if r.days is not null and not (extract(isodow from v_day)::smallint = any (r.days)) then
    raise exception 'not_today' using errcode = '22023';
  end if;
  if p_upto is null or p_upto < r.from_ayah or p_upto > r.to_ayah then raise exception 'invalid_ayah' using errcode = '22023'; end if;
  select m.upto_ayah into v_before from public.quran_reading_marks m where m.reading_id = r.id and m.user_id = u and m.day = v_day;
  v_before := coalesce(v_before, r.from_ayah - 1);
  if p_upto <= v_before then return public.my_focus_night(p_space); end if;

  insert into public.quran_reading_marks as m (reading_id, user_id, day, upto_ayah, read_at, via, updated_at)
  values (r.id, u, v_day, p_upto, case when p_upto = r.to_ayah then v_now end, 'reader', v_now)
  on conflict (reading_id, user_id, day) do update
    set upto_ayah = greatest(m.upto_ayah, excluded.upto_ayah), read_at = coalesce(m.read_at, excluded.read_at), updated_at = excluded.updated_at;

  -- Her new pages, apart from the khatm's.
  select count(distinct a.page) into v_pages from private.quran_ayahs a
   where a.n between v_before + 1 and p_upto
     and not exists (select 1 from private.quran_ayahs b where b.n between r.from_ayah and v_before and b.page = a.page);
  if v_pages > 0 then
    insert into public.quran_reading_days as d (space_id, user_id, day, pages, other_pages)
    values (p_space, u, v_day, 0, v_pages)
    on conflict (space_id, user_id, day) do update set other_pages = d.other_pages + excluded.other_pages;
  end if;

  -- The list (or Al-Kahf) finished today: tick its action, once.
  if p_upto = r.to_ayah and r.action_series is not null
     and (r.kind = 'kahf' or not exists (
       select 1 from public.quran_readings o
         left join public.quran_reading_marks m on m.reading_id = o.id and m.user_id = u and m.day = v_day
        where o.space_id = p_space and o.owner_id = u and o.kind = 'night' and o.ended_at is null and m.read_at is null)) then
    select t.id into v_task from private.tasks_on(p_space, u, v_day) t
     where t.series_id = r.action_series
       and not exists (select 1 from public.task_days d where d.task_id = t.id and d.day = v_day and d.done)
     limit 1;
    if v_task is not null and v_now < private.lock_at(p_space, u, v_day)
       and not exists (select 1 from private.overdue_items(p_space, u, v_now)) then
      -- A refused tick must never lose the member's reading: it's caught here, inside the save (Reviewer, 26 Dec 19:43 7).
      begin
        perform public.set_task_done(v_task, v_day, true, gen_random_uuid());
      exception when others then
        raise warning 'focus_night_tick_failed %', sqlstate;
      end;
    end if;
  end if;
  return public.my_focus_night(p_space);
end $$;

revoke all on function public.my_focus_night(uuid), public.set_focus_night(uuid, boolean, boolean, uuid, uuid),
  public.mark_focus_reading(uuid, uuid, integer) from public, anon;
grant execute on function public.my_focus_night(uuid), public.set_focus_night(uuid, boolean, boolean, uuid, uuid),
  public.mark_focus_reading(uuid, uuid, integer) to authenticated;

-- 7. Her data download has her readings and marks; deleting her account or membership deletes them (the keys above).
drop function if exists pg_temp.patch(regprocedure, text, text);
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $p$
declare
  def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'FOCUS-NIGHT: % has changed; update this migration', p_fn;
  end if;
  execute replace(def, p_old, p_new);
end $p$;
select pg_temp.patch('public.export_my_data()'::regprocedure,
$o$      ('quran_focus_notes',     'user_id = $1'),$o$,
$n$      ('quran_focus_notes',     'user_id = $1'),
      ('quran_readings',        'owner_id = $1'),
      ('quran_reading_marks',   'user_id = $1'),$n$);
drop function pg_temp.patch(regprocedure, text, text);
