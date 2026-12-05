-- Dec-45, as revised by Muheez on 5 Dec (15:35 Lagos): "Let everyone start from 0 XP but retain
-- their belt."
--
-- The first full dry run showed 38 members promoted by the move: v2 gives belts by XP alone, and
-- history earned XP. The first fix (hold the old belt until the first live XP) would have let that
-- first XP jump a member several belts at once. So instead:
--   1. Every moved member starts v2 with 0 XP. History (check-ins, goals, coins, journal) still
--      moves in full; only its XP is not written. This also covers step 8's belt floor.
--   2. Each moved member keeps their old-app belt, and every belt below it, as reached.
--   3. After the switch, G-04's rule applies unchanged: the next belt is reached when v2 XP
--      crosses its line. A belt already reached is never written again (promote_belts' on
--      conflict), so a Yellow member gets nothing new at 1,000 XP and Green at 4,000.

-- 1. No XP while the move runs. migration.run_history sets wmt.migrating for its own transaction.
create or replace function private.xp_gate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_used integer;
  v_cap integer;
begin
  -- Dec-45: moved history earns no XP (corrections included, so nothing nets out below 0).
  if coalesce(current_setting('wmt.migrating', true), '') = 'on' then return null; end if;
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

-- 2. The move's history step, wrapped: the steps themselves are unchanged (renamed).
alter function migration.run_history(text, date) rename to run_history_steps;

create function migration.run_history(p_email text default null, p_cutover date default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_kept integer;
  r jsonb;
begin
  perform set_config('wmt.migrating', 'on', true);
  r := migration.run_history_steps(p_email, p_cutover);
  perform set_config('wmt.migrating', 'off', true);

  -- The old belt and every belt below it, as reached, already seen (no celebration for a belt
  -- they already had). White for anyone the old app never evaluated.
  with old_belt as (
    select im.new_id as uid,
           coalesce(ob.rank, 0) as rank,
           coalesce(ob.reached::timestamptz, now()) as reached_at
      from migration.old_users u
      join migration.id_map im on im.old_table = 'users' and im.old_id = u.id::text
      left join lateral (
        select l.rank, b.evaluation_date as reached
          from migration.old_belt_history b
          join private.belt_lines() l on l.belt = lower(split_part(b.to_belt, ' ', 1))
         where b.user_id = u.id
         order by b.evaluation_date desc nulls last, b.created_at desc nulls last
         limit 1) ob on true
     where p_email is null or lower(u.email) = lower(p_email)
  )
  insert into public.member_belts (space_id, user_id, belt, rank, xp_at, reached_at, seen_at)
  select v_space, o.uid, l.belt, l.rank, 0, o.reached_at, now()
    from old_belt o
    join private.belt_lines() l on l.rank <= o.rank
  on conflict do nothing;
  get diagnostics v_kept = row_count;

  -- Step 8's belt floor wrote nothing (no XP in the move), so its count is dropped.
  return (r - 'belt_floors') || jsonb_build_object('belts_written', v_kept);
end;
$$;

revoke execute on function migration.run_history(text, date), migration.run_history_steps(text, date)
  from public, anon, authenticated;
