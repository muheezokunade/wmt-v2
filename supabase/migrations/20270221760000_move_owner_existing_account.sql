-- MOVE-OWNER (#27, Reviewer 19 Dec 03:50): Muheez's "Move me" on production was kept on the old app
-- with "check-ins unexplained = 1".
--
-- The cause: migration.compare_totals counts an old check-in as unexplained unless it is in v2 or has a
-- checkin_not_moved report, and only migration.report_checkin_gaps writes those. The family move runs it
-- (run-and-compare.sql), but migration.move_one never did, so one check-in the move rightly leaves
-- behind (a December prayer action, a tick dated ahead, a duplicate) kept a member on the old app.
--
-- And an account that already uses v2 (Muheez's, since 15 Dec) would have had its own days closed again
-- by the old app's history (F18-06 only keeps days from the day of the move): results recomputed, open
-- missed-day items voided, day coins set to 0, and old December actions next to its own on Today.
--
-- The rule now: days already in v2 win.
--   migration.v2_from(member)       her first own v2 day: the earliest of her own actions (not the
--                                   built-in prayers, not moved ones) and her own ticks. Null for a
--                                   fresh account, so nothing below changes for one.
--   migration.keep_v2_days(email)   after migration.run: no old check-in from that day on, and her moved
--                                   old actions end the day before it (or go, if they start after it).
--   migration.run_history_steps     from that day on, a day v2 has closed keeps its result, coins and
--                                   items (v2_days_kept); the old app fills in the days before it.
--   migration.report_checkin_gaps   reason lived_in_v2 (after future); report_checkin_gaps_for(scope).
--   migration.move_one              records the check-ins it leaves behind, for her alone; any with no
--                                   known reason ("other") still keeps her on the old app.
--   migration.compare_totals        coins and XP she earned in v2 on her own days are left out, so the
--                                   checks compare only what the move brought.
-- Grants are kept by create or replace; new functions are the operator's only.

-- Her first own day in v2, or null for a fresh account.
create function migration.v2_from(p_user uuid)
returns date
language sql
stable
set search_path = ''
as $$
  select least(
    (select min(t.effective_from) from public.tasks t
      where t.owner_id = p_user and t.builtin is null
        and not exists (select 1 from migration.id_map im where im.old_table = 'tasks' and im.new_id = t.id)),
    (select min(d.day) from public.task_days d
      where d.owner_id = p_user
        and not exists (select 1 from migration.id_map im where im.old_table = 'tasks' and im.new_id = d.task_id)))
$$;

-- After migration.run, for one member: her own v2 days win over the old app's.
create function migration.keep_v2_days(p_email text)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_uid uuid;
  v_from date;
  v_ticks integer := 0;
  v_dropped integer := 0;
  v_ended integer := 0;
begin
  select im.new_id into v_uid
    from migration.old_users u join migration.id_map im on im.old_table = 'users' and im.old_id = u.id::text
   where lower(u.email) = lower(p_email);
  v_from := migration.v2_from(v_uid);
  if v_from is null then
    return jsonb_build_object('own_v2_from', null);
  end if;
  -- Old check-ins on her own v2 days stay behind (report_checkin_gaps: lived_in_v2).
  delete from public.task_days d using migration.id_map im
   where im.old_table = 'tasks' and im.new_id = d.task_id and d.owner_id = v_uid and d.day >= v_from;
  get diagnostics v_ticks = row_count;
  -- Moved old actions that start on or after that day go; the rest end the day before it.
  with gone as (
    delete from public.tasks t using migration.id_map im
     where im.old_table = 'tasks' and im.new_id = t.id and t.owner_id = v_uid and t.effective_from >= v_from
    returning t.id
  )
  delete from migration.id_map im using gone where im.old_table = 'tasks' and im.new_id = gone.id;
  get diagnostics v_dropped = row_count;
  update public.tasks t set effective_to = v_from - 1
    from migration.id_map im
   where im.old_table = 'tasks' and im.new_id = t.id and t.owner_id = v_uid and t.effective_from < v_from
     and (t.effective_to is null or t.effective_to >= v_from);
  get diagnostics v_ended = row_count;
  return jsonb_build_object('own_v2_from', v_from, 'checkins_left_out', v_ticks,
                            'actions_dropped', v_dropped, 'actions_ended', v_ended);
end;
$$;

-- The check-ins not moved, with their reason, for some old-app members (null: everyone moved).
create function migration.report_checkin_gaps_for(p_old_users uuid[], p_cutover date default null)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_cutover date := coalesce(p_cutover, (private.rules_now() at time zone 'Africa/Lagos')::date);
  v_this_month date := date_trunc('month', v_cutover)::date;
  v_counts jsonb;
begin
  drop table if exists mig_gaps;   -- called twice in one transaction (the dry run, a test)
  create temp table mig_gaps on commit drop as
  with mem as (
    select u.old_id, migration.v2_from(u.new_id) as own_from
      from migration.id_map u
     where u.old_table = 'users' and (p_old_users is null or u.old_id = any (p_old_users::text[]))
  )
  select c.id, c.goal_id, c.date, g.pillar, g.text, g.start_date, g.end_date,
         migration.new_id('tasks', c.goal_id || ':' || date_trunc('month', c.date)::date) as task_id,
         mem.own_from
    from migration.old_checkins c
    join mem on mem.old_id = c.user_id::text
    left join migration.old_goals g on g.id = c.goal_id
   where not exists (select 1 from public.task_days d where d.mutation_id = migration.stable_uuid('checkin:' || c.id));

  alter table mig_gaps add column reason text;
  update mig_gaps set reason = case
      when date > v_cutover then 'future'
      when own_from is not null and date >= own_from then 'lived_in_v2'
      when pillar is null then 'no_goal'
      when lower(pillar) not in ('faith', 'health', 'learning', 'work') then 'unknown_pillar'
      when date_trunc('month', date)::date >= v_this_month
           and lower(text) ~ '(pray|salah|salat|fajr|dhuhr|zuhr|asr|maghrib|isha)' then 'prayer_builtin'
      when task_id is null then 'outside_goal'
      when exists (select 1 from public.task_days d where d.task_id = mig_gaps.task_id and d.day = mig_gaps.date) then 'duplicate'
      else 'other' end;

  perform migration.report('checkin_not_moved', 'checkins', id::text,
                           jsonb_build_object('reason', reason, 'date', date, 'goal_id', goal_id))
     from mig_gaps;

  select coalesce(jsonb_object_agg(reason, n), '{}'::jsonb) into v_counts
    from (select reason, count(*) as n from mig_gaps group by reason) x;
  return v_counts;
end;
$$;

-- Everyone moved, as before (run-and-compare.sql, the family move).
create or replace function migration.report_checkin_gaps(p_cutover date default null)
returns jsonb
language sql
set search_path = ''
as $$
  select migration.report_checkin_gaps_for(null, p_cutover)
$$;

revoke execute on function migration.v2_from(uuid), migration.keep_v2_days(text),
  migration.report_checkin_gaps_for(uuid[], date) from public, anon, authenticated;

-- From her first own v2 day, v2's closed days are kept (F18-06's rule, from that day too).
create or replace function migration.run_history_steps(p_email text DEFAULT NULL::text, p_cutover date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_cutover date := coalesce(p_cutover, (private.rules_now() at time zone 'Africa/Lagos')::date);
  s public.space_settings;
  m record;
  d date;
  v_first date;
  v_closed integer := 0;
  v_coins integer := 0;
  v_floors integer := 0;
  v_items integer := 0;
  v_kept integer := 0;
  v_own date;
  v_n integer;
  v_xp integer;
  v_line integer;
  b record;
  c record;
begin
  if v_space is null then raise exception 'no WMT space'; end if;
  select * into s from public.space_settings where space_id = v_space;

  -- 5b. Free days for the whole Space (before any day is closed).
  insert into public.free_days (space_id, day, reason)
  select v_space, f.day, left(coalesce(nullif(btrim(f.reason), ''), 'Free day (moved from old app)'), 120)
    from migration.old_free_days f where f.day < v_cutover
  on conflict (space_id, day) do nothing;

  for m in select u.id as old_id, im.new_id as uid,
                  (im.moved_at at time zone 'Africa/Lagos')::date as moved_on   -- F18-06: the day they first moved
             from migration.old_users u
             join migration.id_map im on im.old_table = 'users' and im.old_id = u.id::text
            where p_email is null or lower(u.email) = lower(p_email)
            order by u.id loop

    -- 5b. Booked leave (past and future), before any of their days is closed.
    insert into public.leave_days (space_id, user_id, day, status, created_at)
    select v_space, m.uid, l.leave_date, 'booked', coalesce(l.booked_at, now())
      from migration.old_leave_bookings l
     where l.user_id = m.old_id and l.status = 'booked' and l.cancelled_at is null
       and not exists (select 1 from public.leave_days x where x.space_id = v_space and x.user_id = m.uid
                        and x.day = l.leave_date and x.status = 'booked');

    -- 6. Close every migrated day, oldest first, once.
    v_own := migration.v2_from(m.uid);
    select min(t.effective_from) into v_first
      from migration.id_map im join public.tasks t on t.id = im.new_id
     where im.old_table = 'tasks' and t.owner_id = m.uid;
    if v_first is not null then
      d := v_first;
      while d < v_cutover loop
        -- F18-06: a day on or after their first move that v2 has already closed is a day they lived
        -- in v2 (a later run with a later cutover reaches it). Leave its result, coins and items alone.
        if migration.new_id('closed_day', m.uid || ':' || d) is not null then
          null;
        elsif v_own is not null and d >= v_own then
          -- MOVE-OWNER: from her first own v2 day, v2's days win. A day v2 has closed keeps its result,
          -- coins and items; a day it hasn't closed yet is left for v2's own close.
          if exists (select 1 from public.day_results r where r.space_id = v_space and r.user_id = m.uid and r.day = d) then
            v_kept := v_kept + 1;
          end if;
        elsif d >= m.moved_on and exists (select 1 from public.day_results r
                                           where r.space_id = v_space and r.user_id = m.uid and r.day = d) then
          v_kept := v_kept + 1;
        else
          perform private.close_member_day(v_space, m.uid, d);
          -- History raises no new obligations (the old app's own come back in step 9).
          update public.miss_items set status = 'void', voided_at = now()
           where space_id = v_space and member_id = m.uid and day = d and status = 'open';
          -- No day coins twice: the old coin history has them (step 7).
          perform private.settle('coin_ledger', v_space, m.uid, 'day:' || d, 0, 'Moved from the old app: coins come from its history', d);
          for b in select distinct l.user_id from public.coin_ledger l
                    where l.space_id = v_space and l.key = 'buddy:' || m.uid || ':' || d loop
            perform private.settle('coin_ledger', v_space, b.user_id, 'buddy:' || m.uid || ':' || d, 0,
                                   'Moved from the old app: coins come from its history', d);
          end loop;
          perform migration.remember('closed_day', m.uid || ':' || d, m.uid);
          v_closed := v_closed + 1;
        end if;
        d := d + 1;
      end loop;
    end if;

    -- 7. Coins, every old transaction once.
    insert into public.coin_ledger (space_id, user_id, amount, reason, key, day)
    select v_space, m.uid, c2.amount, left('Old app: ' || coalesce(c2.reason, 'coins'), 120), 'legacy:' || c2.id, c2.ref_date
      from migration.old_coin_transactions c2
     where c2.user_id = m.old_id and c2.amount <> 0
    on conflict (space_id, user_id, key) do nothing;
    get diagnostics v_n = row_count;
    v_coins := v_coins + v_n;

    -- 8. Belt floor: XP up to the line of the belt they held, if their history earned less.
    select case lower(split_part(b2.to_belt, ' ', 1))
             when 'yellow' then 1000 when 'green' then 4000 when 'blue' then 9000
             when 'brown' then 18000 when 'black' then 36000 else 0 end
      into v_line
      from migration.old_belt_history b2 where b2.user_id = m.old_id
     order by b2.evaluation_date desc nulls last, b2.created_at desc nulls last limit 1;
    select coalesce(xp, 0) into v_xp from public.member_stats where space_id = v_space and user_id = m.uid;
    if coalesce(v_line, 0) > coalesce(v_xp, 0)
       and not exists (select 1 from public.xp_ledger where space_id = v_space and user_id = m.uid and key = 'legacy:belt-floor') then
      insert into public.xp_ledger (space_id, user_id, amount, reason, key)
      values (v_space, m.uid, v_line - coalesce(v_xp, 0), 'belt_floor', 'legacy:belt-floor');
      v_floors := v_floors + 1;
    end if;

    -- 9. Obligations still open in the old app.
    for c in select * from migration.old_penalties p2 where p2.user_id = m.old_id and p2.settled_at is null and p2.date < v_cutover loop
      if lower(c.kind) ~ 'buddy' then
        perform migration.report('open_buddy_note', 'penalties', c.id::text, jsonb_build_object('kind', c.kind, 'date', c.date));
        continue;
      end if;
      insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds, amount_kobo)
      values (v_space, m.uid, m.uid, c.date,
              case when lower(c.kind) ~ 'donation' then 'donation' else 'reflection_note' end::public.miss_item_kind,
              case when lower(c.kind) ~ 'donation' then ((c.date + 3) + time '23:00') at time zone 'Africa/Lagos'
                   else ((c.date + 1) + coalesce(s.miss_notes_due_time, time '09:00')) at time zone 'Africa/Lagos' end,
              case when lower(c.kind) ~ 'donation' then null else coalesce(s.reflection_note_min_seconds, 300) end,
              case when lower(c.kind) ~ 'donation' then coalesce(s.miss_pledge_kobo, 500000) end)
      on conflict (space_id, member_id, day, kind) do update
        set status = 'open', voided_at = null, due_at = excluded.due_at
        where public.miss_items.status = 'void';
      get diagnostics v_n = row_count;
      v_items := v_items + v_n;
    end loop;
  end loop;

  return jsonb_build_object('days_closed', v_closed, 'coins', v_coins, 'belt_floors', v_floors, 'obligations', v_items,
                            'v2_days_kept', v_kept);
end;
$function$;

create or replace function migration.compare_totals(p_scope uuid[])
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
  -- MOVE-OWNER: a moved member who already used v2 (her first own v2 day) keeps what she earned
  -- there. Those coins and that XP are left out, so the checks compare only what the move brought.
  -- A fresh account has no own v2 day, and nothing is left out.
  own as (
    select mv.new_id, migration.v2_from(mv.new_id) as v_from from moved mv
  ),
  own_coins as (
    select coalesce(sum(l.amount), 0)::bigint as n
      from public.coin_ledger l join own o on o.new_id = l.user_id
     where o.v_from is not null and l.space_id = (select id from wmt) and l.key not like 'legacy:%'
       and coalesce(l.day, (l.created_at at time zone 'Africa/Lagos')::date) >= o.v_from
  ),
  moved_xp as (
    select st.user_id,
           st.xp - coalesce((select sum(x.amount) from public.xp_ledger x
                              where o.v_from is not null and x.space_id = st.space_id and x.user_id = st.user_id
                                and coalesce(x.day, (x.created_at at time zone 'Africa/Lagos')::date) >= o.v_from), 0) as xp
      from stats st join own o on o.new_id = st.user_id
  ),
  coins as (
    select coalesce((select sum(c.amount) from migration.old_coin_transactions c
                      where c.user_id in (select old_id from moved)), 0)::bigint as old_app,
           coalesce((select sum(st.coins) from stats st), 0)::bigint - (select n from own_coins) as v2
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
  select 'XP after move above 0', 0, (select count(*) from moved_xp where xp > 0), true,
         not exists (select 1 from moved_xp where xp > 0)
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

create or replace function migration.move_one(p_request uuid, p_cutover date)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  r public.move_requests;
  v_email text;
  v_old uuid;
  v_moved_at timestamptz;
  v_bad text[];
  v_err text;
begin
  select * into r from public.move_requests where id = p_request for update;
  if r.id is null or r.status <> 'moving' then
    return jsonb_build_object('status', coalesce(r.status, 'unknown'));
  end if;
  select u.email into v_email from auth.users u where u.id = r.user_id;
  select o.id into v_old from migration.old_users o where v_email is not null and lower(o.email) = lower(v_email);
  if v_old is null then
    update public.move_requests set status = 'no_old_account', finished_at = now() where id = r.id;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (r.space_id, null, 'migration.no_old_account', 'move_requests', r.id, '{}'::jsonb);
    return jsonb_build_object('status', 'no_old_account');
  end if;

  -- moved_before (until #404): moved on an earlier day than the cutover, so never run again.
  select m.moved_at into v_moved_at from migration.id_map m where m.old_table = 'users' and m.old_id = v_old::text;
  if v_moved_at is not null and (v_moved_at at time zone 'Africa/Lagos')::date < p_cutover then
    update public.move_requests set status = 'moved', finished_at = now() where id = r.id;
    insert into public.old_app_accounts (user_id, source) values (r.user_id, 'move_me') on conflict (user_id) do nothing;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (r.space_id, null, 'migration.moved', 'move_requests', r.id, jsonb_build_object('already_moved', true));
    return jsonb_build_object('status', 'moved', 'already_moved', true);
  end if;

  begin
    perform migration.run(v_email);
    perform migration.keep_v2_days(v_email);                -- MOVE-OWNER: her own v2 days win
    perform migration.run_history(v_email, p_cutover);
    perform migration.run_records(v_email, p_cutover);
    -- MOVE-OWNER: the check-ins the move leaves behind are recorded with their reason, as the family
    -- move does (run-and-compare.sql). One with no known reason ("other") still keeps her on the old app.
    perform migration.report_checkin_gaps_for(array[v_old], p_cutover);
    select array_agg(t.check_name order by t.check_name) into v_bad
      from migration.compare_totals(array[v_old]) t where t.gated and not t.ok;
    if exists (select 1 from migration.issues i join migration.old_checkins c on c.id::text = i.old_id
                where i.kind = 'checkin_not_moved' and i.old_table = 'checkins' and c.user_id = v_old
                  and i.detail ->> 'reason' = 'other')
       and not ('check-ins unexplained' = any (coalesce(v_bad, '{}'))) then
      v_bad := array(select x from unnest(coalesce(v_bad, '{}') || 'check-ins unexplained'::text) x order by x);
    end if;
    if v_bad is not null then
      raise exception 'mg04_totals_differ' using errcode = 'P0001';
    end if;
  exception when others then
    -- Everything the move did is rolled back; she stays on the old app.
    v_err := case when sqlerrm = 'mg04_totals_differ' then null else sqlstate end;
    update public.move_requests
       set status = 'kept_on_old_app', finished_at = now(),
           failed_checks = coalesce(v_bad, array['error ' || coalesce(v_err, '?')])
     where id = r.id;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (r.space_id, null, 'migration.kept_on_old_app', 'move_requests', r.id,
            jsonb_build_object('failed_checks', coalesce(v_bad, array['error ' || coalesce(v_err, '?')])));
    return jsonb_build_object('status', 'kept_on_old_app', 'failed_checks', coalesce(v_bad, array['error ' || coalesce(v_err, '?')]));
  end;

  update public.move_requests set status = 'moved', finished_at = now() where id = r.id;
  insert into public.old_app_accounts (user_id, source) values (r.user_id, 'move_me') on conflict (user_id) do nothing;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (r.space_id, null, 'migration.moved', 'move_requests', r.id, jsonb_build_object('cutover', p_cutover));
  return jsonb_build_object('status', 'moved');
end;
$$;
