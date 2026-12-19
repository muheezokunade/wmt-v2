-- OWNER-CLEANUP (#27, Reviewer 19 Dec 07:20, Muheez said yes): a one-off, for WMT's owner alone.
--
-- His "Move me" went through on 19 Dec under MOVE-OWNER's rule (#586): his own v2 days 15-18 Dec won.
-- Those were test days (16-18 Dec closed missed, with missed-day items, one voice note sent on WhatsApp
-- and waiting for an admin, ticking blocked). This makes 15-18 Dec as if he had been moved fresh:
--   1. His v2 XP for those days goes back to 0 (the app's own settle, which writes a correction row).
--   2. His v2 ticks on those days go, and his own v2 actions and built-in prayers start on 19 Dec.
--   3. His old-app actions cover 15-18 Dec again (#586 had ended them on 14 Dec), and his old-app
--      check-ins for those days go in, as migration.run puts them in. His December prayer actions stay
--      the built-in five (they have no old-app action to go on).
--   4. Each day is closed again as the move closes history (run_history_steps, step 6): close_member_day
--      (a day.corrected audit row), then its missed-day items voided, a pending extension expired, a
--      bail-out refunded, the day's coins and his buddy's coin for it settled to 0 (the old app's coin
--      history has them). Nothing new is owed for history.
--   5. The notifications about those days and items go: "Yesterday was missed", "Please send it again",
--      the buddy's "voice note" ask, and any queued here.
--   6. The gap rows for the check-ins now placed go; the rest get their reason again.
--   7. MG-02 for him alone (coins, belt, XP, check-ins unexplained, streaks). If any check is off,
--      everything above is rolled back.
--   8. One audit_log row, migration.owner_cleanup, with the counts.
-- Nothing else: no other member's days, not his membership or owner role, nothing on 19 Dec or later.
-- Counts only: no names, emails or old-app ids are printed.
--
-- How to run (production's SQL Editor, or psql):
--   1. Put his user id on the line below, in place of PASTE-HIS-USER-ID. Leave apply as 'no'.
--   2. Run the whole file. A dry run changes nothing: it ends with an error that starts "DRY RUN" and
--      gives the counts before and after. Read them.
--   3. Change apply to 'yes' and run it again. It ends with a table of counts before and after, and
--      MG-02's checks for him (1 = ok).
-- (A setting is used rather than psql's \set because the SQL Editor doesn't run \set. A value set
-- earlier in the same session, as the staging proof does, is kept.)
select set_config('owner_cleanup.user_id',
                  coalesce(nullif(current_setting('owner_cleanup.user_id', true), ''), 'PASTE-HIS-USER-ID'), false) as user_id_set,
       set_config('owner_cleanup.apply',
                  coalesce(nullif(current_setting('owner_cleanup.apply', true), ''), 'no'), false) as apply;

-- Counts for him: before, after, and in the dry run's message.
create or replace function pg_temp.oc_counts(p_user uuid)
returns table (what text, n bigint)
language sql
stable
as $$
  with wmt as (select id from public.spaces where slug = 'wmt'),
  old as (select im.old_id::uuid as id from migration.id_map im where im.old_table = 'users' and im.new_id = p_user),
  migrated as (select im.new_id as id from migration.id_map im where im.old_table = 'tasks'),
  days as (select d::date as day from generate_series('2026-12-15'::date, '2026-12-18', '1 day') d)
  select 'v2 ticks 15-18 Dec, his own actions', count(*) from public.task_days td join public.tasks t on t.id = td.task_id
   where td.owner_id = p_user and td.day in (select day from days) and t.builtin is null and t.id not in (select id from migrated)
  union all
  select 'v2 ticks 15-18 Dec, built-in prayers', count(*) from public.task_days td join public.tasks t on t.id = td.task_id
   where td.owner_id = p_user and td.day in (select day from days) and t.builtin is not null
  union all
  select 'old-app ticks 15-18 Dec in v2', count(*) from public.task_days td
   where td.owner_id = p_user and td.day in (select day from days) and td.task_id in (select id from migrated)
  union all
  select 'old-app check-ins 15-18 Dec (all)', count(*) from migration.old_checkins c
   where c.user_id in (select id from old) and c.date in (select day from days)
  union all
  select 'old-app check-ins 15-18 Dec left behind: ' || coalesce(i.detail ->> 'reason', '?'), count(*)
    from migration.issues i join migration.old_checkins c on c.id::text = i.old_id
   where i.kind = 'checkin_not_moved' and i.old_table = 'checkins' and c.user_id in (select id from old)
     and c.date in (select day from days)
   group by i.detail ->> 'reason'
  union all
  select 'day results 15-18 Dec: ' || r.status, count(*) from public.day_results r
   where r.space_id = (select id from wmt) and r.user_id = p_user and r.day in (select day from days) group by r.status
  union all
  select 'missed-day items 15-18 Dec: ' || m.status
         || case when m.submitted_via = 'whatsapp' then ', sent on WhatsApp' else '' end
         || case when m.owner_id <> p_user then ', owed by someone else' else '' end, count(*)
    from public.miss_items m
   where m.space_id = (select id from wmt) and m.member_id = p_user and m.day in (select day from days)
   group by 1
  union all
  select 'coins dated 15-18 Dec, not old app (net): ' || split_part(l.key, ':', 1), coalesce(sum(l.amount), 0)
    from public.coin_ledger l
   where l.space_id = (select id from wmt) and l.user_id = p_user and l.key not like 'legacy:%'
     and coalesce(l.day, (l.created_at at time zone 'Africa/Lagos')::date) in (select day from days)
   group by 1
  union all
  select 'XP dated 15-18 Dec (net): ' || split_part(x.key, ':', 1), coalesce(sum(x.amount), 0)
    from public.xp_ledger x
   where x.space_id = (select id from wmt) and x.user_id = p_user
     and coalesce(x.day, (x.created_at at time zone 'Africa/Lagos')::date) in (select day from days)
   group by 1
  union all
  select 'notifications about those days and items', count(*) from public.notifications nt
   where nt.space_id = (select id from wmt)
     and ((nt.user_id = p_user and nt.dedupe_key in (select 'missed-morning:' || day from days))
          or nt.dedupe_key in (select k || m.id from public.miss_items m, unnest(array['item-again:', 'buddy-note:']) k
                                where m.member_id = p_user and m.day in (select day from days)))
  union all
  select 'his v2 actions and prayers starting before 19 Dec', count(*) from public.tasks t
   where t.owner_id = p_user and t.id not in (select id from migrated) and t.effective_from < '2026-12-19'
     and (t.effective_to is null or t.effective_to >= '2026-12-15')
  union all
  select 'his v2 actions and prayers from before 15 Dec, still on (must be 0)', count(*) from public.tasks t
   where t.owner_id = p_user and t.id not in (select id from migrated) and t.effective_from < '2026-12-15'
     and (t.effective_to is null or t.effective_to >= '2026-12-15')
  union all
  select 'old-app actions ending 14 Dec', count(*) from public.tasks t
   where t.owner_id = p_user and t.id in (select id from migrated) and t.effective_to = '2026-12-14'
  union all
  select 'his coins (balance)', coalesce((select st.coins from public.member_stats st
                                           where st.space_id = (select id from wmt) and st.user_id = p_user), 0)
  union all
  select 'his XP', coalesce((select st.xp from public.member_stats st
                              where st.space_id = (select id from wmt) and st.user_id = p_user), 0)
  union all
  select 'his streak', coalesce((select st.streak from public.member_stats st
                                  where st.space_id = (select id from wmt) and st.user_id = p_user), 0)
$$;

drop table if exists oc_before;
create temp table oc_before as
select * from pg_temp.oc_counts(nullif(current_setting('owner_cleanup.user_id'), 'PASTE-HIS-USER-ID')::uuid);

do $oc$
declare
  v_uid uuid := nullif(current_setting('owner_cleanup.user_id'), 'PASTE-HIS-USER-ID')::uuid;
  v_apply boolean := current_setting('owner_cleanup.apply') = 'yes';
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_days date[] := array['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']::date[];
  v_old uuid;
  v_status text;
  d date;
  b record;
  m record;
  v_n integer;
  v_counts jsonb := '{}'::jsonb;
  v_report text;
begin
  -- Guards: WMT's owner, whose latest move request is "moved", and who is in the move's id map.
  if v_uid is null then raise exception 'Put his user id in owner_cleanup.user_id first (the first statement).'; end if;
  if not exists (select 1 from public.memberships where space_id = v_space and user_id = v_uid and role = 'owner' and status = 'active') then
    raise exception 'This account is not WMT''s owner. Nothing changed.';
  end if;
  select r.status into v_status from public.move_requests r where r.space_id = v_space and r.user_id = v_uid
   order by r.requested_at desc limit 1;
  if v_status is distinct from 'moved' then
    raise exception 'His latest move request is %, not moved. Nothing changed.', coalesce(v_status, 'missing');
  end if;
  select im.old_id::uuid into v_old from migration.id_map im where im.old_table = 'users' and im.new_id = v_uid;
  if v_old is null then raise exception 'He is not in the move''s id map. Nothing changed.'; end if;
  -- A v2 action or prayer of his from before 15 Dec would still count on 15-18 Dec with its ticks gone.
  -- The script doesn't split versions, so it stops and asks instead.
  if exists (select 1 from public.tasks t
              where t.owner_id = v_uid and t.effective_from < '2026-12-15' and (t.effective_to is null or t.effective_to >= '2026-12-15')
                and not exists (select 1 from migration.id_map im where im.old_table = 'tasks' and im.new_id = t.id)) then
    raise exception 'He has a v2 action or prayer from before 15 Dec that is still on. Tell Claude 3; nothing changed.';
  end if;
  if (private.rules_now() at time zone 'Africa/Lagos')::date < '2026-12-19' then
    raise exception 'Run this on 19 Dec or later (18 Dec must have closed). Nothing changed.';
  end if;

  -- 1. His v2 XP for those days back to 0, before wmt.migrating (which drops XP rows, corrections too).
  foreach d in array v_days loop
    perform private.settle('xp_ledger', v_space, v_uid, 'day:' || d, 0, 'Owner clean-up: a test day before the move', d);
  end loop;

  -- 2. His v2 ticks on those days go (his own actions and built-in prayers; the old app's come in step 3).
  delete from public.task_days td
   where td.owner_id = v_uid and td.day = any (v_days)
     and not exists (select 1 from migration.id_map im where im.old_table = 'tasks' and im.new_id = td.task_id);
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('v2_ticks_removed', v_n);
  --    His own v2 actions and built-in prayers start on 19 Dec. A version that ended before 19 Dec covered
  --    only test days, and goes.
  delete from public.tasks t
   where t.owner_id = v_uid and t.effective_to is not null and t.effective_to < '2026-12-19' and t.effective_to >= '2026-12-15'
     and not exists (select 1 from migration.id_map im where im.old_table = 'tasks' and im.new_id = t.id)
     and not exists (select 1 from public.task_days td where td.task_id = t.id);
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('v2_test_versions_removed', v_n);
  update public.tasks t set effective_from = '2026-12-19'
   where t.owner_id = v_uid and t.effective_from >= '2026-12-15' and t.effective_from < '2026-12-19'
     and (t.effective_to is null or t.effective_to >= '2026-12-19')
     and not exists (select 1 from migration.id_map im where im.old_table = 'tasks' and im.new_id = t.id);
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('v2_actions_from_19_dec', v_n);

  -- 3. His December old-app actions cover 15-18 Dec again (#586 ended them on 14 Dec), to the end they
  --    had in the move (the goal's end or 31 Dec), but never past 18 Dec: from 19 Dec his own actions run.
  update public.tasks t
     set effective_to = least(coalesce(g.end_date, '2026-12-31'), '2026-12-31', '2026-12-18')
    from migration.id_map im
    join migration.old_goals g on g.id::text = split_part(im.old_id, ':', 1)
   where im.old_table = 'tasks' and im.new_id = t.id and split_part(im.old_id, ':', 2) = '2026-12-01'
     and t.owner_id = v_uid and t.effective_to = '2026-12-14'
     and least(coalesce(g.end_date, '2026-12-31'), '2026-12-31', '2026-12-18') > '2026-12-14';
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('old_actions_reopened', v_n);
  --    His old-app check-ins for 15-18 Dec, as migration.run (step 5) puts them in.
  alter table public.task_days disable trigger task_days_lock;
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select v_space, migration.new_id('tasks', c.goal_id || ':' || date_trunc('month', c.date)::date), v_uid,
         c.date, c.completed, coalesce(c.updated_at, c.date + time '20:00'), migration.stable_uuid('checkin:' || c.id)
    from migration.old_checkins c
   where c.user_id = v_old and c.date = any (v_days)
     and migration.new_id('tasks', c.goal_id || ':' || date_trunc('month', c.date)::date) is not null
  on conflict do nothing;
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('old_checkins_placed', v_n);
  alter table public.task_days enable trigger task_days_lock;

  -- 4. Each day closed again as history (run_history_steps, step 6), with no XP.
  perform set_config('wmt.migrating', 'on', true);
  v_n := 0;
  foreach d in array v_days loop
    perform private.close_member_day(v_space, v_uid, d);
    -- History raises no obligations: what the day asks for is voided, as run_history and slept-off do.
    for m in select * from public.miss_items
              where space_id = v_space and member_id = v_uid and day = d and status in ('open', 'submitted', 'bailed_out') loop
      update public.miss_items set status = 'void', voided_at = now() where id = m.id;
      update public.extension_requests set status = 'expired', decided_at = now()
       where miss_item_id = m.id and status = 'pending';
      if m.bailed_at is not null then
        perform private.settle('coin_ledger', v_space, m.owner_id, 'bail:' || m.id, 0,
                               'Bail-out refunded: owner clean-up of a test day before the move', d);
      end if;
      v_n := v_n + 1;
    end loop;
    perform private.settle('coin_ledger', v_space, v_uid, 'day:' || d, 0, 'Moved from the old app: coins come from its history', d);
    for b in select distinct l.user_id from public.coin_ledger l
              where l.space_id = v_space and l.key = 'buddy:' || v_uid || ':' || d loop
      perform private.settle('coin_ledger', v_space, b.user_id, 'buddy:' || v_uid || ':' || d, 0,
                             'Moved from the old app: coins come from its history', d);
    end loop;
    perform migration.remember('closed_day', v_uid || ':' || d, v_uid);
  end loop;
  perform set_config('wmt.migrating', 'off', true);
  v_counts := v_counts || jsonb_build_object('items_voided', v_n);

  -- 5. The notifications about those days and items, and any this run queued for him.
  delete from public.notifications nt
   where nt.space_id = v_space
     and ((nt.user_id = v_uid and (nt.dedupe_key in (select 'missed-morning:' || x from unnest(v_days) x)
                                   or nt.created_at = now()))
          or nt.dedupe_key in (select k || mi.id from public.miss_items mi, unnest(array['item-again:', 'buddy-note:']) k
                                where mi.member_id = v_uid and mi.day = any (v_days)));
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('notifications_removed', v_n);

  -- 6. The gap rows for the check-ins now placed go; the rest get their reason again (from 19 Dec).
  delete from migration.issues i
   using migration.old_checkins c
   where i.kind = 'checkin_not_moved' and i.old_table = 'checkins' and i.old_id = c.id::text and c.user_id = v_old
     and exists (select 1 from public.task_days td where td.mutation_id = migration.stable_uuid('checkin:' || c.id));
  get diagnostics v_n = row_count; v_counts := v_counts || jsonb_build_object('gap_rows_cleared', v_n);
  perform migration.report_checkin_gaps_for(array[v_old], '2026-12-19');

  -- 7. MG-02 for him alone. Raises (and rolls everything back) if any gated check is off.
  perform migration.assert_compare(array[v_old]);

  -- 8. The record.
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (v_space, null, 'migration.owner_cleanup', 'profiles', v_uid,
          v_counts || jsonb_build_object('days', v_days, 'apply', v_apply));

  if not v_apply then
    select string_agg(format('%s: %s -> %s', coalesce(b2.what, a.what), coalesce(b2.n::text, '-'), coalesce(a.n::text, '-')), E'\n'
                      order by coalesce(b2.what, a.what))
      into v_report
      from oc_before b2 full join pg_temp.oc_counts(v_uid) a on a.what = b2.what;
    raise exception E'DRY RUN, nothing changed (MG-02 matched). Steps: %\nBefore -> after:\n%', v_counts, v_report;
  end if;
end
$oc$;

-- Before and after, and MG-02 for him (1 = ok).
select coalesce(b.what, a.what) as what, b.n as before, a.n as after
  from oc_before b
  full join pg_temp.oc_counts(current_setting('owner_cleanup.user_id')::uuid) a on a.what = b.what
union all
select 'MG-02: ' || t.check_name, null, case when t.ok then 1 else 0 end
  from migration.compare_totals((select array_agg(im.old_id::uuid) from migration.id_map im
                                  where im.old_table = 'users' and im.new_id = current_setting('owner_cleanup.user_id')::uuid)) t
 where t.gated
order by 1;
