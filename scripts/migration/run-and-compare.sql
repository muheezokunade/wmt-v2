-- MG-02: runs the move on the SCRATCH database (each step idempotent), then compares totals with the old app.
-- Prints counts only: no names, emails or ids.
--   psql "$SCRATCH_DB_URL" -f scripts/migration/run-and-compare.sql
\set ON_ERROR_STOP on
\echo 'Step 1-5 (members, families, pairs, goals, check-ins):'
select migration.run();
select to_regprocedure('migration.run_history(text,date)') is not null as has_history,
       to_regprocedure('migration.run_records(text,date)') is not null as has_records \gset
\if :has_history
  \echo 'Steps 5b-9 (leave, closing days, coins, belt floor, obligations):'
  select migration.run_history();
\endif
\if :has_records
  \echo 'Steps 10-11 (payments, journal):'
  select migration.run_records();
\endif

\echo 'Totals, old app vs v2 (moved members only):'
-- A table only exists once the slice that loads it is on main; a WHERE on a missing table still fails
-- when the query is parsed (run 47408984659), so each comparison is guarded in psql instead.
select to_regclass('migration.old_coin_transactions') is not null as has_coins,
       to_regclass('migration.old_belt_history') is not null and to_regclass('public.member_belts') is not null as has_belts \gset
create temp view moved as select old_id::uuid as old_id, new_id from migration.id_map where old_table = 'users';
select 'members' as what, (select count(*) from migration.old_users)::bigint as old_app, (select count(*) from moved)::bigint as v2
union all
select 'check-ins', (select count(*) from migration.old_checkins c where c.user_id in (select old_id from moved)),
       (select count(*) from public.task_days d where d.owner_id in (select new_id from moved));

-- Check-ins reconciled (reviewer, 4 Dec: 252 short): every old check-in is moved, or not moved with
-- a reason in migration.issues (checkin_not_moved). "unexplained" must be 0.
select to_regprocedure('migration.report_checkin_gaps(date)') is not null as has_gaps \gset
\if :has_gaps
  \echo 'Check-ins not moved, by reason (migration.report_checkin_gaps):'
  select migration.report_checkin_gaps() as not_moved_by_reason;
  select (select count(*) from migration.old_checkins c where c.user_id in (select old_id from moved)) as old_app,
         (select count(*) from migration.old_checkins c
           where c.user_id in (select old_id from moved)
             and exists (select 1 from public.task_days d where d.mutation_id = migration.stable_uuid('checkin:' || c.id))) as moved,
         (select count(*) from migration.issues where kind = 'checkin_not_moved') as not_moved_with_reason,
         (select count(*) from migration.old_checkins c where c.user_id in (select old_id from moved))
         - (select count(*) from migration.old_checkins c
             where c.user_id in (select old_id from moved)
               and exists (select 1 from public.task_days d where d.mutation_id = migration.stable_uuid('checkin:' || c.id)))
         - (select count(*) from migration.issues where kind = 'checkin_not_moved') as unexplained;
\endif
\if :has_coins
  select 'coins (sum)' as what,
         coalesce((select sum(amount) from migration.old_coin_transactions c where c.user_id in (select old_id from moved)), 0) as old_app,
         coalesce((select sum(coins) from public.member_stats s
                   where s.space_id = (select id from public.spaces where slug = 'wmt') and s.user_id in (select new_id from moved)), 0) as v2;
\else
  \echo 'coins: not compared (old coin transactions are loaded once MG-01 slice 2 is on main)'
\endif
\if :has_belts
  select 'members with a belt above White' as what,
         (select count(distinct user_id) from migration.old_belt_history where lower(to_belt) !~ 'white' and user_id in (select old_id from moved)) as old_app,
         (select count(distinct user_id) from public.member_belts b where b.rank > 0 and b.user_id in (select new_id from moved)) as v2;
  -- Belts old -> v2 (reviewer, 4 Dec: 36 above White in the old app, 69 in v2). The old app's belt is
  -- its latest evaluation; v2's is the highest reached. No one goes down (G-04's floor).
  \echo 'Belts, old app -> v2 (members):'
  select coalesce(o.belt, 'white') as old_belt, coalesce(n.belt, 'white') as v2_belt, count(*) as members
    from moved m
    left join lateral (select lower(split_part(h.to_belt, ' ', 1)) as belt from migration.old_belt_history h
                        where h.user_id = m.old_id
                        order by h.evaluation_date desc nulls last, h.created_at desc nulls last limit 1) o on true
    left join lateral (select b.belt from public.member_belts b
                        where b.user_id = m.new_id and b.space_id = (select id from public.spaces where slug = 'wmt')
                        order by b.rank desc limit 1) n on true
   group by 1, 2
   order by min(case coalesce(o.belt, 'white') when 'white' then 0 when 'yellow' then 1 when 'green' then 2 when 'blue' then 3
                when 'brown' then 4 else 5 end), 2;
  -- Dec-45 (revised 5 Dec): everyone keeps their old belt and starts v2 with 0 XP. Both must be 0.
  \echo 'Dec-45 checks (both must be 0):'
  select 'belt changed at switch' as what, count(*) as members
    from moved m
    left join lateral (select lower(split_part(h.to_belt, ' ', 1)) as belt from migration.old_belt_history h
                        where h.user_id = m.old_id
                        order by h.evaluation_date desc nulls last, h.created_at desc nulls last limit 1) o on true
    left join lateral (select b.belt from public.member_belts b
                        where b.user_id = m.new_id and b.space_id = (select id from public.spaces where slug = 'wmt')
                        order by b.rank desc limit 1) n on true
   where coalesce(o.belt, 'white') <> coalesce(n.belt, 'white')
  union all
  select 'XP after move above 0', count(*)
    from public.member_stats st
   where st.space_id = (select id from public.spaces where slug = 'wmt') and st.user_id in (select new_id from moved) and st.xp > 0;
  \echo 'XP written for moved members, by reason (must be empty):'
  select x.reason, count(distinct x.user_id) as members, sum(x.amount) as xp
    from public.xp_ledger x
   where x.space_id = (select id from public.spaces where slug = 'wmt') and x.user_id in (select new_id from moved)
   group by x.reason order by 1;
\else
  \echo 'belts: not compared (old belt history is loaded once MG-01 slice 2 is on main)'
\endif

-- Obligations (reviewer, 4 Dec: 0 came back open). The old app's unsettled penalties by kind, next
-- to the open missed-day items v2 holds for moved members (buddy notes are reported, not moved).
select to_regclass('migration.old_penalties') is not null as has_penalties \gset
\if :has_penalties
  \echo 'Obligations, old app penalties by kind (all, unsettled, newest) and v2 open missed-day items:'
  -- Every kind is listed, with 0 where there are none (reviewer, 5 Dec: the first run showed only
  -- the total, because every old penalty was settled).
  select k.kind,
         (select count(*) from migration.old_penalties p where p.kind = k.kind and p.user_id in (select old_id from moved)) as old_all,
         (select count(*) from migration.old_penalties p where p.kind = k.kind and p.settled_at is null
                                                          and p.user_id in (select old_id from moved)) as old_unsettled,
         (select max(p.date) from migration.old_penalties p where p.kind = k.kind and p.user_id in (select old_id from moved)) as old_newest,
         (select count(*) from public.miss_items i where i.status = 'open' and i.member_id in (select new_id from moved)
             and i.kind::text = case k.kind when 'vn' then 'reflection_note' when 'donation' then 'donation' else 'buddy_note' end) as v2_open
    from (values ('vn'), ('donation'), ('buddy_vn')) k (kind)
  union all
  select 'other kinds', (select count(*) from migration.old_penalties p where p.kind not in ('vn', 'donation', 'buddy_vn')
                                                                   and p.user_id in (select old_id from moved)),
         (select count(*) from migration.old_penalties p where p.kind not in ('vn', 'donation', 'buddy_vn') and p.settled_at is null
                                                          and p.user_id in (select old_id from moved)),
         null, null;
\endif

-- Journal images (Dec-49): what the copy at the switch will move. The dry run only counts.
select to_regprocedure('migration.journal_image_plan()') is not null as has_images \gset
\if :has_images
  \echo 'Journal images (copied at the switch only):'
  select migration.journal_image_plan() as journal_images;
\endif

\echo 'For an admin (counts by kind; details stay in migration.issues on staging):'
select kind, count(*) from migration.issues group by kind order by kind;
