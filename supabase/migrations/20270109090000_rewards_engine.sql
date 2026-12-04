-- G-03: the rewards engine (07 C10; DEC-13). D-03 already keeps append-only coin and XP ledgers
-- (one unique key per award) and member_stats built from them. This adds:
--   reward_rules     the XP for each way of earning it, per Space, so admins can change them
--                    (starting values from C10; a Space without a row uses the starting value).
--   One gate for XP  a BEFORE INSERT trigger on xp_ledger: while anything is overdue (a voice note,
--                    donation or fee; overdue_items) no XP is earned; XP from anything other than
--                    the member's own day result, reviews, goals and milestones is capped at 30 a
--                    day, under a per-member-per-day lock so rapid tapping can't beat it.
--   New awards       Close your day (5, once a day); the whole family on track the same day (15
--                    each); streak milestones of 7, 30, 100 and 365 days (50, 150, 300, 500).
--                    Checking on a quiet family member (10, D-13) now goes through the same gate.
--   The day's XP     from reward_rules (close_member_day, otherwise unchanged).
--   A check          private.stats_drift(): members whose balances don't equal their ledgers.
-- Reversing rows (a corrected day) pass the gate untouched: corrections always apply.

create table public.reward_rules (
  space_id    uuid not null references public.spaces (id) on delete cascade,
  rule        text not null check (rule ~ '^[a-z0-9_]{2,40}$'),
  xp          integer not null check (xp between 0 and 10000),
  capped      boolean not null default false,       -- counts toward the daily cap on "other" XP
  updated_at  timestamptz not null default now(),
  primary key (space_id, rule)
);
alter table public.reward_rules enable row level security;
revoke all on public.reward_rules from public, anon, authenticated;
grant select on public.reward_rules to authenticated;
create policy reward_rules_select on public.reward_rules for select to authenticated using (private.is_member(space_id));

-- The starting values (C10). capped: what counts toward the 30-a-day cap.
create function private.reward_defaults()
returns table (rule text, xp integer, capped boolean)
language sql
immutable
set search_path = ''
as $$
  values ('day_met', 10, false), ('day_perfect', 20, false),
         ('close_day', 5, true), ('buddy_checkin', 5, true), ('quiet_check', 10, true), ('family_on_track', 15, true),
         ('weekly_review', 25, false), ('perfect_week', 50, false), ('month_review', 50, false), ('goal_hit', 100, false),
         ('streak_7', 50, false), ('streak_30', 150, false), ('streak_100', 300, false), ('streak_365', 500, false),
         ('invite_trial', 100, false), ('daily_cap_other', 30, false)
$$;

insert into public.reward_rules (space_id, rule, xp, capped)
select s.id, d.rule, d.xp, d.capped from public.spaces s cross join private.reward_defaults() d
on conflict do nothing;

-- A Space's XP for a rule (its own row, else the starting value).
create function private.reward_xp(p_space uuid, p_rule text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select xp from public.reward_rules where space_id = p_space and rule = p_rule),
                  (select xp from private.reward_defaults() where rule = p_rule), 0)
$$;

create function private.reward_capped(p_space uuid, p_rule text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select capped from public.reward_rules where space_id = p_space and rule = p_rule),
                  (select capped from private.reward_defaults() where rule = p_rule), false)
$$;

-- The gate (DEC-13). Runs for every new XP row; corrections (negative rows) always pass.
create function private.xp_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_used integer;
  v_cap integer;
begin
  if new.amount < 0 then return new; end if;
  new.day := coalesce(new.day, private.member_date(new.space_id, new.user_id));
  -- Nothing while something is overdue. Day results are settled by the day engine, where an
  -- overdue item at the lock already makes the day missed (no XP), and later corrections apply.
  if new.key not like 'day:%'
     and (exists (select 1 from private.overdue_items(new.space_id, new.user_id, private.rules_now()))
          or exists (select 1 from public.subscriptions sub where sub.space_id = new.space_id and sub.user_id = new.user_id
                      and sub.status = 'blocked')) then
    return null;
  end if;
  if private.reward_capped(new.space_id, new.reason) then
    -- One member's awards for a day wait for each other, so the cap holds under rapid tapping.
    perform pg_advisory_xact_lock(hashtextextended('xp-cap:' || new.user_id || ':' || new.day, 0));
    v_cap := private.reward_xp(new.space_id, 'daily_cap_other');
    select coalesce(sum(amount), 0) into v_used
      from public.xp_ledger x
     where x.space_id = new.space_id and x.user_id = new.user_id and x.day = new.day
       and private.reward_capped(x.space_id, x.reason);
    new.amount := least(new.amount, v_cap - v_used);
    if new.amount <= 0 then return null; end if;
  end if;
  return new;
end;
$$;
create trigger xp_ledger_gate before insert on public.xp_ledger
  for each row execute function private.xp_gate();

-- Awards one rule's XP under a unique key (nothing twice). Returns the XP actually awarded.
create function private.award_xp(p_space uuid, p_user uuid, p_rule text, p_key text, p_day date default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_xp integer := private.reward_xp(p_space, p_rule);
  v_id uuid;
  v_amount integer;
begin
  if v_xp <= 0 then return 0; end if;
  insert into public.xp_ledger (space_id, user_id, amount, reason, key, day)
  values (p_space, p_user, v_xp, p_rule, p_key, p_day)
  on conflict (space_id, user_id, key) do nothing
  returning id, amount into v_id, v_amount;
  return coalesce(v_amount, 0);
end;
$$;

-- Close your day: 5 XP the first time a day is closed.
create function private.journal_xp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.award_xp(new.space_id, new.user_id, 'close_day', 'close:' || new.day, new.day);
  return null;
end;
$$;
create trigger journal_entries_xp after insert on public.journal_entries
  for each row execute function private.journal_xp();

-- The whole family on track the same day: 15 XP each, once, when the last of them closes on track.
create function private.family_day_xp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_family uuid;
  v_members uuid[];
begin
  if new.status not in ('met', 'perfect') then return null; end if;
  select fm.family_id into v_family from public.buddy_family_members fm
   where fm.space_id = new.space_id and fm.user_id = new.user_id
     and fm.joined_on <= new.day and (fm.left_on is null or fm.left_on > new.day)
   limit 1;
  if v_family is null then return null; end if;
  select array_agg(fm.user_id) into v_members from public.buddy_family_members fm
   where fm.family_id = v_family and fm.joined_on <= new.day and (fm.left_on is null or fm.left_on > new.day);
  if cardinality(v_members) < 2 then return null; end if;
  if (select count(*) from public.day_results r
       where r.space_id = new.space_id and r.day = new.day and r.user_id = any (v_members) and r.status in ('met', 'perfect'))
     = cardinality(v_members) then
    perform private.award_xp(new.space_id, m, 'family_on_track', format('family-day:%s:%s', v_family, new.day), new.day)
      from unnest(v_members) m;
  end if;
  return null;
end;
$$;
create trigger day_results_family_xp after insert or update of status on public.day_results
  for each row execute function private.family_day_xp();

-- Streak milestones: 7, 30, 100 and 365 days in a row, once per run.
create function private.streak_xp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  foreach n in array array[7, 30, 100, 365] loop
    if new.streak >= n and coalesce(old.streak, 0) < n then
      perform private.award_xp(new.space_id, new.user_id, 'streak_' || n,
        format('streak-%s:%s', n, coalesce(new.last_closed_day, private.member_date(new.space_id, new.user_id)) - (new.streak - 1)),
        new.last_closed_day);
    end if;
  end loop;
  return null;
end;
$$;
create trigger member_stats_streak_xp after insert or update of streak on public.member_stats
  for each row execute function private.streak_xp();

-- Balances must rebuild exactly from the ledgers. Rows here mean they don't.
create function private.stats_drift()
returns table (space_id uuid, user_id uuid, coins integer, ledger_coins bigint, xp integer, ledger_xp bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select m.space_id, m.user_id, m.coins, coalesce(c.sum, 0), m.xp, coalesce(x.sum, 0)
    from public.member_stats m
    left join (select l.space_id, l.user_id, sum(l.amount) from public.coin_ledger l group by 1, 2) c
      on c.space_id = m.space_id and c.user_id = m.user_id
    left join (select l.space_id, l.user_id, sum(l.amount) from public.xp_ledger l group by 1, 2) x
      on x.space_id = m.space_id and x.user_id = m.user_id
   where m.coins <> coalesce(c.sum, 0) or m.xp <> coalesce(x.sum, 0)
$$;

revoke execute on function private.reward_defaults(), private.reward_xp(uuid, text), private.reward_capped(uuid, text),
  private.xp_gate(), private.award_xp(uuid, uuid, text, text, date), private.journal_xp(), private.family_day_xp(),
  private.streak_xp(), private.stats_drift() from public, anon, authenticated;

-- New Spaces start with the C10 values.
create function private.seed_reward_rules()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.reward_rules (space_id, rule, xp, capped)
  select new.id, d.rule, d.xp, d.capped from private.reward_defaults() d on conflict do nothing;
  return null;
end;
$$;
create trigger spaces_reward_rules after insert on public.spaces
  for each row execute function private.seed_reward_rules();
revoke execute on function private.seed_reward_rules() from public, anon, authenticated;

-- The day engine, with the day's XP from reward_rules (otherwise as in D-06) -----------------------

create or replace function private.close_member_day(p_space uuid, p_user uuid, p_day date)
returns public.day_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  s public.space_settings;
  v_total integer := 0;
  v_done integer := 0;
  v_must_missed boolean := false;
  v_status public.day_status;
  v_pct integer := 0;
  v_old public.day_results;
  v_buddy uuid;
  v_blocked boolean := false;
begin
  if private.rules_now() < private.lock_at(p_space, p_user, p_day) then
    return null;
  end if;
  select * into s from public.space_settings where space_id = p_space;

  if exists (select 1 from public.free_days where space_id = p_space and day = p_day) then
    v_status := 'free';
  elsif exists (select 1 from public.pauses
                 where space_id = p_space and user_id = p_user and cancelled_at is null and p_day between start_day and end_day) then
    v_status := 'paused';                                    -- DEC-24: nothing counts; the streak is frozen
  elsif exists (select 1 from public.leave_days
                 where space_id = p_space and user_id = p_user and day = p_day and status = 'booked') then
    v_status := 'leave';
  else
    -- DEC-21: a day on which ticking was blocked (something overdue at the lock) is a missed day.
    v_blocked := coalesce(s.blocked_day_is_missed, true)
      and exists (select 1 from private.overdue_items(p_space, p_user, private.lock_at(p_space, p_user, p_day)));
    select count(*), count(*) filter (where d.done), coalesce(bool_or(t.must and not coalesce(d.done, false)), false)
      into v_total, v_done, v_must_missed
      from private.tasks_on(p_space, p_user, p_day) t
      left join public.task_days d on d.task_id = t.id and d.day = p_day;
    if v_total = 0 then
      v_status := case when v_blocked then 'missed' else 'no_tasks' end;
    else
      v_pct := floor(v_done * 100.0 / v_total);
      v_status := case
        when v_blocked then 'missed'
        when v_must_missed and coalesce(s.non_negotiable_miss_is_missed_day, true) then 'missed'
        when v_done = v_total then 'perfect'
        when v_done * 100 >= coalesce(s.daily_standard_pct, 80) * v_total then 'met'
        else 'missed'
      end;
    end if;
  end if;

  -- A granted pardon (C6) turns a missed day into a pardoned one.
  if v_status = 'missed' and exists (select 1 from public.pardon_requests
                                      where space_id = p_space and member_id = p_user and day = p_day and status = 'granted') then
    v_status := 'pardoned';
  end if;

  select * into v_old from public.day_results where space_id = p_space and user_id = p_user and day = p_day;
  insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
  values (p_space, p_user, p_day, v_status, v_total, v_done, v_pct, v_must_missed, v_blocked)
  on conflict (space_id, user_id, day) do update
    set status = excluded.status, tasks_total = excluded.tasks_total, tasks_done = excluded.tasks_done,
        pct = excluded.pct, must_missed = excluded.must_missed, blocked = excluded.blocked, corrected_at = now()
    where (day_results.status, day_results.tasks_total, day_results.tasks_done, day_results.must_missed)
          is distinct from (excluded.status, excluded.tasks_total, excluded.tasks_done, excluded.must_missed);
  if v_old.day is not null and (v_old.status, v_old.tasks_total, v_old.tasks_done, v_old.must_missed)
       is distinct from (v_status, v_total, v_done, v_must_missed) then
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, null, 'day.corrected', 'day_results', p_user,
            jsonb_build_object('day', p_day, 'from', v_old.status, 'to', v_status,
                               'done', v_done, 'total', v_total));
  end if;

  -- Coins and XP for the day (+1 / +3 coins; XP from reward_rules; never both).
  perform private.settle('coin_ledger', p_space, p_user, 'day:' || p_day,
    case v_status when 'perfect' then 3 when 'met' then 1 else 0 end, 'Day ' || v_status::text, p_day);
  -- G-03: the day's XP comes from reward_rules (10 / 20 to start). A blocked day is missed, so a
  -- day with something overdue at its lock earns nothing (DEC-13).
  perform private.settle('xp_ledger', p_space, p_user, 'day:' || p_day,
    case v_status when 'perfect' then private.reward_xp(p_space, 'day_perfect')
                  when 'met' then private.reward_xp(p_space, 'day_met') else 0 end, 'Day ' || v_status::text, p_day);

  -- The buddy on record that day gets +1 coin when the member is perfect (C10).
  select case when member_a = p_user then member_b else member_a end into v_buddy
    from public.buddy_pairs
   where space_id = p_space and kind = 'buddy' and p_user in (member_a, member_b)
     and started_on <= p_day and (ended_on is null or p_day < ended_on)
   order by started_on desc limit 1;
  if v_buddy is not null then
    perform private.settle('coin_ledger', p_space, v_buddy, 'buddy:' || p_user || ':' || p_day,
      case when v_status = 'perfect' then 1 else 0 end, 'Your buddy had a perfect day', p_day);
  end if;

  -- The missed-day items the Space asks for (D-05), or none if the day isn't (or is no longer) missed.
  perform private.sync_miss_items(p_space, p_user, p_day, v_status = 'missed', v_buddy);

  perform private.refresh_streak(p_space, p_user);
  return v_status;
end;
$$;
