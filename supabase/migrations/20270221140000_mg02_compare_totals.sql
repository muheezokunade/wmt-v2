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
--     reported, not gated: current streaks, old app vs v2. The two apps count a streak differently
--     (the old scoreboard counts a pardoned day and stops at a day with no actions; v2's
--     private.refresh_streak counts met and perfect days since the last miss), so a perfect move can
--     still differ. Gating waits on the Reviewer's ruling on #27 (13 Dec).
--   migration.assert_compare(scope)  raises, naming each gated check that is off.
-- migration.old_streaks holds each old member's streak as the old app's own scoreboard showed it
-- (export-old.sql, read-only). Private like the rest of the schema.

create table migration.old_streaks (
  user_id      uuid primary key,
  streak_days  integer not null,
  as_of        date
);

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
  streaks as (
    select os.streak_days as o, coalesce(st.streak, 0) as n
      from moved m
      join migration.old_streaks os on os.user_id = m.old_id
      left join stats st on st.user_id = m.new_id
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
  select 'streak: same as the old app', count(*), count(*) filter (where n = o), false,
         count(*) = count(*) filter (where n = o) from streaks
  union all
  select 'streak: v2 higher', 0, count(*) filter (where n > o), false, null from streaks
  union all
  select 'streak: v2 lower', 0, count(*) filter (where n < o), false, null from streaks;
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

revoke all on migration.old_streaks from public, anon, authenticated;
revoke execute on function migration.compare_totals(uuid[]), migration.assert_compare(uuid[]) from public, anon, authenticated;
