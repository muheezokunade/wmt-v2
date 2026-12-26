-- NEWCOMERS (Reviewer, #830 25 Dec 10:12): a new sign-up's first counted day is never before the open season's first day
-- (1 January 2027 for WMT's 2027). Until then they practise: their actions show and take ticks (the free days still start
-- at the first tick, as Join says), and nothing is counted: no missed day, no voice note, no donation, no pause of ticking.
--
-- One place: private.counts_on(space, user, day), which RULES-FIRST already made the only door for "does this day count"
-- (the close writes no_tasks, so streaks, XP, season points, Wrapped, pardons and Missed days see a neutral day; the buddy's
-- note, "quiet", the trial and goal-carry notices ask it too). It now also asks private.first_counted_day. Showing the
-- actions is no longer the same question: private.shows_on (RULES-FIRST's own rule, the rules not yet accepted) keeps
-- tasks_on and bonus_on, so practice days have actions to tick.
--
-- Who: a sign-up's row in private.rules_first (private.join_membership: Join while a season is open, or an invite) keeps
-- the first day of the season open when they joined. Moved members have no row, nor does anyone with from_old_app; members
-- returning to a group whose rules they accepted get none either: nobody of them is touched. Closed days are never changed.
--
-- Also (the Reviewer's item 4): someone who put the welcome off is reminded the day after, and three days after that, and
-- Admin home counts them; they aren't in "members with no family" until they've finished.

-- The open season's first counted day, as a setting.
create table private.season_first_days (
  space_id uuid not null references public.spaces (id) on delete cascade,
  season text not null check (season ~ '^20[0-9]{2}$'),
  first_day date not null,
  signups_from date not null,   -- sign-ups from this day on (their join day, on their clock) take first_day
  primary key (space_id, season)
);
alter table private.season_first_days enable row level security;
revoke all on private.season_first_days from public, anon, authenticated;
insert into private.season_first_days (space_id, season, first_day, signups_from)
select id, '2027', date '2027-01-01', date '2026-12-26' from public.spaces where slug = 'wmt';

-- The season's first day each sign-up joined under. Null: no such day, as before.
alter table private.rules_first add column counts_from date;

-- RULES-FIRST's rule, unchanged: a sign-up who hasn't accepted the rules waits, and their actions don't show.
create function private.shows_on(p_space uuid, p_user uuid, p_day date)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select not exists (
    select 1 from private.rules_first r
     where r.space_id = p_space and r.user_id = p_user
       and p_day >= r.since and p_day < coalesce(r.first_day, 'infinity')
       and not exists (select 1 from public.onboarding o
                        where o.space_id = p_space and o.user_id = p_user and o.from_old_app))
$$;
revoke all on function private.shows_on(uuid, uuid, date) from public, anon, authenticated;

-- Does this day count? The rules accepted, and not before the season's first day.
create or replace function private.counts_on(p_space uuid, p_user uuid, p_day date)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select not exists (
    select 1 from private.rules_first r
     where r.space_id = p_space and r.user_id = p_user
       and ((p_day >= r.since and p_day < coalesce(r.first_day, 'infinity')) or p_day < r.counts_from)
       and not exists (select 1 from public.onboarding o
                        where o.space_id = p_space and o.user_id = p_user and o.from_old_app))
$$;

-- A sign-up's first counted day: the day after the rules (tomorrow while they haven't accepted), and never before their
-- season's first day. Null for everyone else.
create function private.first_counted_day(p_space uuid, p_user uuid)
returns date
language sql
stable security definer
set search_path = ''
as $$
  select greatest(coalesce(r.first_day, private.member_date(p_space, p_user) + 1), r.counts_from)
    from private.rules_first r
   where r.space_id = p_space and r.user_id = p_user
     and not exists (select 1 from public.onboarding o
                      where o.space_id = p_space and o.user_id = p_user and o.from_old_app)
$$;
revoke all on function private.first_counted_day(uuid, uuid) from public, anon, authenticated;

-- Has finished setting up (accepted the rules)? Everyone without a waiting row has.
create function private.set_up(p_space uuid, p_user uuid)
returns boolean
language sql
stable security definer
set search_path = ''
as $$
  select not exists (
    select 1 from private.rules_first r
     where r.space_id = p_space and r.user_id = p_user and r.first_day is null
       and not exists (select 1 from public.onboarding o
                        where o.space_id = p_space and o.user_id = p_user and o.from_old_app))
$$;
revoke all on function private.set_up(uuid, uuid) from public, anon, authenticated;

-- Welcome and the family page ask for it before Today has loaded.
create function public.my_first_day(p_space uuid)
returns date
language plpgsql
stable security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return private.first_counted_day(p_space, v_user);
end;
$$;
revoke all on function public.my_first_day(uuid) from public, anon;
grant execute on function public.my_first_day(uuid) to authenticated;

-- Functions patched in place: each keeps everything later updates gave it, and stops this update if it reads differently.
drop function if exists pg_temp.patch(regprocedure, text, text);
drop function if exists pg_temp.patch(regprocedure, text, text, integer);
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text, p_times int default 1) returns void language plpgsql as $$
declare
  def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> p_times then
    raise exception 'NEWCOMERS: % has changed; update this migration', p_fn using errcode = 'P0001';
  end if;
  execute replace(def, p_old, p_new);
end $$;

-- Signing up while a season with a first day is open: that day is theirs.
select pg_temp.patch('private.join_membership(uuid,uuid,public.space_role,jsonb,text,text)'::regprocedure,
$o$    insert into private.rules_first (space_id, user_id, since)
    values (p_space, p_user, private.member_date(p_space, p_user))$o$,
$n$    insert into private.rules_first (space_id, user_id, since, counts_from)
    values (p_space, p_user, private.member_date(p_space, p_user),
            (select max(f.first_day) from private.season_first_days f join public.space_settings ss on ss.space_id = f.space_id
              where f.space_id = p_space and f.season = any (ss.open_seasons)
                and private.member_date(p_space, p_user) >= f.signups_from))   -- NEWCOMERS$n$);

-- The actions show while practising: only the rules hide them.
select pg_temp.patch('private.tasks_on(uuid,uuid,date)'::regprocedure,
$o$(select private.counts_on(p_space, p_user, p_day))$o$,
$n$(select private.shows_on(p_space, p_user, p_day))$n$);
select pg_temp.patch('private.bonus_on(uuid,uuid,date)'::regprocedure,
$o$(select private.counts_on(p_space, p_user, p_day))$o$,
$n$(select private.shows_on(p_space, p_user, p_day))$n$);

-- Today: rules_first still means "the rules aren't accepted"; first_day is the date their days start to count.
select pg_temp.patch('public.my_day(uuid)'::regprocedure,
$o$    'rules_first', not private.counts_on(p_space, v_user, v_day + 1),$o$,
$n$    'rules_first', not private.shows_on(p_space, v_user, v_day + 1),
    'first_day', private.first_counted_day(p_space, v_user),   -- NEWCOMERS$n$);

-- The week on Today counts only days that counted: a practice day (no_tasks) isn't "1 of 3 on track".
select pg_temp.patch('public.my_day(uuid)'::regprocedure,
$o$                                       'closed', count(*))$o$,
$n$                                       'closed', count(*) filter (where r.status <> 'no_tasks'))   -- NEWCOMERS$n$);

-- "Quiet" counts from their first counted day.
select pg_temp.patch('private.quiet_days(uuid,uuid)'::regprocedure,
$o$(select r.first_day::timestamp at time zone$o$,
$n$(select greatest(r.first_day, r.counts_from)::timestamp at time zone$n$);

-- "Still time today" and "One hour to the lock" are about counting: not on a day that doesn't count.
select pg_temp.patch('private.queue_due_notifications()'::regprocedure,
$o$      if v_paused is null and v_local::time >= time '20:00' and v_local::time < time '21:00' and v_done * 100 < 50 * v_total then$o$,
$n$      if v_paused is null and v_local::time >= time '20:00' and v_local::time < time '21:00' and v_done * 100 < 50 * v_total
         and private.counts_on(m.space_id, m.user_id, v_day) then   -- NEWCOMERS$n$);
select pg_temp.patch('private.queue_due_notifications()'::regprocedure,
$o$      if v_paused is null and v_now >= v_lock - interval '1 hour' and v_done * 100 < v_standard * v_total then$o$,
$n$      if v_paused is null and v_now >= v_lock - interval '1 hour' and v_done * 100 < v_standard * v_total
         and private.counts_on(m.space_id, m.user_id, v_day) then   -- NEWCOMERS$n$);

-- Put the welcome off: reminded the day after, once, and again three days after that, at 10am on their own clock.
select pg_temp.patch('private.queue_due_notifications()'::regprocedure,
$o$    -- Missed-day deadlines (C5): urgent.$o$,
$n$    -- NEWCOMERS: "Save and finish later" and never back.
    if v_local::time >= time '10:00' and v_local::time < time '11:00' then
      perform private.queue_notification(m.space_id, m.user_id, 'system', 'Finish setting up',
        'Your first day can''t start until you choose your goals and accept the rules.',
        '/welcome/' || coalesce((select o.step from public.onboarding o where o.space_id = m.space_id and o.user_id = m.user_id), 1),
        'setup:' || v_local::date)
        from private.rules_first r
       where r.space_id = m.space_id and r.user_id = m.user_id and r.first_day is null
         and v_local::date - r.since in (1, 4)
         and not exists (select 1 from public.onboarding o where o.space_id = m.space_id and o.user_id = m.user_id and o.from_old_app);
    end if;

    -- NEWCOMERS: the evening before the season's first day, once: their practice ends.
    if v_local::time >= time '19:00' and v_local::time < time '21:00' then
      perform private.queue_notification(m.space_id, m.user_id, 'system', 'Tomorrow counts',
        'Your first day is tomorrow, ' || to_char(v_local::date + 1, 'FMDay FMDD FMMonth') || '. It counts from Fajr.',
        '/today', 'firstday:' || (v_local::date + 1))
        from private.rules_first r
       where r.space_id = m.space_id and r.user_id = m.user_id and r.first_day is not null
         and r.counts_from = v_local::date + 1 and r.first_day <= r.counts_from
         and not exists (select 1 from public.onboarding o where o.space_id = m.space_id and o.user_id = m.user_id and o.from_old_app);
    end if;

    -- Missed-day deadlines (C5): urgent.$n$);

-- Admin home: who hasn't finished setting up; they aren't "with no family" until they have.
select pg_temp.patch('private.admin_waiting(uuid,uuid)'::regprocedure,
$o$                              and m.role not in ('owner', 'admin') and private.current_family(m.user_id, p_space) is null)$o$,
$n$                              and m.role not in ('owner', 'admin') and private.current_family(m.user_id, p_space) is null
                              and private.set_up(p_space, m.user_id))   -- NEWCOMERS$n$);
select pg_temp.patch('private.admin_waiting(uuid,uuid)'::regprocedure,
$o$    'no_buddy', (select pair from buddies),$o$,
$n$    'not_set_up', (select count(*) from public.memberships m where m.space_id = p_space and m.status = 'active'
                     and m.role not in ('owner', 'admin') and not private.set_up(p_space, m.user_id)),   -- NEWCOMERS
    'no_buddy', (select pair from buddies),$n$);
select pg_temp.patch('public.admin_members(uuid)'::regprocedure,
$o$               private.on_full_pause(p_space, m.user_id) as paused,$o$,
$n$               private.on_full_pause(p_space, m.user_id) as paused,
               private.set_up(p_space, m.user_id) as set_up,   -- NEWCOMERS$n$);
drop function pg_temp.patch(regprocedure, text, text, int);

-- Those who signed up already and whose first counted day hasn't come (Saturday's first sign-ups): the season's day is
-- theirs too. Anyone already counting keeps counting; no closed day changes. A function, so the tests run the same rule.
create function private.newcomers_back_fill()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare v_n integer;
begin
  update private.rules_first r
     set counts_from = f.first_day
    from private.season_first_days f
    join public.space_settings ss on ss.space_id = f.space_id and f.season = any (ss.open_seasons)
   where r.space_id = f.space_id and r.counts_from is null
     -- Signed up from the season's sign-up day on (Saturday 26 December): anyone earlier is already counting with their
     -- family and buddy, and goes on exactly as before.
     and r.since >= f.signups_from
     -- No day of theirs has closed from their Day 1 on: the update may land just after midnight, when Day 1 is today.
     and not exists (select 1 from public.day_results d
                      where d.space_id = r.space_id and d.user_id = r.user_id and d.day >= coalesce(r.first_day, 'infinity'::date))
     and f.first_day > private.member_date(r.space_id, r.user_id)
     and not exists (select 1 from public.onboarding o where o.space_id = r.space_id and o.user_id = r.user_id and o.from_old_app);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;
revoke all on function private.newcomers_back_fill() from public, anon, authenticated;
select private.newcomers_back_fill();
