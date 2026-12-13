-- MG-02: the dry run's compare becomes a gate (docs/migration-map.md, "Running it").
-- Until now run-and-compare.sql printed the totals and ended green whatever they said, so a Monday run
-- that moved the wrong number of coins went unnoticed. Now:
--   migration.compare_totals(scope)  one row per check, for the members in scope (old-app ids):
--     gated (the run fails when one is off):
--       members moved            every member in scope has a v2 account and was moved
--       coins (sum)              old coin transactions = v2 coin balance (moved members)
--       belt changed at switch   0 (Dec-45: everyone keeps their old belt)
--       XP after move above 0    0 (Dec-45: everyone starts with 0 XP)
--       check-ins unexplained    0: every old tick is in v2 or reported with a reason
--       old-app streaks loaded   every moved member who is active in the old app has their old streak
--       streak carried over      each one's carried streak = the old app's number
--   migration.assert_compare(scope)  raises, naming each gated check that is off.
--
-- Streaks at the switch (Reviewer's ruling, #27, 13 Dec 14:15, from Muheez's "recognise them"):
-- a moved member starts v2 with the OLD APP's current streak number, as its own scoreboard shows it
-- (export-old.sql reads it read-only into migration.old_streaks). It is not recomputed under v2's
-- rules, which count differently (the old app counts a pardoned day and stops at a day with no
-- actions). From the next day v2's rules apply:
--   member_stats.carried_streak / carried_at  the old number and the day it was true for.
--   private.refresh_streak  streak = carried_streak + v2's on-track days after carried_at, until a v2
--                           missed day after carried_at; from then on, v2's own count alone.
--   migration.run_carried_streaks  sets the carry for moved members, last in migration.run_history.
-- The move runs with wmt.migrating on, so a carried 7/30/100/365 earns no milestone XP and no
-- second certificate (Dec-50's old-streak certificates already cover them).

create table migration.old_streaks (
  user_id      uuid primary key,
  streak_days  integer not null,
  as_of        date
);

-- The carried streak: the old app's number and the day it was true for (see the header).
alter table public.member_stats
  add column carried_streak integer check (carried_streak >= 0),
  add column carried_at date,
  add constraint member_stats_carry_both check ((carried_streak is null) = (carried_at is null));

create function migration.compare_totals(p_scope uuid[])
returns table (check_name text, old_app bigint, v2 bigint, gated boolean, ok boolean)
language sql
stable
set search_path = ''
as $$
  with wmt as (select id from public.spaces where slug = 'wmt'),
  scope as (select distinct x as old_id from unnest(p_scope) x),
  moved as (
    select m.old_id::uuid as old_id, m.new_id
      from migration.id_map m join scope s on s.old_id::text = m.old_id
     where m.old_table = 'users'
  ),
  stats as (
    select st.* from public.member_stats st
     where st.space_id = (select id from wmt) and st.user_id in (select new_id from moved)
  ),
  coins as (
    select coalesce((select sum(c.amount) from migration.old_coin_transactions c
                      where c.user_id in (select old_id from moved)), 0)::bigint as old_app,
           coalesce((select sum(st.coins) from stats st), 0)::bigint as v2
  ),
  belts as (
    select count(*) filter (where coalesce(o.belt, 'white') <> coalesce(n.belt, 'white'))::bigint as changed
      from moved m
      left join lateral (select lower(split_part(h.to_belt, ' ', 1)) as belt from migration.old_belt_history h
                          where h.user_id = m.old_id
                          order by h.evaluation_date desc nulls last, h.created_at desc nulls last limit 1) o on true
      left join lateral (select b.belt from public.member_belts b
                          where b.user_id = m.new_id and b.space_id = (select id from wmt)
                          order by b.rank desc limit 1) n on true
  ),
  ticks as (
    select c.id,
           exists (select 1 from public.task_days d
                    where d.mutation_id = migration.stable_uuid('checkin:' || c.id)) as is_moved,
           exists (select 1 from migration.issues i
                    where i.kind = 'checkin_not_moved' and i.old_table = 'checkins' and i.old_id = c.id::text) as is_reported
      from migration.old_checkins c
     where c.user_id in (select old_id from moved)
  ),
  active as (
    select m.old_id, m.new_id from moved m join migration.old_users u on u.id = m.old_id where u.is_active
  ),
  streaks as (
    select os.streak_days as o, st.carried_streak as c
      from active a
      join migration.old_streaks os on os.user_id = a.old_id
      left join stats st on st.user_id = a.new_id
  )
  select 'members moved', (select count(*) from scope), (select count(*) from moved), true,
         (select count(*) from scope) = (select count(*) from moved)
  union all
  select 'coins (sum)', c.old_app, c.v2, true, c.old_app = c.v2 from coins c
  union all
  select 'belt changed at switch', 0, b.changed, true, b.changed = 0 from belts b
  union all
  select 'XP after move above 0', 0, (select count(*) from stats where xp > 0), true,
         not exists (select 1 from stats where xp > 0)
  union all
  select 'check-ins unexplained', 0, (select count(*) from ticks where not is_moved and not is_reported), true,
         not exists (select 1 from ticks where not is_moved and not is_reported)
  union all
  select 'old-app streaks loaded', (select count(*) from active), (select count(*) from streaks), true,
         (select count(*) from active) = (select count(*) from streaks)
  union all
  select 'streak carried over', count(*), count(*) filter (where c is not distinct from o), true,
         count(*) = count(*) filter (where c is not distinct from o) from streaks;
$$;

create function migration.assert_compare(p_scope uuid[])
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_bad text;
begin
  select string_agg(format('%s (old app %s, v2 %s)', t.check_name, t.old_app, t.v2), '; ' order by t.check_name)
    into v_bad
    from migration.compare_totals(p_scope) t
   where t.gated and not t.ok;
  if v_bad is not null then
    raise exception 'MG-02 compare failed: %', v_bad;
  end if;
end;
$$;

-- The carried streak in the streak, and the move that sets it -------------------------------------

-- v2's streak, on top of a carried old-app streak until v2 records a miss after it.
create or replace function private.refresh_streak(p_space uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_streak integer;
  v_last date;
  v_missed date;
  v_carry integer;
  v_carry_at date;
begin
  select carried_streak, carried_at into v_carry, v_carry_at
    from public.member_stats where space_id = p_space and user_id = p_user;
  select coalesce(max(day), '-infinity') into v_missed
    from public.day_results where space_id = p_space and user_id = p_user and status = 'missed';
  if v_carry_at is not null and v_missed <= v_carry_at then
    select v_carry + count(*) filter (where status in ('met', 'perfect') and day > v_carry_at), max(day)
      into v_streak, v_last
      from public.day_results where space_id = p_space and user_id = p_user;
  else
    select count(*) filter (where status in ('met', 'perfect') and day > v_missed), max(day)
      into v_streak, v_last
      from public.day_results where space_id = p_space and user_id = p_user;
  end if;
  insert into public.member_stats as m (space_id, user_id, streak, best_streak, last_closed_day)
  values (p_space, p_user, v_streak, v_streak, v_last)
  on conflict (space_id, user_id) do update
    set streak = excluded.streak, best_streak = greatest(m.best_streak, excluded.streak),
        last_closed_day = excluded.last_closed_day, updated_at = now();
end;
$$;

-- The move: each moved member's old-app streak (migration.old_streaks), carried as it is. Safe to run again.
create function migration.run_carried_streaks(p_email text default null, p_cutover date default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_was text := current_setting('wmt.migrating', true);
  r record;
  v_n integer := 0;
begin
  if v_space is null then raise exception 'no WMT space'; end if;
  perform set_config('wmt.migrating', 'on', true);   -- no milestone XP for a carried streak (Dec-45)
  for r in select im.new_id as uid, os.streak_days, os.as_of
             from migration.old_users u
             join migration.id_map im on im.old_table = 'users' and im.old_id = u.id::text
             join migration.old_streaks os on os.user_id = u.id
            where p_email is null or lower(u.email) = lower(p_email)
            order by u.id loop
    insert into public.member_stats as m (space_id, user_id, carried_streak, carried_at)
    values (v_space, r.uid, r.streak_days,
            coalesce(r.as_of, coalesce(p_cutover, (private.rules_now() at time zone 'Africa/Lagos')::date) - 1))
    on conflict (space_id, user_id) do update
      set carried_streak = excluded.carried_streak, carried_at = excluded.carried_at, updated_at = now();
    perform private.refresh_streak(v_space, r.uid);
    v_n := v_n + 1;
  end loop;
  perform set_config('wmt.migrating', coalesce(nullif(v_was, ''), 'off'), true);
  return jsonb_build_object('streaks_carried', v_n);
end;
$$;

-- run_history: everything it did before (renamed), then the carried streaks, once the old days are closed.
alter function migration.run_history(text, date) rename to run_history_before_carry;
create function migration.run_history(p_email text default null, p_cutover date default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  return migration.run_history_before_carry(p_email, p_cutover) || migration.run_carried_streaks(p_email, p_cutover);
end;
$$;

revoke all on migration.old_streaks from public, anon, authenticated;
revoke execute on function migration.run_carried_streaks(text, date), migration.run_history(text, date),
  migration.run_history_before_carry(text, date) from public, anon, authenticated;
revoke execute on function migration.compare_totals(uuid[]), migration.assert_compare(uuid[]) from public, anon, authenticated;
