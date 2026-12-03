-- D-03: the day engine (07 App Spec C1, C10; 01 Engineering Design 7).
--
--   Ticks     task_days: one row per member, action and date. Members write only through
--             set_task_done(). A trigger is the referee for the cutoff: after the Space's lock
--             time (23:00 for WMT) in the member's own time zone (DEC-19), the day is locked. The
--             one exception (DEC-22): a tick made before the cutoff, synced late from a phone that
--             was offline, is accepted for up to 14 days after it.
--   Close     close_member_day() scores one member's day on the actions that counted that day:
--             100% perfect, at least the Space's standard (80%) met, otherwise missed; a missed
--             non-negotiable (MUST) action fails the day. Free days (DEC-17) and booked leave
--             (C6) pause the day. It writes day_results and settles the ledgers.
--   Schedule  pg_cron runs close_due_days() every 15 minutes: every active member's days whose
--             cutoff has passed and that have no result yet. Each member has their own clock
--             (DEC-19), so days close per member, not per Space (01 7 predates DEC-19).
--   Ledgers   coin_ledger and xp_ledger are append-only, one unique key per award. Settling a day
--             adds only the difference between what the day should have earned and what its rows
--             already hold, so a second run changes nothing, and a day corrected by a late tick
--             gets reversing rows, never edits (C1, C10). member_stats keeps the balances and the
--             streak in step.
--
-- Day awards (C1, C10): +1 coin and 10 XP for a met day; +3 coins and 20 XP for a perfect day
-- (instead, never both); the member's buddy on record that day gets +1 coin when the member is
-- perfect. The other XP rules, reward_rules, caps and "no XP while overdue" are G-03; missed-day
-- items (voice notes, donation) are D-05; notifications D-08; leave booking D-06; the free-days
-- list and time zone changes D-12; blocked days (DEC-21) come with D-05 and PAY-04.

create type public.day_status as enum ('perfect', 'met', 'missed', 'leave', 'free', 'no_tasks');

-- A task's rows can point at it together with its Space (composite keys, 01 5.5).
alter table public.tasks add constraint tasks_id_space_key unique (id, space_id);

-- Free days (DEC-17): the day doesn't count for anyone in the Space. D-12 adds the admin list.
create table public.free_days (
  space_id    uuid not null references public.spaces (id) on delete cascade,
  day         date not null,
  reason      text not null check (char_length(btrim(reason)) between 2 and 120),
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (space_id, day)
);

-- Leave days (C6): booked days don't count and protect the streak. D-06 adds booking, credits
-- and cancelling; the engine only reads booked days.
create table public.leave_days (
  id            uuid primary key default gen_random_uuid(),
  space_id      uuid not null references public.spaces (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  day           date not null,
  status        text not null default 'booked' check (status in ('booked', 'cancelled')),
  created_at    timestamptz not null default now(),
  cancelled_at  timestamptz
);
create unique index leave_days_booked_key on public.leave_days (space_id, user_id, day) where status = 'booked';

create table public.task_days (
  space_id     uuid not null,
  task_id      uuid not null,
  owner_id     uuid not null references public.profiles (id) on delete cascade,
  day          date not null,
  done         boolean not null,
  ticked_at    timestamptz not null,            -- when the member ticked (an offline tick keeps its own time)
  synced_at    timestamptz not null default now(),
  mutation_id  uuid not null unique,            -- the app's id for this tick: retries never count twice
  primary key (task_id, day),
  foreign key (task_id, space_id) references public.tasks (id, space_id) on delete cascade
);
create index task_days_owner_day_idx on public.task_days (owner_id, day);

create table public.day_results (
  space_id      uuid not null references public.spaces (id) on delete cascade,
  user_id       uuid not null references public.profiles (id) on delete cascade,
  day           date not null,
  status        public.day_status not null,
  tasks_total   smallint not null,
  tasks_done    smallint not null,
  pct           smallint not null check (pct between 0 and 100),
  must_missed   boolean not null default false,
  closed_at     timestamptz not null default now(),
  corrected_at  timestamptz,                    -- set when a late tick changed a closed day (C1)
  primary key (space_id, user_id, day)
);
create index day_results_user_day_idx on public.day_results (user_id, day desc);

create table public.coin_ledger (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references public.spaces (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  amount      integer not null check (amount <> 0),
  reason      text not null,
  key         text not null,                    -- day:2027-03-10, buddy:<member>:2027-03-10, then :c1, :c2 ... for corrections
  day         date,
  created_at  timestamptz not null default now(),
  unique (space_id, user_id, key)
);

create table public.xp_ledger (
  id          uuid primary key default gen_random_uuid(),
  space_id    uuid not null references public.spaces (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  amount      integer not null check (amount <> 0),
  reason      text not null,
  key         text not null,
  day         date,
  created_at  timestamptz not null default now(),
  unique (space_id, user_id, key)
);

create table public.member_stats (
  space_id         uuid not null references public.spaces (id) on delete cascade,
  user_id          uuid not null references public.profiles (id) on delete cascade,
  coins            integer not null default 0,
  xp               integer not null default 0,
  streak           integer not null default 0,
  best_streak      integer not null default 0,
  last_closed_day  date,
  updated_at       timestamptz not null default now(),
  primary key (space_id, user_id)
);

-- Ledgers are append-only. Rows go only when their member or Space is deleted (a cascade, which
-- runs inside the foreign key's own trigger).
create function private.ledger_append_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception '% is append-only', tg_table_name using errcode = '42501';
end;
$$;
create trigger coin_ledger_append_only before update or delete on public.coin_ledger
  for each row execute function private.ledger_append_only();
create trigger xp_ledger_append_only before update or delete on public.xp_ledger
  for each row execute function private.ledger_append_only();

-- member_stats follows the ledgers: every row adds its amount.
create function private.ledger_to_stats()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.member_stats as m (space_id, user_id, coins, xp)
  values (new.space_id, new.user_id,
          case when tg_table_name = 'coin_ledger' then new.amount else 0 end,
          case when tg_table_name = 'xp_ledger' then new.amount else 0 end)
  on conflict (space_id, user_id) do update
    set coins = m.coins + excluded.coins, xp = m.xp + excluded.xp, updated_at = now();
  return new;
end;
$$;
create trigger coin_ledger_stats after insert on public.coin_ledger
  for each row execute function private.ledger_to_stats();
create trigger xp_ledger_stats after insert on public.xp_ledger
  for each row execute function private.ledger_to_stats();

-- Clock --------------------------------------------------------------------------------------

-- The member's time zone in a Space: their own (DEC-19) unless the Space uses one for everyone.
create function private.member_time_zone(p_space uuid, p_user uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select case when s.use_member_time_zone then coalesce(p.time_zone, s.default_time_zone) else s.default_time_zone end
       from public.space_settings s left join public.profiles p on p.id = p_user
      where s.space_id = p_space),
    (select time_zone from public.profiles where id = p_user),
    'Africa/Lagos')
$$;

-- When the member's day p_day locks. A lock time from 00:00 to 02:00 falls on the next morning
-- (F-05 allows 20:00 to 02:00): with a midnight lock, the 10th locks at 00:00 on the 11th.
create function private.lock_at(p_space uuid, p_user uuid, p_day date)
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select ((p_day + case when s.lock_time <= time '02:00' then 1 else 0 end) + s.lock_time)
           at time zone private.member_time_zone(p_space, p_user)
    from (select coalesce((select lock_time from public.space_settings where space_id = p_space), time '23:00') as lock_time) s
$$;

-- The member's actions that count on p_day (D-01): inside the goal's month, before a drop, inside
-- the action's dates, and on its days (weekdays: Monday to Friday; days: 0 = Sunday).
create function private.tasks_on(p_space uuid, p_user uuid, p_day date)
returns setof public.tasks
language sql
stable
security definer
set search_path = ''
as $$
  select t.*
    from public.tasks t
    join public.goals g on g.id = t.goal_id
   where t.space_id = p_space and t.owner_id = p_user
     and g.month = date_trunc('month', p_day)::date
     and (g.dropped_from is null or p_day < g.dropped_from)
     and p_day >= t.effective_from and (t.effective_to is null or p_day <= t.effective_to)
     and case t.schedule
           when 'daily' then true
           when 'weekdays' then extract(isodow from p_day) between 1 and 5
           else extract(dow from p_day)::smallint = any (t.days)
         end
$$;

-- The referee (01 7): no tick after the cutoff, except an offline tick made before it and synced
-- within 14 days (DEC-22). No ticks for a day that hasn't started yet.
create function private.task_days_lock()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := private.rules_now();
  v_lock timestamptz := private.lock_at(new.space_id, new.owner_id, new.day);
begin
  if new.ticked_at > v_now then
    new.ticked_at := v_now;                       -- a phone's clock can't tick in the future
  end if;
  if new.day > (v_now at time zone private.member_time_zone(new.space_id, new.owner_id))::date then
    raise exception 'day_not_started' using errcode = 'P0001';
  end if;
  if v_now >= v_lock and (new.ticked_at >= v_lock or v_now >= v_lock + interval '14 days') then
    raise exception 'day_locked' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
create trigger task_days_lock before insert or update on public.task_days
  for each row execute function private.task_days_lock();

-- Settling ledgers ------------------------------------------------------------------------------

-- Makes the rows under p_key add up to p_target: nothing if they already do; otherwise one row for
-- the difference (the first under p_key itself, corrections under p_key:c1, p_key:c2 ...).
create function private.settle(p_ledger text, p_space uuid, p_user uuid, p_key text, p_target integer,
                               p_reason text, p_day date)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_net integer;
  v_rows integer;
begin
  if p_ledger not in ('coin_ledger', 'xp_ledger') then
    raise exception 'unknown ledger %', p_ledger;
  end if;
  execute format('select coalesce(sum(amount), 0), count(*) from public.%I
                   where space_id = $1 and user_id = $2 and (key = $3 or key like $3 || '':c%%'')', p_ledger)
    into v_net, v_rows using p_space, p_user, p_key;
  if v_net = p_target then
    return;
  end if;
  execute format('insert into public.%I (space_id, user_id, amount, reason, key, day) values ($1, $2, $3, $4, $5, $6)', p_ledger)
    using p_space, p_user, p_target - v_net,
          case when v_rows = 0 then p_reason else p_reason || ' (corrected)' end,
          case when v_rows = 0 then p_key else p_key || ':c' || v_rows end, p_day;
end;
$$;

-- The streak: on-track days since the last missed day. Leave, free days and days with no actions
-- neither break it nor add to it (C1: "the streak is protected").
create function private.refresh_streak(p_space uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_streak integer;
  v_last date;
  v_missed date;
begin
  select coalesce(max(day), '-infinity') into v_missed
    from public.day_results where space_id = p_space and user_id = p_user and status = 'missed';
  select count(*) filter (where status in ('met', 'perfect') and day > v_missed), max(day)
    into v_streak, v_last
    from public.day_results where space_id = p_space and user_id = p_user;
  insert into public.member_stats as m (space_id, user_id, streak, best_streak, last_closed_day)
  values (p_space, p_user, v_streak, v_streak, v_last)
  on conflict (space_id, user_id) do update
    set streak = excluded.streak, best_streak = greatest(m.best_streak, excluded.streak),
        last_closed_day = excluded.last_closed_day, updated_at = now();
end;
$$;

-- Closing a day -------------------------------------------------------------------------------

-- Scores one member's day and settles it. Safe to run any number of times; after a late tick it
-- corrects the day (reversing ledger rows, corrected_at, an audit line). Returns the status, or
-- null when the day hasn't locked yet.
create function private.close_member_day(p_space uuid, p_user uuid, p_day date)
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
begin
  if private.rules_now() < private.lock_at(p_space, p_user, p_day) then
    return null;
  end if;
  select * into s from public.space_settings where space_id = p_space;

  if exists (select 1 from public.free_days where space_id = p_space and day = p_day) then
    v_status := 'free';
  elsif exists (select 1 from public.leave_days
                 where space_id = p_space and user_id = p_user and day = p_day and status = 'booked') then
    v_status := 'leave';
  else
    select count(*), count(*) filter (where d.done), coalesce(bool_or(t.must and not coalesce(d.done, false)), false)
      into v_total, v_done, v_must_missed
      from private.tasks_on(p_space, p_user, p_day) t
      left join public.task_days d on d.task_id = t.id and d.day = p_day;
    if v_total = 0 then
      v_status := 'no_tasks';
    else
      v_pct := floor(v_done * 100.0 / v_total);
      v_status := case
        when v_must_missed and coalesce(s.non_negotiable_miss_is_missed_day, true) then 'missed'
        when v_done = v_total then 'perfect'
        when v_done * 100 >= coalesce(s.daily_standard_pct, 80) * v_total then 'met'
        else 'missed'
      end;
    end if;
  end if;

  select * into v_old from public.day_results where space_id = p_space and user_id = p_user and day = p_day;
  insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed)
  values (p_space, p_user, p_day, v_status, v_total, v_done, v_pct, v_must_missed)
  on conflict (space_id, user_id, day) do update
    set status = excluded.status, tasks_total = excluded.tasks_total, tasks_done = excluded.tasks_done,
        pct = excluded.pct, must_missed = excluded.must_missed, corrected_at = now()
    where (day_results.status, day_results.tasks_total, day_results.tasks_done, day_results.must_missed)
          is distinct from (excluded.status, excluded.tasks_total, excluded.tasks_done, excluded.must_missed);
  if v_old.day is not null and (v_old.status, v_old.tasks_total, v_old.tasks_done, v_old.must_missed)
       is distinct from (v_status, v_total, v_done, v_must_missed) then
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, null, 'day.corrected', 'day_results', p_user,
            jsonb_build_object('day', p_day, 'from', v_old.status, 'to', v_status,
                               'done', v_done, 'total', v_total));
  end if;

  -- Coins and XP for the day (+1 / +3, 10 / 20 XP; never both).
  perform private.settle('coin_ledger', p_space, p_user, 'day:' || p_day,
    case v_status when 'perfect' then 3 when 'met' then 1 else 0 end, 'Day ' || v_status::text, p_day);
  perform private.settle('xp_ledger', p_space, p_user, 'day:' || p_day,
    case v_status when 'perfect' then 20 when 'met' then 10 else 0 end, 'Day ' || v_status::text, p_day);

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

  perform private.refresh_streak(p_space, p_user);
  return v_status;
end;
$$;

-- Every active member's days whose cutoff has passed and that have no result yet, oldest first.
-- One run at a time; each member-day closes on its own, so one failure doesn't stop the rest
-- (the next run tries it again). Returns how many days it closed.
create function private.close_due_days(p_max_days integer default 60)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := private.rules_now();
  m record;
  v_day date;
  v_to date;
  v_closed integer := 0;
begin
  if not pg_try_advisory_xact_lock(hashtext('wmt.close_due_days')) then
    return 0;
  end if;
  for m in
    select ms.space_id, ms.user_id,
           (ms.created_at at time zone private.member_time_zone(ms.space_id, ms.user_id))::date as joined_on,
           (select max(r.day) from public.day_results r where r.space_id = ms.space_id and r.user_id = ms.user_id) as last_day
      from public.memberships ms
      join public.spaces sp on sp.id = ms.space_id and sp.status = 'active'
     where ms.status = 'active'
  loop
    -- The latest day whose cutoff has passed (with a lock after midnight, that can be two days back).
    v_to := (v_now at time zone private.member_time_zone(m.space_id, m.user_id))::date;
    while private.lock_at(m.space_id, m.user_id, v_to) > v_now loop
      v_to := v_to - 1;
    end loop;
    v_day := greatest(coalesce(m.last_day + 1, m.joined_on), v_to - p_max_days + 1);
    while v_day <= v_to loop
      begin
        perform private.close_member_day(m.space_id, m.user_id, v_day);
        v_closed := v_closed + 1;
      exception when others then
        raise warning 'close_member_day(%, %, %) failed: %', m.space_id, m.user_id, v_day, sqlerrm;
      end;
      v_day := v_day + 1;
    end loop;
  end loop;
  return v_closed;
end;
$$;

-- Ticking --------------------------------------------------------------------------------------

-- The app's one way to tick or untick an action (D-02 builds the screen). p_mutation is the app's
-- id for the tick, so a retry never counts twice; p_ticked_at is when the member tapped (an
-- offline tick syncs later with its own time, DEC-22). The newest tap wins. If the day had
-- already closed, it is scored again and corrected. Returns the day's progress.
create function public.set_task_done(p_task uuid, p_day date, p_done boolean, p_mutation uuid,
                                     p_ticked_at timestamptz default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
  v_task public.tasks;
  v_at timestamptz := least(coalesce(p_ticked_at, private.rules_now()), private.rules_now());
  v_total integer;
  v_done integer;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  select * into v_task from public.tasks where id = p_task and owner_id = v_user;
  if v_task.id is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not exists (select 1 from private.tasks_on(v_task.space_id, v_user, p_day) t where t.id = p_task) then
    raise exception 'task_not_on_day' using errcode = 'P0001';
  end if;

  if not exists (select 1 from public.task_days where mutation_id = p_mutation) then
    insert into public.task_days as d (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
    values (v_task.space_id, p_task, v_user, p_day, p_done, v_at, p_mutation)
    on conflict (task_id, day) do update
      set done = excluded.done, ticked_at = excluded.ticked_at, synced_at = now(), mutation_id = excluded.mutation_id
      where d.ticked_at <= excluded.ticked_at;
    if exists (select 1 from public.day_results where space_id = v_task.space_id and user_id = v_user and day = p_day) then
      perform private.close_member_day(v_task.space_id, v_user, p_day);
    end if;
  end if;

  select count(*), count(*) filter (where d.done) into v_total, v_done
    from private.tasks_on(v_task.space_id, v_user, p_day) t
    left join public.task_days d on d.task_id = t.id and d.day = p_day;
  return jsonb_build_object('day', p_day, 'done', v_done, 'total', v_total,
                            'pct', case when v_total = 0 then 0 else floor(v_done * 100.0 / v_total) end);
end;
$$;

-- RLS --------------------------------------------------------------------------------------------
-- A member sees their own; the Space's owner and admins see everyone's; the Buddy Family sees
-- ticks and day results once the member has consented (DEC-15). Free days: everyone in the Space.
-- Nobody writes through the API: ticks go through set_task_done(), the rest through the engine.
alter table public.free_days enable row level security;
alter table public.leave_days enable row level security;
alter table public.task_days enable row level security;
alter table public.day_results enable row level security;
alter table public.coin_ledger enable row level security;
alter table public.xp_ledger enable row level security;
alter table public.member_stats enable row level security;
revoke all on public.free_days, public.leave_days, public.task_days, public.day_results,
  public.coin_ledger, public.xp_ledger, public.member_stats from public, anon, authenticated;
grant select on public.free_days, public.leave_days, public.task_days, public.day_results,
  public.coin_ledger, public.xp_ledger, public.member_stats to authenticated;

create policy free_days_select on public.free_days for select to authenticated
  using (private.is_member(space_id));
create policy leave_days_select on public.leave_days for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));
create policy task_days_select on public.task_days for select to authenticated
  using (owner_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}')
         or private.family_can_see(owner_id));
create policy day_results_select on public.day_results for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}')
         or private.family_can_see(user_id));
create policy coin_ledger_select on public.coin_ledger for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));
create policy xp_ledger_select on public.xp_ledger for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));
create policy member_stats_select on public.member_stats for select to authenticated
  using (user_id = (select private.current_user_id()) or private.has_role(space_id, '{owner,admin}'));

revoke execute on function public.set_task_done(uuid, date, boolean, uuid, timestamptz) from public, anon;
grant execute on function public.set_task_done(uuid, date, boolean, uuid, timestamptz) to authenticated;
revoke execute on function private.member_time_zone(uuid, uuid), private.lock_at(uuid, uuid, date),
  private.tasks_on(uuid, uuid, date), private.task_days_lock(), private.settle(text, uuid, uuid, text, integer, text, date),
  private.refresh_streak(uuid, uuid), private.close_member_day(uuid, uuid, date), private.close_due_days(integer),
  private.ledger_append_only(), private.ledger_to_stats()
  from public, anon, authenticated;

-- Every 15 minutes (01 7). pg_cron runs it as the database owner.
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('wmt-close-due-days', '*/15 * * * *', 'select private.close_due_days()');
