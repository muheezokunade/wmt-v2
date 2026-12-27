-- FIRST-PRAYERS (Reviewer, #830 27 Dec 06:09, c582; Muheez: "make sure it doesn't happen again"). The five prayers are
-- added with effective_from = tomorrow and nobody is told. For a member whose days already counted, a list of 6 became
-- 11 overnight; two members did what they had set themselves, none of the prayers, and closed as missed on the prayers'
-- first day.
--
-- The rule: on the first day the prayers count for a member, prayers they haven't ticked can't make the day a missed one.
--
-- * The first day: the first day, in that Space, on which the prayers would count: built-in salah on, a prayer in their
--   list that day, and the day isn't free, on leave, fully paused, paused with every action (PAUSE-PRAYERS), excused, or
--   before their first counted day. Worked out from kept facts by private.is_first_prayer_day, never from "today", so
--   closing a day again gives the same answer. Someone back from a long pause who never had a counted day with prayers is
--   covered; so are 1 January's new joiners, whose first counted day is their first day with prayers.
-- * That day is judged with the prayers counted as usual, or on their own actions alone, whichever is better for the
--   member. An unticked prayer marked MUST isn't a missed MUST that day; an own MUST missed still is. With no actions of
--   their own, today's rule stays, except that the day is "nothing to do" instead of missed when no prayer is ticked.
--   A day missed because ticking was blocked stays missed. When both ways say missed, the usual numbers are kept, so the
--   missed-day page shows what the close stored.
-- * They're told that morning: one notice, and a quiet line on Today (my_day's prayers_first), that day only.
-- * Nothing else changes: the second day counts as always; coins, XP, the leaderboard, history and the missed-day page
--   follow what the close stored. Days already closed don't change unless they are closed again.

-- 1. Would the prayers count that day? ------------------------------------------------------------------------------
create function private.prayers_count_on(p_space uuid, p_user uuid, p_day date)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select coalesce((select s.salah_built_in from public.space_settings s where s.space_id = p_space), false)
     and exists (select 1 from public.tasks t
                  where t.space_id = p_space and t.owner_id = p_user and t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha')
                    and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to))
     and not exists (select 1 from public.free_days f where f.space_id = p_space and f.day = p_day)
     and not exists (select 1 from public.leave_days l
                      where l.space_id = p_space and l.user_id = p_user and l.day = p_day and l.status = 'booked')
     and not exists (select 1 from public.pauses pa
                      where pa.space_id = p_space and pa.user_id = p_user and pa.cancelled_at is null
                        and p_day between pa.start_day and pa.end_day)
     and private.counts_on(p_space, p_user, p_day)
     and not private.is_excused(p_user, p_day)
     -- PAUSE-PRAYERS: asked through action_paused, so this still works if that update is undone by itself.
     and not exists (select 1 from public.tasks t
                      where t.space_id = p_space and t.owner_id = p_user and t.builtin = 'fajr'
                        and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
                        and private.action_paused(p_space, p_user, t.series_id, p_day))
$$;
revoke all on function private.prayers_count_on(uuid, uuid, date) from public, anon, authenticated;

-- 2. Is this the member's first such day in this Space? From the day their prayers were first added; a day more than a
-- year after that is never the first. Cheapest first (Reviewer, #830 06:45: my_day asks it, and the morning sweep for
-- everyone): an earlier day that closed as counted, not excused, settles it with one index read; then the day itself; then
-- the day before; and only then a search, which starts at their first counted day (days before it never count).
create function private.is_first_prayer_day(p_space uuid, p_user uuid, p_day date)
returns boolean
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_from date;
  v_start date;
  d date;
begin
  select min(t.effective_from) into v_from from public.tasks t
   where t.space_id = p_space and t.owner_id = p_user and t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha');
  if v_from is null or p_day < v_from or p_day - v_from > 366 then return false; end if;
  if exists (select 1 from public.day_results r
              where r.space_id = p_space and r.user_id = p_user and r.day >= v_from and r.day < p_day
                and r.status in ('met', 'perfect', 'missed', 'pardoned')
                and not exists (select 1 from public.excused_periods e
                                 where e.user_id = p_user and e.starts_on <= r.day and r.day < coalesce(e.ended_early_on, e.ends_on))) then
    return false;
  end if;
  if not private.prayers_count_on(p_space, p_user, p_day) then return false; end if;
  if p_day - 1 >= v_from and private.prayers_count_on(p_space, p_user, p_day - 1) then return false; end if;
  -- Days before their first counted day never count (private.counts_on), so the search starts there.
  select greatest(v_from, coalesce(r.counts_from, v_from), case when r.since <= v_from then coalesce(r.first_day, v_from) else v_from end)
    into v_start
    from private.rules_first r
   where r.space_id = p_space and r.user_id = p_user
     and not exists (select 1 from public.onboarding o where o.space_id = p_space and o.user_id = p_user and o.from_old_app);
  d := coalesce(v_start, v_from);
  while d < p_day - 1 loop
    if private.prayers_count_on(p_space, p_user, d) then return false; end if;
    d := d + 1;
  end loop;
  return true;
end;
$$;
revoke all on function private.is_first_prayer_day(uuid, uuid, date) from public, anon, authenticated;

-- 3. How that day is judged.
create function private.day_status_of(p_total integer, p_done integer, p_must_missed boolean, p_standard integer, p_must_rule boolean)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
           when p_total = 0 then null
           when p_must_missed and p_must_rule then 'missed'
           when p_done = p_total then 'perfect'
           when p_done * 100 >= p_standard * p_total then 'met'
           else 'missed'
         end
$$;
revoke all on function private.day_status_of(integer, integer, boolean, integer, boolean) from public, anon, authenticated;

create function private.first_prayers_judge(p_space uuid, p_user uuid, p_day date)
returns table (status text, total integer, done integer, pct integer, must_missed boolean)
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_std integer;
  v_rule boolean;
  a_total integer; a_done integer; a_prayers_done integer;
  b_total integer; b_done integer;
  v_must boolean;   -- own MUSTs only: an unticked prayer marked MUST doesn't count today, either way
  a_status text;
  b_status text;
begin
  select s.daily_standard_pct, s.non_negotiable_miss_is_missed_day into v_std, v_rule
    from public.space_settings s where s.space_id = p_space;
  v_std := coalesce(v_std, 80);
  v_rule := coalesce(v_rule, true);
  select count(*), count(*) filter (where x.done), count(*) filter (where x.prayer and x.done),
         count(*) filter (where not x.prayer), count(*) filter (where x.done and not x.prayer),
         coalesce(bool_or(x.must and not x.done and not x.prayer), false)
    into a_total, a_done, a_prayers_done, b_total, b_done, v_must
    from (select t.builtin is not null as prayer, coalesce(d.done, false) as done, t.must
            from private.tasks_on(p_space, p_user, p_day) t
            left join public.task_days d on d.task_id = t.id and d.day = p_day) x;
  a_status := private.day_status_of(a_total, a_done, v_must, v_std, v_rule);
  b_status := private.day_status_of(b_total, b_done, v_must, v_std, v_rule);

  if b_total = 0 then                                    -- no actions of their own: today's rule, but never missed for prayers alone
    if a_status = 'missed' and a_prayers_done = 0 then
      return query select 'no_tasks'::text, 0, 0, 0, false;
    else
      return query select a_status, a_total, a_done, floor(a_done * 100.0 / nullif(a_total, 0))::integer, v_must;
    end if;
    return;
  end if;
  if array_position(array['missed', 'met', 'perfect'], b_status) > array_position(array['missed', 'met', 'perfect'], a_status) then
    return query select b_status, b_total, b_done, floor(b_done * 100.0 / b_total)::integer, v_must;
  else
    return query select a_status, a_total, a_done, floor(a_done * 100.0 / nullif(a_total, 0))::integer, v_must;
  end if;
end;
$$;
revoke all on function private.first_prayers_judge(uuid, uuid, date) from public, anon, authenticated;

-- 4. The close: patched from the live body, just before pardons are looked at.
do $$
declare
  f regprocedure := 'private.close_member_day(uuid, uuid, date)'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_mark text := '  -- A granted pardon (C6) turns a missed day into a pardoned one.';
  v_new text;
begin
  v_new := replace(v_old, v_mark,
'  -- FIRST-PRAYERS: on the first day the prayers count, unticked prayers can''t make the day a missed one.
  if v_status in (''missed'', ''met'') and not v_blocked and v_total > 0 and private.is_first_prayer_day(p_space, p_user, p_day) then
    select j.status::public.day_status, j.total, j.done, j.pct, j.must_missed into v_status, v_total, v_done, v_pct, v_must_missed
      from private.first_prayers_judge(p_space, p_user, p_day) j;
  end if;

' || v_mark);
  if v_new = v_old then raise exception 'FIRST-PRAYERS: private.close_member_day has changed; update this migration'; end if;
  execute v_new;
end $$;

-- 5. Today: a quiet line, that day only.
do $$
declare
  f regprocedure := 'public.my_day(uuid)'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_mark text := $m$'first_day', private.first_counted_day(p_space, v_user),   -- NEWCOMERS$m$;
  v_new text;
begin
  v_new := replace(v_old, v_mark, v_mark || chr(10)
    || $n$    'prayers_first', private.is_first_prayer_day(p_space, v_user, v_day),   -- FIRST-PRAYERS$n$);
  if v_new = v_old then raise exception 'FIRST-PRAYERS: public.my_day has changed; update this migration'; end if;
  execute v_new;
end $$;

-- 6. The notice, that morning, once (with the morning plan, 5:30 to 9am, on a day that isn't paused).
do $$
declare
  f regprocedure := 'private.queue_due_notifications()'::regprocedure;
  v_old text := pg_get_functiondef(f);
  v_mark text := '      -- 8pm nudge if under 50%: 8pm to 9pm.';
  v_new text;
begin
  v_new := replace(v_old, v_mark,
'      -- FIRST-PRAYERS: the morning the five prayers first count.
      if v_local::time >= time ''05:30'' and v_local::time < time ''09:00''
         and private.is_first_prayer_day(m.space_id, m.user_id, v_day) then
        perform private.queue_notification(m.space_id, m.user_id, ''system'', ''Your five daily prayers count from today'',
          ''Tick each one after you pray it.'', ''/today'', ''prayers-first:'' || v_day);
        v_queued := v_queued + 1;
      end if;
' || v_mark);
  if v_new = v_old then raise exception 'FIRST-PRAYERS: private.queue_due_notifications has changed; update this migration'; end if;
  execute v_new;
end $$;
