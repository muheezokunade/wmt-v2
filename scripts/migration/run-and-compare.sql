-- MG-02: runs the move on the SCRATCH database (each step idempotent), then compares totals with the old app.
-- Prints counts only: no names, emails or ids.
--   psql "$SCRATCH_DB_URL" -f scripts/migration/run-and-compare.sql
\set ON_ERROR_STOP on
set client_min_messages = warning;   -- not one "table does not exist, skipping" per member
\ir scope.sql
select case when :'families' = '' then 'everyone' else :'families' end as moving, count(*) as members from scope_old;

select to_regprocedure('migration.run_history(text,date)') is not null as has_history,
       to_regprocedure('migration.run_records(text,date)') is not null as has_records \gset
-- -v compare_only=true: no move, only the comparison (production, after Go live's move step).
\if :{?compare_only}
\else
  \set compare_only false
\endif
select :'families' = '' as everyone \gset
\if :compare_only
  \echo 'Compare only: nothing is moved.'
\elif :everyone
  \echo 'Step 1-5 (members, families, pairs, goals, check-ins):'
  select migration.run();
  \if :has_history
    \echo 'Steps 5b-9 (leave, closing days, coins, belt floor, obligations):'
    select migration.run_history();
  \endif
  \if :has_records
    \echo 'Steps 10-11 (payments, journal):'
    select migration.run_records();
  \endif
\else
  \echo 'Steps 1-11, one member at a time (the families chosen), with move-steps.sql as on production:'
  select (now() at time zone 'Africa/Lagos')::date as cutover \gset
  \ir move-steps.sql
  -- -v then_rest=true: then everyone else, as on 1 Jan (move.sql -v moved_before=...). The families
  -- just moved are left out, so the compare below shows whether anyone was moved twice.
  \if :{?then_rest}
  \else
    \set then_rest false
  \endif
  \if :then_rest
    \set families ''
    -- -v rest_running_on=YYYY-MM-DD: of everyone else, only those with a running membership (29 Dec).
    \if :{?rest_running_on}
      \set running_on :rest_running_on
    \endif
    select ((now() at time zone 'Africa/Lagos')::date + 1)::text as moved_before \gset
    \ir scope.sql
    select 'then everyone else (29 Dec)' as moving, count(*) as members from scope_old;
    \ir move-steps.sql
    -- Dec-58: the beta members' old-app payments since their move (none new in a rehearsal: 0 added).
    select migration.rerun_beta_payments(:'moved_before') as beta_payments;
    \set moved_before ''
    \ir scope.sql
  \endif
\endif

\echo 'Totals, old app vs v2 (moved members only):'
-- A table only exists once the slice that loads it is on main; a WHERE on a missing table still fails
-- when the query is parsed (run 47408984659), so each comparison is guarded in psql instead.
select to_regclass('migration.old_coin_transactions') is not null as has_coins,
       to_regclass('migration.old_belt_history') is not null and to_regclass('public.member_belts') is not null as has_belts \gset
create temp view moved as select old_id::uuid as old_id, new_id from migration.id_map where old_table = 'users';
select 'members' as what, (select count(*) from scope_old)::bigint as old_app, (select count(*) from moved)::bigint as v2
union all
select 'check-ins', (select count(*) from migration.old_checkins c where c.user_id in (select old_id from moved)),
       (select count(*) from public.task_days d where d.owner_id in (select new_id from moved));

-- By family (names are the families', not members'): members and check-ins, old app vs v2.
\echo 'By family, old app vs v2:'
select f.name as family,
       count(distinct s.id) as members_old, count(distinct m.new_id) as members_v2,
       (select count(*) from migration.old_checkins c join migration.old_family_members x on x.user_id = c.user_id
         where x.family_id = f.id and c.user_id in (select id from scope_old)) as checkins_old,
       (select count(*) from public.task_days d join moved mm on mm.new_id = d.owner_id
          join migration.old_family_members x on x.user_id = mm.old_id where x.family_id = f.id) as checkins_v2
  from migration.old_families f
  join migration.old_family_members fm on fm.family_id = f.id
  join scope_old s on s.id = fm.user_id
  left join moved m on m.old_id = s.id
 group by f.id, f.name order by f.name;
-- A beta family's member whose active buddy is outside the families moved: that pair can't form yet.
select count(*) as active_buddy_pairs_leaving_the_families
  from migration.old_buddy_relationships b
 where b.status = 'active'
   and ((b.user_one_id in (select id from scope_old)) <> (b.user_two_id in (select id from scope_old)));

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

-- Dec-50: old-app streaks of 30, 100 and 365 days, recognised with certificates (no XP).
select to_regprocedure('migration.run_old_streaks(text,date)') is not null as has_old_streaks \gset
\if :has_old_streaks
  \echo 'Old-app streak certificates by length (Dec-50):'
  select l.days, count(c.id) as certificates
    from (values ('30'), ('100'), ('365')) l(days)
    left join public.certificates c on c.kind = 'streak' and c.subject = l.days
     and c.detail = 'Reached in WMT before the new app' and c.user_id in (select new_id from moved)
   group by l.days order by l.days::int;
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

-- Payments aren't in the beta (C-07): when the moved members' v2 memberships fall due, by Lagos date
-- (counts only). A due date before payments go live (1 Jan) can't be paid in v2 when it comes.
\echo 'Moved members: their v2 membership and when it falls due:'
select case when s.id is null then 'no running membership'
            when s.next_charge_at is null then s.status::text || ', no due date'
            else s.status::text || ', due ' || to_char((s.next_charge_at at time zone 'Africa/Lagos')::date, 'YYYY-MM') ||
                 case when (s.next_charge_at at time zone 'Africa/Lagos')::date < date '2027-01-01' then ' (before 1 Jan)' else '' end
       end as membership,
       count(*) as members
  from moved mv
  left join public.subscriptions s on s.user_id = mv.new_id::uuid and s.status not in ('cancelled', 'ended')
 group by 1 order by 1;

-- Dec-53: rants old vs moved, and the media the copy will move (counts only).
select to_regprocedure('migration.media_plan()') is not null as has_rants \gset
\if :has_rants
  \echo 'Rants, old app vs v2 (moved members only):'
  select 'rants' as what,
         (select count(*) from migration.old_rants r where r.status = 'active' and r.user_id in (select old_id from moved)) as old_app,
         (select count(*) from public.community_posts p where p.moved_from_old) as v2
  union all
  select 'anonymous rants',
         (select count(*) from migration.old_rants r where r.status = 'active' and r.is_anonymous and r.user_id in (select old_id from moved)),
         (select count(*) from public.community_posts p where p.moved_from_old and p.anonymous);
  \echo 'Rants not moved, by reason:'
  select kind, count(*) from migration.issues where old_table = 'rants' group by kind order by kind;
  \echo 'Rant and journal media (copied at the switch only):'
  select migration.media_plan() as media;
  -- The media of the members moved in this run only (the beta: Falah, Himmah and Sabr).
  \echo 'Media of the moved members only (what a media step would copy for them):'
  select
    (select count(*) from migration.old_rants r where r.status = 'active' and r.user_id in (select old_id from moved)
       and nullif(r.audio_path, '') is not null) as rant_voice_notes,
    (select count(*) from migration.old_rants r where r.status = 'active' and r.user_id in (select old_id from moved)
       and nullif(r.audio_path, '') is null and cardinality(r.image_paths) > 0) as rant_first_images,
    (select count(*) from migration.old_journal_entries j where j.user_id in (select old_id from moved)
       and nullif(j.audio_path, '') is not null) as journal_voice_notes,
    (select count(*) from migration.old_journal_entries j where j.user_id in (select old_id from moved)
       and cardinality(j.image_paths) > 0) as journal_entries_with_images;
\endif

-- Pardons and plans (MG-01, D-06): old outcome vs v2, by status; plans still running.
select to_regclass('migration.old_pardon_requests') is not null as has_grace \gset
\if :has_grace
  \echo 'Pardons by status, old app (as it decided them) and v2:'
  select o.status, o.n as old_app, coalesce(v.n, 0) as v2
    from (select case when p.decision_processed_at is null then 'open'
                      when (select count(*) from migration.old_pardon_reviewers rv join migration.old_pardon_votes pv
                              on pv.request_id = rv.request_id and pv.user_id = rv.user_id and pv.vote = 'yes'
                             where rv.request_id = p.id)
                           >= greatest(1, floor((select count(*) from migration.old_pardon_reviewers rv where rv.request_id = p.id) / 2.0)::integer + 1)
                      then 'granted' else 'rejected' end as status, count(*) as n
            from migration.old_pardon_requests p where p.user_id in (select old_id from moved) group by 1) o
    left join (select status, count(*) as n from public.pardon_requests where member_id in (select new_id from moved) group by 1) v
      on v.status = o.status
   order by 1;
  select 'comeback plans running' as what,
         (select count(*) from migration.old_comeback_plans where status = 'active' and ends_on >= (now() at time zone 'Africa/Lagos')::date
                                                       and user_id in (select old_id from moved)) as old_active,
         (select count(*) from public.comeback_plans where user_id in (select new_id from moved)) as v2
  union all
  select 'support plans active',
         (select count(*) from migration.old_pip_plans where status = 'active' and member_id in (select old_id from moved)),
         (select count(*) from public.support_plans where ended_on is null and user_id in (select new_id from moved));
\endif

\echo 'For an admin (counts by kind; details stay in migration.issues on staging):'
select kind, count(*) from migration.issues group by kind order by kind;
-- Pairs the move didn't make, because v2 allows them only inside one family, and buddies only of the
-- same gender (DEC-16, DEC-25). For the beta these members start without that buddy or support link.
\echo 'Pairs not made, by kind and why (counts):'
select detail ->> 'kind' as pair_kind,
       case when (detail ->> 'same_family')::boolean then 'same family' else 'different families' end as families,
       case when detail -> 'genders' ->> 0 is null or detail -> 'genders' ->> 1 is null then 'a gender is missing'
            when detail -> 'genders' ->> 0 = detail -> 'genders' ->> 1 then 'same gender' else 'different genders' end as genders,
       count(*)
  from migration.issues where kind = 'pair_breaks_rules'
 group by 1, 2, 3 order by 1, 2, 3;

-- MG-02: the gate. One row per check for the members in scope; the run FAILS (assert_compare raises)
-- when one is off: members, coins, belts, XP, unexplained check-ins, old streaks read, and each carried
-- streak equal to the old app's number (Reviewer's ruling, #27, 13 Dec).
select to_regprocedure('migration.assert_compare(uuid[])') is not null as has_gate \gset
\if :has_gate
  \echo 'MG-02 checks (every row must be ok):'
  select check_name, old_app, v2, case when ok then 'ok' else 'NOT OK' end as result
    from migration.compare_totals((select coalesce(array_agg(id), '{}') from scope_old));
  select migration.assert_compare((select coalesce(array_agg(id), '{}') from scope_old));
  \echo 'MG-02 gate: every gated check matches.'
\endif
