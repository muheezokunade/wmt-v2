-- FOCUS part 3 (Claude 4; plan be67dc81, pictures 47d4ee1c approved by Muheez on #830 26 Dec 18:48): a plan to finish
-- the Qur'an. One reading of kind 'plan' per member: from her khatm place to the end of the Mushaf, by This Ramadan, in
-- 30 days, or by a date she chooses.
--
-- The plan never writes a page. Her khatm place moves only as it does now (the reader's sessions, "Log pages read
-- elsewhere"), and the plan reads it: what's left, and the counting days left, give today's pages. So a double tap, two
-- phones, reading ahead, going back a page, reading outside the plan, stopping it or starting another khatm can never
-- make her place jump or go backwards because of the plan (Reviewer, 18:49).
--   * Today's pages are set when the day starts: the pages left at the start of today over the counting days left,
--     rounded up, and they don't move with what's read today. In five parts after the prayers: 4, 4, 3, 3, 3 for 17.
--   * This Ramadan follows private.ramadan_periods by its hijri year each time, so a start the moon moves moves the plan.
--     It and By a date keep their end; an excused day shares its pages over the days left. In 30 days moves its end a
--     day later for each excused day, as a challenge does. Nobody else sees any of it.
--   * Finishing today's pages ticks her linked action once, before the lock, as the night's list does.

-- 1. The plan's own columns on a reading --------------------------------------------------------------------------
alter table public.quran_readings
  add column plan_from_page smallint check (plan_from_page between 1 and 604),
  add column plan_from_total integer check (plan_from_total >= 0),
  add column plan_finish text check (plan_finish in ('ramadan', 'days', 'date')),
  -- This Ramadan with "Start today": it began on starts_on, not on 1 Ramadan.
  add column plan_now boolean not null default false,
  -- The day the member's plan was finished: it ticks that day only, then lets another begin without Stop.
  add column plan_finished_on date,
  add constraint quran_readings_plan_shape check (kind <> 'plan' or (owner_id is not null and plan_from_page is not null
    and plan_from_total is not null and plan_finish is not null and moves_khatm
    and (plan_finish <> 'ramadan' or ramadan_year is not null) and (plan_finish = 'ramadan' or ends_on is not null)));
-- One running plan per member.
create unique index quran_readings_one_plan on public.quran_readings (space_id, owner_id) where kind = 'plan' and ended_at is null;

-- 2. The numbers -------------------------------------------------------------------------------------------------
-- Her pages so far (all of them, as my_quran_progress counts), and how many today.
create function private.plan_pages(p_space uuid, p_user uuid, p_day date, out total integer, out today integer)
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(d.pages), 0)::integer, coalesce(max(d.pages) filter (where d.day = p_day), 0)::integer
    from public.quran_reading_days d where d.space_id = p_space and d.user_id = p_user and d.day <= p_day
$$;

-- The member's plan's first and last day. This Ramadan: from 1 Ramadan, read from private.ramadan_periods each time
-- (so a start the moon moves moves the plan), or from the day it began if they began during Ramadan or pressed Start
-- today. In 30 days: a day later for every excused day inside it, those ahead included, so the pages a day stay even
-- (Reviewer, 19:43 1 and 4).
create function private.plan_days(r public.quran_readings, p_day date, out first_day date, out last_day date)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_start date; v_end date; n integer; k integer := 0;
begin
  if r.plan_finish = 'ramadan' then
    select p.starts_on, p.ends_on into v_start, v_end from private.ramadan_periods p where p.hijri_year = r.ramadan_year;
    first_day := case when r.plan_now then least(r.starts_on, v_start) else greatest(r.starts_on, v_start) end;
    last_day := v_end;
  else
    first_day := r.starts_on;
    last_day := r.ends_on;
    if r.plan_finish = 'days' then
      loop
        select count(*)::integer into n from generate_series(r.starts_on, last_day, interval '1 day') g where private.is_excused(r.owner_id, g::date);
        exit when r.ends_on + n = last_day or k > 60;
        last_day := r.ends_on + n; k := k + 1;
      end loop;
    end if;
  end if;
end $$;

-- The day's number: for "In 30 days", only the days that count; for the others, the calendar day.
create function private.plan_day_no(r public.quran_readings, p_first date, p_day date)
returns integer language sql stable security definer set search_path = '' as $$
  select case when r.plan_finish = 'days'
              then (select count(*)::integer from generate_series(p_first, p_day, interval '1 day') g where not private.is_excused(r.owner_id, g::date))
              else p_day - p_first + 1 end
$$;

-- Today's pages, set at the start of today: what was left then, from where the member is now, over the counting days
-- left (excused days don't count), rounded up. Five parts after the prayers: the pages shared out, the larger first.
-- After the finish day: `over`, with no pages and no tick. An excused day: `excused`, with no pages; reading still
-- counts. `heavy` when a day's pages are more than twice what was planned, so the screen can offer a later finish day.
create function private.plan_today(r public.quran_readings, p_day date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_first date; v_last date;
  v_total integer; v_today integer;
  v_page integer; v_from integer; v_left integer; v_days integer; v_share integer; v_planned integer;
  v_done integer; v_parts jsonb := '[]'::jsonb; v_at integer; k integer; v_size integer;
  v_start_page smallint;
  v_base jsonb;
  v_counting integer;
begin
  select first_day, last_day into v_first, v_last from private.plan_days(r, p_day);
  select total, today into v_total, v_today from private.plan_pages(r.space_id, r.owner_id, p_day);
  select coalesce(q.start_page, 1) into v_start_page from (select 1) one
    left join public.quran_profiles q on q.space_id = r.space_id and q.user_id = r.owner_id;
  v_page := 1 + mod(v_start_page - 1 + v_total, 604);                 -- the member's khatm place now (the next page)
  v_done := v_total - r.plan_from_total;                               -- pages read since the plan began
  v_today := greatest(0, least(v_today, v_done));                      -- today's, within the plan
  v_from := 1 + mod(v_start_page - 1 + v_total - v_today, 604);       -- where today began
  -- "In 30 days" counts only the days that count: excused days move the end, not the pages, so it's planned over 30 and
  -- its days read "Day 12 of 30" (Reviewer, #830 27 Dec 00:42 1). The other kinds keep their calendar days.
  v_counting := case when r.plan_finish = 'days'
                  then (select count(*)::integer from generate_series(v_first, v_last, interval '1 day') g where not private.is_excused(r.owner_id, g::date))
                  else v_last - v_first + 1 end;
  v_planned := ceil((604 - r.plan_from_page + 1)::numeric / greatest(1, v_counting))::integer;
  v_base := jsonb_build_object('page', v_page, 'left', 604 - v_page + 1, 'first_day', v_first, 'last_day', v_last,
    'days', v_counting, 'planned', v_planned, 'finished_on', r.plan_finished_on);
  if r.plan_finished_on is not null or v_done >= 604 - r.plan_from_page + 1 then
    return v_base || jsonb_build_object('finished', true, 'left', 0, 'finished_on', coalesce(r.plan_finished_on, p_day));
  end if;
  if p_day < v_first then
    v_days := (select count(*) from generate_series(v_first, v_last, interval '1 day') g where not private.is_excused(r.owner_id, g::date));
    return v_base || jsonb_build_object('finished', false, 'waiting', true,
      'share', ceil((604 - v_page + 1)::numeric / greatest(v_days, 1))::integer);
  end if;
  if p_day > v_last then
    return v_base || jsonb_build_object('finished', false, 'over', true, 'day_no', v_counting);
  end if;
  if private.is_excused(r.owner_id, p_day) then
    return v_base || jsonb_build_object('finished', false, 'excused', true, 'day_no', private.plan_day_no(r, v_first, p_day), 'read', v_today);
  end if;
  v_left := 604 - v_from + 1;
  v_days := (select count(*) from generate_series(p_day, v_last, interval '1 day') g where not private.is_excused(r.owner_id, g::date));
  v_share := least(v_left, ceil(v_left::numeric / greatest(v_days, 1))::integer);
  -- After the prayers: five parts, the larger first; with fewer than five pages, one part for each page, spread over the
  -- day (1: Fajr; 2: Fajr and Maghrib; 3: Fajr, Asr, Isha; 4: Fajr, Dhuhr, Maghrib, Isha). No part ever has 0 pages.
  if r.split_by_prayer and v_share > 0 then
    v_at := v_from;
    for k in 1 .. least(5, v_share) loop
      v_size := case when v_share >= 5 then v_share / 5 + case when k <= mod(v_share, 5) then 1 else 0 end else 1 end;
      v_parts := v_parts || jsonb_build_object('n', k, 'from', v_at, 'to', v_at + v_size - 1, 'pages', v_size,
        'prayer', (case least(5, v_share)
                     when 1 then array['fajr'] when 2 then array['fajr', 'maghrib'] when 3 then array['fajr', 'asr', 'isha']
                     when 4 then array['fajr', 'dhuhr', 'maghrib', 'isha'] else array['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] end)[k],
        'read', greatest(0, least(v_size, v_from + v_today - v_at)));
      v_at := v_at + v_size;
    end loop;
  end if;
  return v_base || jsonb_build_object(
    'finished', false, 'waiting', false, 'over', false, 'excused', false,
    'day_no', private.plan_day_no(r, v_first, p_day), 'from', v_from, 'share', v_share, 'read', least(v_today, v_share),
    'heavy', v_share > 2 * v_planned, 'parts', v_parts);
end $$;

-- 3. What the app reads -----------------------------------------------------------------------------------------
create function public.my_quran_plan(p_space uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  v_day date;
  r public.quran_readings;
  v_page integer;
  v_year smallint; v_rs date; v_re date;
  v_total integer; v_today integer; v_start smallint;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  v_day := private.quran_day(p_space, u);
  select * into r from public.quran_readings where space_id = p_space and owner_id = u and kind = 'plan' and ended_at is null;
  select total, today into v_total, v_today from private.plan_pages(p_space, u, v_day);
  select coalesce(q.start_page, 1) into v_start from (select 1) one left join public.quran_profiles q on q.space_id = p_space and q.user_id = u;
  v_page := 1 + mod(v_start - 1 + v_total, 604);
  -- The next Ramadan that hasn't ended: expected dates, which the moon may move.
  select p.hijri_year, p.starts_on, p.ends_on into v_year, v_rs, v_re from private.ramadan_periods p
   where p.ends_on >= v_day order by p.starts_on limit 1;
  return jsonb_build_object(
    'day', v_day, 'page', v_page, 'left', 604 - v_page + 1,
    'ramadan', case when v_year is null then null else jsonb_build_object('year', v_year, 'starts_on', v_rs, 'ends_on', v_re,
                 'days', v_re - greatest(v_rs, v_day) + 1, 'started', v_day >= v_rs) end,
    'plan', case when r.id is null then null else jsonb_build_object(
      'id', r.id, 'finish', r.plan_finish, 'split', r.split_by_prayer, 'action', r.action_series,
      'from_page', r.plan_from_page, 'starts_on', r.starts_on) || private.plan_today(r, v_day) end,
    'action_title', (select t.title from public.tasks t where t.series_id = r.action_series and t.owner_id = u order by t.effective_from desc limit 1),
    -- Their own Qur'an actions, to choose one that the day's pages tick (Reviewer, #830 27 Dec 00:42): current actions of
    -- theirs whose name, or whose goal's name, is about the Qur'an. None is chosen for them.
    'actions', (select coalesce(jsonb_agg(jsonb_build_object('series', x.series_id, 'title', x.title) order by x.title), '[]'::jsonb)
                  from (select distinct on (t.series_id) t.series_id, t.title
                          from public.tasks t left join public.goals g on g.id = t.goal_id
                         where t.space_id = p_space and t.owner_id = u and t.effective_to is null and t.builtin is null
                           and t.series_id is not null
                           and (t.title ~* '(qur|quran|koran|mushaf|juz|surah|ayah|ayat|tafsir|khatm)' or g.title ~* '(qur|quran|koran)')
                         order by t.series_id, t.effective_from desc) x));
end $$;

-- 4. Start, change, stop ----------------------------------------------------------------------------------------
create function public.start_quran_plan(p_space uuid, p_finish text, p_date date default null, p_now boolean default false,
  p_split boolean default false, p_action uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  v_day date;
  v_total integer; v_today integer; v_start smallint; v_page integer;
  v_year smallint; v_rs date;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  if p_finish not in ('ramadan', 'days', 'date') then raise exception 'invalid_finish' using errcode = '22023'; end if;
  if p_action is not null and not exists (select 1 from public.tasks t where t.series_id = p_action and t.space_id = p_space and t.owner_id = u) then
    raise exception 'not_your_action' using errcode = '42501';
  end if;
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  -- A finished plan makes way by itself (it stays, ended, for "You finished").
  update public.quran_readings set ended_at = private.rules_now()
   where space_id = p_space and owner_id = u and kind = 'plan' and ended_at is null and plan_finished_on is not null;
  if exists (select 1 from public.quran_readings where space_id = p_space and owner_id = u and kind = 'plan' and ended_at is null) then
    raise exception 'plan_running' using errcode = 'P0001';
  end if;
  v_day := private.quran_day(p_space, u);
  select total, today into v_total, v_today from private.plan_pages(p_space, u, v_day);
  select coalesce(q.start_page, 1) into v_start from (select 1) one left join public.quran_profiles q on q.space_id = p_space and q.user_id = u;
  -- The plan begins where today began, so what she has already read today counts towards today's pages; unless she
  -- reached the end of the Mushaf today, when another khatm begins where she is now (page 1).
  v_page := 1 + mod(v_start - 1 + v_total - v_today, 604);
  if v_page + v_today >= 605 then v_page := 1 + mod(v_start - 1 + v_total, 604); v_today := 0; end if;
  if p_finish = 'ramadan' then
    select p.hijri_year, p.starts_on into v_year, v_rs from private.ramadan_periods p where p.ends_on >= v_day order by p.starts_on limit 1;
    if v_year is null then raise exception 'no_ramadan' using errcode = '22023'; end if;
  elsif p_finish = 'date' and (p_date is null or p_date < v_day or p_date > v_day + 730) then
    raise exception 'invalid_date' using errcode = '22023';
  end if;
  insert into public.quran_readings (space_id, owner_id, kind, from_ayah, to_ayah, starts_on, ends_on, ramadan_year,
    split_by_prayer, moves_khatm, action_series, plan_from_page, plan_from_total, plan_finish, plan_now)
  select p_space, u, 'plan', (select min(a.n) from private.quran_ayahs a where a.page = v_page), 6236,
    v_day,
    case p_finish when 'days' then v_day + 29 when 'date' then p_date end,
    v_year, coalesce(p_split, false), true, p_action, v_page, v_total - v_today, p_finish, p_finish = 'ramadan' and coalesce(p_now, false);
  return public.my_quran_plan(p_space);
end $$;

-- "Start today" on a plan waiting for 1 Ramadan: one step, so a failure leaves the waiting plan as it was (Reviewer,
-- #830 27 Dec 00:42 5). It keeps the plan's choices (after the prayers, the linked action).
create function public.start_quran_plan_today(p_space uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  u uuid := private.current_user_id();
  w public.quran_readings;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  select * into w from public.quran_readings
   where space_id = p_space and owner_id = u and kind = 'plan' and ended_at is null and plan_finished_on is null
     and plan_finish = 'ramadan' and not plan_now;
  if w.id is null or not coalesce((private.plan_today(w, private.quran_day(p_space, u)) ->> 'waiting')::boolean, false) then
    raise exception 'not_waiting' using errcode = 'P0001';
  end if;
  update public.quran_readings set ended_at = private.rules_now() where id = w.id;
  return public.start_quran_plan(p_space, 'ramadan', null, true, w.split_by_prayer, w.action_series);
end $$;

-- Change the finish day: a later day makes each day lighter. What's read stays read.
create function public.change_quran_plan_finish(p_space uuid, p_date date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := private.current_user_id(); v_day date;
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  v_day := private.quran_day(p_space, u);
  if p_date is null or p_date < v_day or p_date > v_day + 730 then raise exception 'invalid_date' using errcode = '22023'; end if;
  update public.quran_readings set plan_finish = 'date', ends_on = p_date, ramadan_year = null,
         starts_on = least(starts_on, v_day)
   where space_id = p_space and owner_id = u and kind = 'plan' and ended_at is null;
  if not found then raise exception 'no_plan' using errcode = 'P0001'; end if;
  return public.my_quran_plan(p_space);
end $$;

-- Stop it. Her khatm place stays where it is.
create function public.stop_quran_plan(p_space uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := private.current_user_id();
begin
  if not private.can_use_quran(p_space) then raise exception 'quran_not_available' using errcode = '42501'; end if;
  perform 1 from public.memberships where space_id = p_space and user_id = u for no key update;
  update public.quran_readings set ended_at = private.rules_now()
   where space_id = p_space and owner_id = u and kind = 'plan' and ended_at is null;
  return public.my_quran_plan(p_space);
end $$;

-- 5. Today's pages read tick her linked action, once, before the lock ---------------------------------------------
-- Called after the reader's session and after "Log pages read elsewhere", which are the only ways her place moves.
create function private.tick_plan_action(p_space uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.quran_readings; v_day date; v_today jsonb; v_task uuid; v_now timestamptz := private.rules_now();
begin
  -- A refused tick must never lose the member's pages: this runs inside the save, so nothing here may undo it
  -- (Reviewer, 19:43 7). Two blocks, each caught on its own, so a refused tick can't undo the finish day either (20:21 4).
  begin
    select * into r from public.quran_readings where space_id = p_space and owner_id = p_user and kind = 'plan' and ended_at is null;
    if r.id is null then return; end if;
    v_day := private.quran_day(p_space, p_user);
    if r.plan_finished_on is not null and r.plan_finished_on <> v_day then return; end if;  -- finished on another day
    v_today := private.plan_today(r, v_day);
    -- Finishing ends the plan by itself, on that day.
    if (v_today ->> 'finished')::boolean and r.plan_finished_on is null then
      update public.quran_readings set plan_finished_on = v_day where id = r.id;
    end if;
  exception when others then
    raise warning 'quran_plan_finish_failed %', sqlstate;
    return;
  end;
  begin
    if r.action_series is null then return; end if;
    if coalesce((v_today ->> 'waiting')::boolean, false) or coalesce((v_today ->> 'over')::boolean, false)
       or coalesce((v_today ->> 'excused')::boolean, false) then return; end if;
    if not (coalesce((v_today ->> 'finished')::boolean, false) or (v_today ->> 'read')::integer >= (v_today ->> 'share')::integer) then return; end if;
    select t.id into v_task from private.tasks_on(p_space, p_user, v_day) t
     where t.series_id = r.action_series and not exists (select 1 from public.task_days d where d.task_id = t.id and d.day = v_day and d.done)
     limit 1;
    if v_task is not null and v_now < private.lock_at(p_space, p_user, v_day)
       and not exists (select 1 from private.overdue_items(p_space, p_user, v_now)) then
      perform public.set_task_done(v_task, v_day, true, gen_random_uuid());
    end if;
  exception when others then
    raise warning 'quran_plan_tick_failed %', sqlstate;
  end;
end $$;

drop function if exists pg_temp.patch(regprocedure, text, text);
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $p$
declare def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> 1 then
    raise exception 'QURAN-PLAN: % has changed; update this migration', p_fn;
  end if;
  execute replace(def, p_old, p_new);
end $p$;
select pg_temp.patch('public.complete_quran_reading(uuid, uuid, date, integer, integer, integer)'::regprocedure,
$o$    set pages = excluded.pages, reader_sessions = d.reader_sessions || p_session;
$o$,
$n$    set pages = excluded.pages, reader_sessions = d.reader_sessions || p_session;
  perform private.tick_plan_action(p_space, u);
$n$);
select pg_temp.patch('public.log_quran_pages(uuid, integer)'::regprocedure,
$o$  on conflict (space_id, user_id, day) do update set pages = excluded.pages;
$o$,
$n$  on conflict (space_id, user_id, day) do update set pages = excluded.pages;
  perform private.tick_plan_action(p_space, u);
$n$);
drop function pg_temp.patch(regprocedure, text, text);

revoke execute on function private.plan_pages(uuid, uuid, date), private.plan_days(public.quran_readings, date),
  private.plan_today(public.quran_readings, date), private.tick_plan_action(uuid, uuid),
  private.plan_day_no(public.quran_readings, date, date) from public, anon, authenticated;
revoke execute on function public.my_quran_plan(uuid), public.start_quran_plan(uuid, text, date, boolean, boolean, uuid),
  public.change_quran_plan_finish(uuid, date), public.stop_quran_plan(uuid), public.start_quran_plan_today(uuid) from public, anon;
grant execute on function public.my_quran_plan(uuid), public.start_quran_plan(uuid, text, date, boolean, boolean, uuid),
  public.change_quran_plan_finish(uuid, date), public.stop_quran_plan(uuid), public.start_quran_plan_today(uuid) to authenticated;
