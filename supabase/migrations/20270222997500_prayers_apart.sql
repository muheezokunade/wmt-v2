-- PRAYERS-APART (Muheez, through the Reviewer, #830 27 Dec 16:15 to 16:58; plan in docs/design/prayers-apart-plan.md).
-- The five daily prayers are compulsory and stand apart: one due prayer left unticked at the close makes the day a
-- missed one, and they no longer count towards the 80%, which comes from the member's own actions only.
--
-- * From a start date, space_settings.prayers_apart_from (first counts Friday 1 January 2027). It stays empty until the
--   Reviewer sets it, and while it's empty every close and every reader is exactly as before. The close reads it against
--   the day being closed, never today, so a day before it keeps the old rule for good (recounted, undone, a late tick).
--   It can't be set, moved or cleared once any day from it on has closed in that Space, and a new date must be later than
--   every day already closed there (a trigger refuses), so it can be set on the evening of the release.
-- * The one rule switch: space_settings.prayers_compulsory (on). Off, prayers neither count for the 80% nor fail the day.
-- * One judge, private.prayers_apart_judge. day_results keeps its columns; from the start date tasks_total, tasks_done
--   and pct are own actions only. A day missed for a prayer stores must_missed = true, so anyone but the member reads it
--   as a MUST left undone (private.missed_reason), never as a prayer.
-- * The two screens that read pct from the table move to my_day_results (her own) and admin_day_pcts (an admin; no % on a
--   day missed for a compulsory item). Taking pct and must_missed away from members, and the one "compulsory" form on the
--   admins' pages, wait for 20270222997900, a week later: yesterday's app still reads the table and would break.
-- * Yesterday's app (until a phone takes the new version) sees each unticked compulsory prayer as a MUST, on Today and on
--   the member's missed-day page, so it can't tell her a day counts while a prayer is open.
-- * The prayers' numbers (due, done, which were left) live in private.day_prayers, with no grants. The member reads
--   them through my_day, missed_day_page, slept_off_day and export_my_data, and nobody else can.
-- * Prayers aren't due on excused days. A day with no own action and no prayer due (excused) closes as perfect 0/0, the
--   same row as any day with no own action and all five prayers, so it can't be told apart. On the prayers' first day (FIRST-PRAYERS) unticked prayers still
--   can't make the day missed, and every own action done is perfect, as before.
-- * Family, buddy and "on track" during the day go by own actions only.
-- * The last call names the prayers still unticked, to the member ("Jumu'ah (or Dhuhr)" on a Friday); the 8pm nudge counts
--   own actions; both are worked out only inside their windows. The morning of the start date, one notice (Claude 4's
--   words). set_task_done answers with own actions.
-- * "Make this prayer a MUST" (set_salah_must) refuses once a start date is set.
--
-- Every function is patched from its live body, and each patch refuses to apply if the body has changed.
-- Undo by itself: scripts/oneoff/2027-01-prayers-apart-undo.sql.

-- 1. The settings --------------------------------------------------------------------------------------------------
alter table public.space_settings
  add column prayers_compulsory boolean not null default true,
  add column prayers_apart_from date;

comment on column public.space_settings.prayers_apart_from is
  'PRAYERS-APART: the first day on which the five prayers stand apart (compulsory, not in the standard). Null: never.';

-- What matters is what has closed in that Space (Reviewer, c672): once any day from the date on has closed, the date
-- stays; a new date must come after every day already closed there. So it can be set on the release evening for the next
-- day, even where members far east have already started it, as long as none of them has closed it.
create function private.prayers_apart_date_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.prayers_apart_from is not distinct from old.prayers_apart_from then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.prayers_apart_from is not null
     and exists (select 1 from public.day_results r where r.space_id = old.space_id and r.day >= old.prayers_apart_from) then
    raise exception 'prayers_apart_started' using errcode = 'P0001';
  end if;
  if new.prayers_apart_from is not null
     and exists (select 1 from public.day_results r where r.space_id = new.space_id and r.day >= new.prayers_apart_from) then
    raise exception 'prayers_apart_past' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function private.prayers_apart_date_guard() from public, anon, authenticated;

create trigger space_settings_prayers_apart_date
  before insert or update of prayers_apart_from on public.space_settings
  for each row execute function private.prayers_apart_date_guard();

-- 2. The prayers' numbers, the member's alone -------------------------------------------------------------------------
create table private.day_prayers (
  space_id uuid not null,
  user_id uuid not null,
  day date not null,
  due smallint not null check (due between 0 and 5),
  done smallint not null check (done between 0 and due),
  left_prayers text[] not null default '{}',   -- fajr, dhuhr, asr, maghrib, isha, in that order
  compulsory boolean not null,                 -- they could make this day missed (the setting, and not the first day)
  closed_at timestamptz not null default now(),
  primary key (space_id, user_id, day),
  foreign key (space_id, user_id, day) references public.day_results (space_id, user_id, day) on delete cascade
);
alter table private.day_prayers enable row level security;
revoke all on table private.day_prayers from public, anon, authenticated;

-- Who has been told the prayers stand apart (the morning notice), so a member back from a pause is told once. Notices
-- themselves are pruned after 30 days, so they can't be the record. Service role only.
create table private.prayers_apart_told (
  space_id uuid not null references public.spaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  told_on date not null,
  primary key (space_id, user_id)
);
alter table private.prayers_apart_told enable row level security;
revoke all on table private.prayers_apart_told from public, anon, authenticated;

-- 3. The rule ---------------------------------------------------------------------------------------------------------
create function private.prayers_apart_on(p_space uuid, p_day date)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select coalesce((select p_day >= s.prayers_apart_from from public.space_settings s where s.space_id = p_space), false)
$$;
revoke all on function private.prayers_apart_on(uuid, date) from public, anon, authenticated;

-- A day's actions, the prayers apart. Prayers aren't due on excused days.
create function private.prayers_apart_counts(p_space uuid, p_user uuid, p_day date)
returns table (own_total integer, own_done integer, own_must_missed boolean, due integer, prayers_done integer,
               prayers_left text[], excused boolean, first_day boolean, compulsory boolean)
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_excused boolean := private.is_excused(p_user, p_day);
  v_first boolean := private.is_first_prayer_day(p_space, p_user, p_day);
  v_setting boolean := coalesce((select s.prayers_compulsory from public.space_settings s where s.space_id = p_space), true);
begin
  return query
  select count(*) filter (where not x.prayer)::integer,
         count(*) filter (where not x.prayer and x.done)::integer,
         coalesce(bool_or(x.must and not x.done and not x.prayer), false),
         case when v_excused then 0 else count(*) filter (where x.prayer)::integer end,
         case when v_excused then 0 else count(*) filter (where x.prayer and x.done)::integer end,
         case when v_excused then '{}'::text[]
              else coalesce(array_agg(x.builtin order by x.ord) filter (where x.prayer and not x.done), '{}'::text[]) end,
         v_excused, v_first, v_setting and not v_first
    from (select t.builtin, t.must, coalesce(d.done, false) as done,
                 coalesce(t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha'), false) as prayer,
                 array_position(array['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'], t.builtin) as ord
            from private.tasks_on(p_space, p_user, p_day) t
            left join public.task_days d on d.task_id = t.id and d.day = p_day) x;
end;
$$;
revoke all on function private.prayers_apart_counts(uuid, uuid, date) from public, anon, authenticated;

create function private.prayers_apart_judge(p_space uuid, p_user uuid, p_day date, p_blocked boolean)
returns table (status text, total integer, done integer, pct integer, must_missed boolean,
               due integer, prayers_done integer, prayers_left text[], compulsory boolean)
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  c record;
  v_std integer;
  v_rule boolean;
  v_left boolean;
  v_status text;
begin
  select s.daily_standard_pct, s.non_negotiable_miss_is_missed_day into v_std, v_rule
    from public.space_settings s where s.space_id = p_space;
  v_std := coalesce(v_std, 80);
  v_rule := coalesce(v_rule, true);
  select * into c from private.prayers_apart_counts(p_space, p_user, p_day);
  v_left := c.compulsory and c.prayers_done < c.due;
  v_status := case
    when p_blocked then 'missed'                                   -- DEC-21, as before
    when v_left then 'missed'                                      -- a due prayer left unticked
    when c.own_must_missed and v_rule then 'missed'                -- an own MUST
    when c.own_total = 0 then case                                 -- no own action: the prayers decide it
      when c.due > 0 and c.prayers_done = c.due then 'perfect'
      when c.due > 0 and c.prayers_done > 0 then 'met'             -- only on the prayers' first day (v_left is false)
      when c.due > 0 then 'no_tasks'                               -- the first day, nothing ticked (FIRST-PRAYERS)
      when c.excused then 'perfect'                                -- excused, nothing of her own: the same row as all five
      else 'no_tasks' end
    when c.own_done = c.own_total and (c.prayers_done = c.due or c.first_day) then 'perfect'   -- FIRST-PRAYERS: as before
    when c.own_done * 100 >= v_std * c.own_total then 'met'
    else 'missed'
  end;
  return query select v_status, c.own_total, c.own_done,
    case when c.own_total > 0 then floor(c.own_done * 100.0 / c.own_total)::integer
         when v_status in ('met', 'perfect') then 100 else 0 end,
    v_left or c.own_must_missed, c.due, c.prayers_done, c.prayers_left, c.compulsory;
end;
$$;
revoke all on function private.prayers_apart_judge(uuid, uuid, date, boolean) from public, anon, authenticated;

-- What the member's own screens get: null before the start date.
create function private.prayers_apart_block(p_space uuid, p_user uuid, p_day date)
returns jsonb
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  c record;
begin
  if not private.prayers_apart_on(p_space, p_day) then return null; end if;
  select * into c from private.prayers_apart_counts(p_space, p_user, p_day);
  return jsonb_build_object('due', c.due, 'done', c.prayers_done, 'left', to_jsonb(c.prayers_left),
                            'compulsory', c.compulsory and c.due > 0, 'own_total', c.own_total, 'own_done', c.own_done);
end;
$$;
revoke all on function private.prayers_apart_block(uuid, uuid, date) from public, anon, authenticated;

-- The reason a missed day gives its member: "prayer" before a MUST. Everyone else gets private.missed_reason.
create function private.my_missed_reason(r public.day_results)
returns text
language sql
stable security definer
set search_path = ''
as $$
  select case
    when r.status = 'missed' and not r.blocked and exists (
           select 1 from private.day_prayers x
            where x.space_id = r.space_id and x.user_id = r.user_id and x.day = r.day
              and x.compulsory and cardinality(x.left_prayers) > 0) then 'prayer'
    else private.missed_reason(r)
  end
$$;
revoke all on function private.my_missed_reason(public.day_results) from public, anon, authenticated;

-- A prayer's name on a day: "Jumu'ah (or Dhuhr)" on a Friday.
create function private.prayer_name(p_key text, p_day date)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when p_key = 'dhuhr' and extract(isodow from p_day) = 5 then 'Jumu''ah (or Dhuhr)' else initcap(p_key) end
$$;
revoke all on function private.prayer_name(text, date) from public, anon, authenticated;

-- "Asr still unticked, and 2 more of your own."
create function private.last_call_words(p_left text[], p_short boolean, p_need integer, p_day date)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when cardinality(p_left) = 0 then format('%s more and today counts.', p_need)
    else format('%s still unticked%s',
           case cardinality(p_left)
             when 1 then private.prayer_name(p_left[1], p_day)
             else array_to_string((select array_agg(private.prayer_name(x, p_day) order by o)
                                     from unnest(p_left[1:cardinality(p_left) - 1]) with ordinality u(x, o)), ', ')
                  || ' and ' || private.prayer_name(p_left[cardinality(p_left)], p_day) end,
           case when p_short then format(', and %s more of your own.', p_need) else '.' end)
  end
$$;
revoke all on function private.last_call_words(text[], boolean, integer, date) from public, anon, authenticated;

-- A day missed for a compulsory item, from the start date: what anyone but its member may know of it is "compulsory".
create function private.compulsory_left(r public.day_results)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select r.status = 'missed' and not r.blocked and private.prayers_apart_on(r.space_id, r.day)
     and private.missed_reason(r) = 'must'
$$;
revoke all on function private.compulsory_left(public.day_results) from public, anon, authenticated;

-- 3b. Reading pct without the table: the member's own, and an admin's (the revoke is 20270222997900) ----------------------
-- Her own days, for her history (src/lib/history.ts).
create function public.my_day_results(p_space uuid)
returns table (day date, status public.day_status, pct smallint)
language sql
stable security definer
set search_path = ''
as $$
  select r.day, r.status, r.pct from public.day_results r
   where r.space_id = p_space and r.user_id = private.current_user_id()
$$;
revoke all on function public.my_day_results(uuid) from public, anon;
grant execute on function public.my_day_results(uuid) to authenticated;

-- An admin's % beside a member's owed items (src/lib/adminMissed.ts): none on a day missed for a compulsory item.
create function public.admin_day_pcts(p_space uuid, p_members uuid[], p_days date[])
returns table (user_id uuid, day date, pct smallint)
language plpgsql
stable security definer
set search_path = ''
as $$
begin
  perform private.require_admin(p_space);
  return query
  select r.user_id, r.day, case when private.compulsory_left(r) then null else r.pct end
    from public.day_results r
   where r.space_id = p_space and r.user_id = any (p_members) and r.day = any (p_days);
end;
$$;
revoke all on function public.admin_day_pcts(uuid, uuid[], date[]) from public, anon;
grant execute on function public.admin_day_pcts(uuid, uuid[], date[]) to authenticated;

-- Reviewer, c702: a member from before the start date: joined before it, and their first day (Welcome's) before it too.
-- A member whose first day is the start date or later is told only that the prayers "start today".
create function private.prayers_apart_before(p_space uuid, p_user uuid, p_tz text)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select (ms.created_at at time zone p_tz)::date < s.prayers_apart_from
     and coalesce(private.first_counted_day(p_space, p_user) < s.prayers_apart_from, true)
    from public.memberships ms join public.space_settings s on s.space_id = ms.space_id
   where ms.space_id = p_space and ms.user_id = p_user and s.prayers_apart_from is not null;
$$;
revoke all on function private.prayers_apart_before(uuid, uuid, text) from public, anon, authenticated;

-- SAYS-OTHERWISE 3 (Reviewer, c697): the morning plan's count. From the start date the prayers aren't actions: "5 prayers
-- and 3 actions", "5 prayers" with none of her own. Before it, on excused days, and with no prayers on the list that day
-- (her five begin tomorrow), exactly as before: "8 actions".
create function private.morning_count_words(p_space uuid, p_user uuid, p_day date, p_total integer)
returns text
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_prayers integer;
  v_own integer;
begin
  if not private.prayers_apart_on(p_space, p_day) or private.is_excused(p_user, p_day) then
    return format('%s action%s', p_total, case when p_total = 1 then '' else 's' end);
  end if;
  select count(*) filter (where t.builtin in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha')),
         count(*) filter (where t.builtin is null or t.builtin not in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha'))
    into v_prayers, v_own
    from private.tasks_on(p_space, p_user, p_day) t;
  if v_prayers = 0 then
    return format('%s action%s', p_total, case when p_total = 1 then '' else 's' end);
  end if;
  return format('%s prayer%s', v_prayers, case when v_prayers = 1 then '' else 's' end)
      || case when v_own > 0 then format(' and %s action%s', v_own, case when v_own = 1 then '' else 's' end) else '' end;
end;
$$;
revoke all on function private.morning_count_words(uuid, uuid, date, integer) from public, anon, authenticated;

-- 4. Patches, each from the live body ---------------------------------------------------------------------------------
create function pg_temp.pa_patch(p_fn regprocedure, p_old text, p_new text)
returns void
language plpgsql
as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  v_n integer := (length(v_def) - length(replace(v_def, p_old, ''))) / greatest(length(p_old), 1);
begin
  if v_n <> 1 then
    raise exception 'PRAYERS-APART: % has changed (found % times): %', p_fn, v_n, left(p_old, 80);
  end if;
  execute replace(v_def, p_old, p_new);
end;
$$;

-- 4a. The close.
select pg_temp.pa_patch('private.close_member_day(uuid, uuid, date)',
$o$  v_blocked boolean := false;
begin$o$,
$n$  v_blocked boolean := false;
  v_apart boolean := false;   -- PRAYERS-APART
  pa record;
begin$n$);

select pg_temp.pa_patch('private.close_member_day(uuid, uuid, date)',
$o$  -- FIRST-PRAYERS: on the first day the prayers count, unticked prayers can't make the day a missed one.
  if v_status in ('missed', 'met') and not v_blocked$o$,
$n$  -- PRAYERS-APART: from the start date the five prayers stand apart (private.prayers_apart_judge).
  v_apart := private.prayers_apart_on(p_space, p_day) and v_status not in ('free', 'paused', 'leave')
             and private.counts_on(p_space, p_user, p_day);
  if v_apart then
    select * into pa from private.prayers_apart_judge(p_space, p_user, p_day, v_blocked);
    v_status := pa.status::public.day_status;
    v_total := pa.total;
    v_done := pa.done;
    v_pct := pa.pct;
    v_must_missed := pa.must_missed;
  end if;

  -- FIRST-PRAYERS: on the first day the prayers count, unticked prayers can't make the day a missed one.
  if not v_apart and v_status in ('missed', 'met') and not v_blocked$n$);

select pg_temp.pa_patch('private.close_member_day(uuid, uuid, date)',
$o$  -- Coins and XP for the day (+1 / +3 coins; XP from reward_rules; never both).$o$,
$n$  -- PRAYERS-APART: the prayers' numbers, for the member alone.
  if v_apart then
    insert into private.day_prayers (space_id, user_id, day, due, done, left_prayers, compulsory)
    values (p_space, p_user, p_day, pa.due, pa.prayers_done, pa.prayers_left, pa.compulsory)
    on conflict (space_id, user_id, day) do update
      set due = excluded.due, done = excluded.done, left_prayers = excluded.left_prayers,
          compulsory = excluded.compulsory, closed_at = now();
  else
    delete from private.day_prayers where space_id = p_space and user_id = p_user and day = p_day;
  end if;

  -- Coins and XP for the day (+1 / +3 coins; XP from reward_rules; never both).$n$);

-- 4b. Why a day was missed, for anyone but its member: a day missed with every own action counted and a compulsory item
-- left can only be a prayer, and reads as a MUST, also where the MUST rule is off.
select pg_temp.pa_patch('private.missed_reason(public.day_results)',
$o$    when r.must_missed and coalesce((select s.non_negotiable_miss_is_missed_day from public.space_settings s
                                      where s.space_id = r.space_id), true) then 'must'$o$,
$n$    when r.must_missed and (coalesce((select s.non_negotiable_miss_is_missed_day from public.space_settings s
                                       where s.space_id = r.space_id), true)
                            or r.pct >= coalesce((select s.daily_standard_pct from public.space_settings s
                                                   where s.space_id = r.space_id), 80)) then 'must'   -- PRAYERS-APART$n$);

-- 4c. Today.
select pg_temp.pa_patch('public.my_day(uuid)',
$o$    'result', (select jsonb_build_object('status', r.status, 'pct', r.pct, 'reason', private.missed_reason(r)) from public.day_results r$o$,
$n$    'result', (select jsonb_build_object('status', r.status, 'pct', r.pct, 'reason', private.my_missed_reason(r)) from public.day_results r$n$);

select pg_temp.pa_patch('public.my_day(uuid)',
$o$  v_family jsonb;
begin$o$,
$n$  v_family jsonb;
  v_prayers jsonb;   -- PRAYERS-APART
begin$n$);

select pg_temp.pa_patch('public.my_day(uuid)',
$o$  v_next := (date_trunc('month', v_day) + interval '1 month')::date;
$o$,
$n$  v_next := (date_trunc('month', v_day) + interval '1 month')::date;
  v_prayers := private.prayers_apart_block(p_space, v_user, v_day);   -- PRAYERS-APART
$n$);

-- Yesterday's app counts every action in the 80% and knows nothing of prayers apart: an unticked compulsory prayer is a
-- MUST to it, so it never says she's on track while one is open. Today's app reads the prayers block instead.
select pg_temp.pa_patch('public.my_day(uuid)',
$o$           'must', t.must, 'goal_id', t.goal_id, 'pillar', coalesce(g.pillar, 'faith'), 'builtin', t.builtin,$o$,
$n$           'must', t.must or (t.builtin is not null and coalesce((v_prayers ->> 'compulsory')::boolean, false)),   -- PRAYERS-APART
           'goal_id', t.goal_id, 'pillar', coalesce(g.pillar, 'faith'), 'builtin', t.builtin,$n$);

select pg_temp.pa_patch('public.my_day(uuid)',
$o$    'prayers_first', private.is_first_prayer_day(p_space, v_user, v_day),   -- FIRST-PRAYERS$o$,
$n$    'prayers_first', private.is_first_prayer_day(p_space, v_user, v_day),   -- FIRST-PRAYERS
    'prayers', v_prayers,   -- PRAYERS-APART$n$);

select pg_temp.pa_patch('public.my_day(uuid)',
$o$                                 from private.tasks_on(p_space, fm.user_id, v_day) t
                                 left join public.task_days d on d.task_id = t.id and d.day = v_day)$o$,
$n$                                 from private.tasks_on(p_space, fm.user_id, v_day) t
                                 left join public.task_days d on d.task_id = t.id and d.day = v_day
                                where t.builtin is null or not private.prayers_apart_on(p_space, v_day))   -- PRAYERS-APART$n$);

-- 4d. Family, buddy and the MUSTs left: own actions only.
select pg_temp.pa_patch('public.family_space(uuid)',
$o$                            left join public.task_days d on d.task_id = t.id and d.day = private.member_date(p_space, fm.user_id)) end,$o$,
$n$                            left join public.task_days d on d.task_id = t.id and d.day = private.member_date(p_space, fm.user_id)
                           where t.builtin is null or not private.prayers_apart_on(p_space, private.member_date(p_space, fm.user_id))) end,   -- PRAYERS-APART$n$);

select pg_temp.pa_patch('private.buddy_card(uuid, uuid, boolean)',
$o$      from private.tasks_on(p_space, v_buddy, v_day) t
      left join public.task_days d on d.task_id = t.id and d.day = v_day;$o$,
$n$      from private.tasks_on(p_space, v_buddy, v_day) t
      left join public.task_days d on d.task_id = t.id and d.day = v_day
     where t.builtin is null or not private.prayers_apart_on(p_space, v_day);   -- PRAYERS-APART$n$);

select pg_temp.pa_patch('private.family_must_left(uuid, uuid)',
$o$    from private.tasks_on(p_space, p_user, v_day) t
    left join public.task_days d on d.task_id = t.id and d.day = v_day;$o$,
$n$    from private.tasks_on(p_space, p_user, v_day) t
    left join public.task_days d on d.task_id = t.id and d.day = v_day
   where t.builtin is null or not private.prayers_apart_on(p_space, v_day);   -- PRAYERS-APART$n$);

-- 4e. The missed-day page: the member sees which prayers; an admin never sees a prayer at all.
select pg_temp.pa_patch('public.missed_day_page(uuid, date, uuid)',
$o$  v_page jsonb;
begin$o$,
$n$  v_page jsonb;
  v_apart boolean;            -- PRAYERS-APART
  v_dp private.day_prayers;
begin$n$);

select pg_temp.pa_patch('public.missed_day_page(uuid, date, uuid)',
$o$  select count(*) into v_rows from private.tasks_on(p_space, v_user, p_day);$o$,
$n$  -- PRAYERS-APART: on those days the prayers are counted apart, and only the member sees them here.
  v_apart := private.prayers_apart_on(p_space, p_day);
  select * into v_dp from private.day_prayers x where x.space_id = p_space and x.user_id = v_user and x.day = p_day;
  select count(*) into v_rows from private.tasks_on(p_space, v_user, p_day) k where k.builtin is null or not v_apart;$n$);

select pg_temp.pa_patch('public.missed_day_page(uuid, date, uuid)',
$o$           coalesce(d.done, false) and d.ticked_at >= v_lock as after_close
      from private.tasks_on(p_space, v_user, p_day) k
      left join public.task_days d on d.task_id = k.id and d.day = p_day
     where v_own or v_rows = r.tasks_total or not k.excused$o$,
$n$           coalesce(d.done, false) and d.ticked_at >= v_lock as after_close,
           coalesce(v_apart and k.builtin is not null, false) as apart_prayer
      from private.tasks_on(p_space, v_user, p_day) k
      left join public.task_days d on d.task_id = k.id and d.day = p_day
     where (v_own or v_rows = r.tasks_total or not k.excused)
       and (v_own or not coalesce(v_apart and k.builtin is not null, false))   -- PRAYERS-APART: never to an admin$n$);

select pg_temp.pa_patch('public.missed_day_page(uuid, date, uuid)',
$o$    select t.*, t.after_close and (select count(*) from t x where x.done) > r.tasks_done as late from t$o$,
$n$    select t.*, t.after_close and case when t.apart_prayer then (select count(*) from t x where x.done and x.apart_prayer) > coalesce(v_dp.done, 0)
                                       else (select count(*) from t x where x.done and not x.apart_prayer) > r.tasks_done end as late from t$n$);

select pg_temp.pa_patch('public.missed_day_page(uuid, date, uuid)',
$o$  select count(*), count(*) filter (where c.done and not c.late),
         coalesce(bool_or(c.must and (c.late or not c.done)), false),$o$,
$n$  select count(*) filter (where not c.apart_prayer), count(*) filter (where c.done and not c.late and not c.apart_prayer),
         coalesce(bool_or(c.must and (c.late or not c.done) and not c.apart_prayer), false),$n$);

select pg_temp.pa_patch('public.missed_day_page(uuid, date, uuid)',
$o$  v_reason := private.missed_reason(v_was);$o$,
$n$  v_reason := private.missed_reason(v_was);
  if v_own and v_reason is distinct from 'overdue' and v_dp.compulsory and cardinality(v_dp.left_prayers) > 0 then
    v_reason := 'prayer';   -- PRAYERS-APART: the member alone
  end if;$n$);

select pg_temp.pa_patch('public.missed_day_page(uuid, date, uuid)',
$o$    return v_page || jsonb_build_object(
      'undone',$o$,
$n$    return v_page || jsonb_build_object(
      'prayers', case when v_dp.day is not null then jsonb_build_object('due', v_dp.due, 'done', v_dp.done,
                   'left', to_jsonb(v_dp.left_prayers), 'compulsory', v_dp.compulsory) end,   -- PRAYERS-APART
      'undone',$n$);

select pg_temp.pa_patch('public.missed_day_page(uuid, date, uuid)',
$o$           'title', c.title, 'must', c.must, 'anchor', c.anchor,$o$,
$n$           'title', c.title,
           'must', c.must or (v_own and c.apart_prayer and (c.late or not c.done) and coalesce(v_dp.compulsory, false)),   -- PRAYERS-APART: for yesterday's app
           'anchor', c.anchor,$n$);

-- 4f. I slept off: the reopened day's prayers, for the member.
select pg_temp.pa_patch('public.slept_off_day(uuid, date)',
$o$    'tasks', v_tasks);$o$,
$n$    'tasks', v_tasks,
    'prayers', private.prayers_apart_block(p_space, v_user, p_day));   -- PRAYERS-APART$n$);

-- 4g. Notices: the nudge counts own actions, and the last call names the prayers still unticked.
select pg_temp.pa_patch('private.queue_due_notifications()',
$o$  v_failed integer := 0;$o$,
$n$  v_failed integer := 0;
  v_pleft text[] := '{}';   -- PRAYERS-APART
  v_pa_kind text;           -- PRAYERS-APART: 'start' or 'back', who is told the prayers stand apart this morning
  v_merge boolean := false; -- PRAYERS-APART: that notice, or a new member's "start today", carries the morning plan
  v_plan text;
  v_own integer;$n$);

select pg_temp.pa_patch('private.queue_due_notifications()',
$o$      -- 8pm nudge if under 50%: 8pm to 9pm.$o$,
$n$      -- PRAYERS-APART: from the start date the nudge and the last call count own actions only, and the last call names
      -- the due prayers still unticked (none on excused days or on the prayers' first day).
      -- Worked out only inside the 8pm and last-hour windows (Reviewer, c672: this runs for everyone every few minutes).
      v_pleft := '{}';
      if ((v_local::time >= time '20:00' and v_local::time < time '21:00') or v_now >= v_lock - interval '1 hour')
         and private.prayers_apart_on(m.space_id, v_day) then
        select c.own_total, c.own_done, case when c.compulsory then c.prayers_left else '{}'::text[] end
          into v_total, v_done, v_pleft
          from private.prayers_apart_counts(m.space_id, m.user_id, v_day) c;
        v_need := greatest(1, ceil(v_standard * v_total / 100.0)::int - v_done);
      end if;
      -- PRAYERS-APART (Claude 4's words, #988): the morning of the start date, 5:30 to 9am, once; and (Reviewer, c695) a
      -- member from before it who wasn't told that morning (paused, on leave, a free day), once, on the first morning back,
      -- for 90 days. Reviewer, c702: only members whose first day is before the start date, and the notice carries the
      -- morning plan (no "Your day is ready") and is urgent, except on excused days or while ticking is paused.
      if v_pa_kind is not null then
        perform private.queue_notification(m.space_id, m.user_id, 'system',
          case v_pa_kind when 'start' then 'Your five prayers stand on their own from today' else 'Your five prayers stand on their own now' end,
          case when v_merge then 'Tick all five. ' || case when v_own > 0 then 'Your 80% is your own actions only. ' else '' end || v_plan
               else 'Tick all five. Your 80% is your own actions only.' end,
          '/today', 'prayers-apart-day:' || v_day, v_merge);
        insert into private.prayers_apart_told (space_id, user_id, told_on) values (m.space_id, m.user_id, v_day) on conflict do nothing;
        v_queued := v_queued + 1;
      end if;
      -- 8pm nudge if under 50%: 8pm to 9pm.$n$);

select pg_temp.pa_patch('private.queue_due_notifications()',
$o$      if v_paused is null and v_now >= v_lock - interval '1 hour' and v_done * 100 < v_standard * v_total
         and private.counts_on(m.space_id, m.user_id, v_day) then   -- NEWCOMERS
        perform private.queue_notification(m.space_id, m.user_id, 'last_call', 'One hour to the lock',
          format('%s more and today counts.', v_need), '/today', 'lastcall:' || v_day, true);$o$,
$n$      if v_paused is null and v_now >= v_lock - interval '1 hour'
         and (v_done * 100 < v_standard * v_total or cardinality(v_pleft) > 0)   -- PRAYERS-APART
         and private.counts_on(m.space_id, m.user_id, v_day) then   -- NEWCOMERS
        perform private.queue_notification(m.space_id, m.user_id, 'last_call', 'One hour to the lock',
          private.last_call_words(v_pleft, v_done * 100 < v_standard * v_total, v_need, v_day), '/today', 'lastcall:' || v_day, true);$n$);

-- 4g1. SAYS-OTHERWISE 2 and 3 (Reviewer, c697): the morning plan counts prayers apart from actions, and the prayers' first
-- day says they "start", since "count" would read as the 80%. Before the start date, exactly as before.
select pg_temp.pa_patch('private.queue_due_notifications()',
$o$          left(format('%s action%s today. First up: %s.', v_total, case when v_total = 1 then '' else 's' end, v_first), 200),$o$,
$n$          left(format('%s today. First up: %s.', private.morning_count_words(m.space_id, m.user_id, v_day, v_total), v_first), 200),   -- PRAYERS-APART$n$);

select pg_temp.pa_patch('private.queue_due_notifications()',
$o$         and private.is_first_prayer_day(m.space_id, m.user_id, v_day) then
        perform private.queue_notification(m.space_id, m.user_id, 'system', 'Your five daily prayers count from today',
          'Tick each one after you pray it.',$o$,
$n$         and private.is_first_prayer_day(m.space_id, m.user_id, v_day)
         and v_pa_kind is null then   -- PRAYERS-APART: the start date's own notice says it
        perform private.queue_notification(m.space_id, m.user_id, 'system',
          case when private.prayers_apart_on(m.space_id, v_day) then 'Your five daily prayers start today'   -- PRAYERS-APART
               else 'Your five daily prayers count from today' end,
          case when v_merge then 'Tick each one after you pray it. ' || v_plan else 'Tick each one after you pray it.' end,$n$);

-- 4g3. Reviewer, c702: who is told the prayers stand apart this morning, and whether that notice, or a new member's "start
-- today", carries the morning plan in place of "Your day is ready". Worked out once, before the morning plan.
select pg_temp.pa_patch('private.queue_due_notifications()',
$o$      -- Morning plan: 5:30 to 9am. Wording from the 03 Copy Deck (Notifications).
      if v_paused is not null then$o$,
$n$      -- PRAYERS-APART (Reviewer, c702): 'start' on the start date, 'back' on the first morning back (90 days, not told yet),
      -- only for members whose first day is before the start date. Merged with the plan, except on excused days or while
      -- ticking is paused, when both stay as they are.
      v_pa_kind := null; v_merge := false;
      if v_local::time >= time '05:30' and v_local::time < time '09:00' and private.prayers_apart_on(m.space_id, v_day) then
        if private.prayers_apart_before(m.space_id, m.user_id, v_tz) then
          if (select s.prayers_apart_from from public.space_settings s where s.space_id = m.space_id) = v_day then
            v_pa_kind := 'start';
          elsif v_day <= (select s.prayers_apart_from from public.space_settings s where s.space_id = m.space_id) + 90
                and not exists (select 1 from private.prayers_apart_told t where t.space_id = m.space_id and t.user_id = m.user_id) then
            v_pa_kind := 'back';
          end if;
        end if;
        v_merge := v_paused is null and not private.is_excused(m.user_id, v_day)
                   and (v_pa_kind is not null or private.is_first_prayer_day(m.space_id, m.user_id, v_day));
        if v_merge then
          select t.title into v_first from private.tasks_on(m.space_id, m.user_id, v_day) t
           order by coalesce(t.at_time, case t.anchor when 'after_fajr' then time '05:40' when 'morning' then time '07:00'
                                           when 'after_zuhr' then time '13:15' when 'after_asr' then time '16:30'
                                           when 'after_maghrib' then time '18:45' when 'after_isha' then time '20:15'
                                           when 'evening' then time '21:00' else time '14:00' end), t.title
           limit 1;
          -- Reviewer, c707: a notice holds 200 characters and a title 120, so the title is shortened with "…" to leave room
          -- for the longest opening ("Tick all five. Your 80% is your own actions only. ", 51), and the sentence still ends.
          v_plan := format('%s today. First up: ', private.morning_count_words(m.space_id, m.user_id, v_day, v_total));
          v_first := case when length(v_first) > 200 - 51 - length(v_plan) - 1
                          then left(v_first, 200 - 51 - length(v_plan) - 2) || '…' else v_first end;
          v_plan := v_plan || v_first || '.';
          select count(*) filter (where t.builtin is null or t.builtin not in ('fajr', 'dhuhr', 'asr', 'maghrib', 'isha')) into v_own
            from private.tasks_on(m.space_id, m.user_id, v_day) t;
        end if;
      end if;
      -- Morning plan: 5:30 to 9am. Wording from the 03 Copy Deck (Notifications).
      if v_paused is not null then$n$);

select pg_temp.pa_patch('private.queue_due_notifications()',
$o$      elsif v_local::time >= time '05:30' and v_local::time < time '09:00' then
        select t.title into v_first$o$,
$n$      elsif v_local::time >= time '05:30' and v_local::time < time '09:00' and not v_merge then   -- PRAYERS-APART: else it's in that notice
        select t.title into v_first$n$);

-- 4g2. A tick's answer: own actions, from the start date (the phone's "x of y" after a tick).
select pg_temp.pa_patch('public.set_task_done(uuid, date, boolean, uuid, timestamp with time zone, timestamp with time zone)',
$o$  select count(*), count(*) filter (where d.done) into v_total, v_done
    from private.tasks_on(v_task.space_id, v_user, p_day) t
    left join public.task_days d on d.task_id = t.id and d.day = p_day;
  -- SYNC-LATER part B$o$,
$n$  select count(*), count(*) filter (where d.done) into v_total, v_done
    from private.tasks_on(v_task.space_id, v_user, p_day) t
    left join public.task_days d on d.task_id = t.id and d.day = p_day
   where t.builtin is null or not private.prayers_apart_on(v_task.space_id, p_day);   -- PRAYERS-APART
  -- SYNC-LATER part B$n$);

-- 4h. "Prayers you must not miss": every prayer is, once a start date is set.
select pg_temp.pa_patch('public.set_salah_must(uuid, text, boolean)',
$o$  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;$o$,
$n$  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if (select s.prayers_apart_from from public.space_settings s where s.space_id = p_space) is not null then
    raise exception 'prayers_apart' using errcode = 'P0001';   -- PRAYERS-APART: every prayer is compulsory
  end if;$n$);

-- 4i. The member's export.
select pg_temp.pa_patch('public.export_my_data()',
$o$  v_out := v_out || jsonb_build_object('missed_day_undos', ($o$,
$n$  v_out := v_out || jsonb_build_object('day_prayers', (   -- PRAYERS-APART
    select coalesce(jsonb_agg(jsonb_build_object('space_id', x.space_id, 'day', x.day, 'due', x.due, 'done', x.done,
                                                 'left', x.left_prayers) order by x.day), '[]'::jsonb)
      from private.day_prayers x where x.user_id = v_user));
  v_out := v_out || jsonb_build_object('missed_day_undos', ($n$);

-- The helper goes, so a later update in the same session can make its own.
drop function pg_temp.pa_patch(regprocedure, text, text);
