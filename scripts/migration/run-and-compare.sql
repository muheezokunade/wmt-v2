-- MG-02: runs the move on the SCRATCH database (each step idempotent), then compares totals with the old app.
-- Prints counts only: no names, emails or ids.
--   psql "$SCRATCH_DB_URL" -f scripts/migration/run-and-compare.sql
\set ON_ERROR_STOP on
set client_min_messages = warning;   -- not one "table does not exist, skipping" per member
-- 12 Dec (Dec-56, beta 20 Dec): -v families='Falah, Himmah, Sabr' moves only those families' members,
-- one member at a time (each step takes one email), as the beta switch will. Empty: everyone.
\if :{?families}
\else
  \set families ''
\endif
select set_config('wmt.families', :'families', false);
create temp table scope_old (id uuid primary key, email text not null);
do $$
declare
  v_names text[] := array(select lower(btrim(x)) from unnest(string_to_array(current_setting('wmt.families'), ',')) x where btrim(x) <> '');
  v_name text;
  v_found integer;
begin
  if cardinality(v_names) = 0 then
    insert into scope_old select id, email from migration.old_users;
    return;
  end if;
  -- Each name must match exactly one old family (case, spaces and a leading "Family" ignored), or the run stops.
  foreach v_name in array v_names loop
    select count(*) into v_found from migration.old_families
     where lower(btrim(name)) in (v_name, 'family ' || v_name);   -- the old app says "Family Falah"
    if v_found <> 1 then
      raise exception 'Family "%" matches % old families (need exactly 1). The old families are: %', v_name, v_found,
        (select string_agg(name, ' | ' order by name) from migration.old_families);
    end if;
  end loop;
  insert into scope_old
  select u.id, u.email from migration.old_users u
    join migration.old_family_members fm on fm.user_id = u.id
    join migration.old_families f on f.id = fm.family_id
   where lower(btrim(f.name)) = any (v_names) or lower(btrim(f.name)) = any (array(select 'family ' || n from unnest(v_names) n));
end $$;
select case when :'families' = '' then 'everyone' else :'families' end as moving, count(*) as members from scope_old;

select to_regprocedure('migration.run_history(text,date)') is not null as has_history,
       to_regprocedure('migration.run_records(text,date)') is not null as has_records \gset
select :'families' = '' as everyone \gset
\if :everyone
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
  \echo 'Steps 1-11, one member at a time (the families chosen):'
  -- All of each step first (so a pair forms once both buddies have moved), then the next step. Each
  -- call is its own statement and transaction, as at the switch; their output (counts) is hidden.
  \o /dev/null
  select format('select migration.run(%L)', email) from scope_old order by email \gexec
  \if :has_history
    select format('select migration.run_history(%L)', email) from scope_old order by email \gexec
  \endif
  \if :has_records
    select format('select migration.run_records(%L)', email) from scope_old order by email \gexec
  \endif
  \o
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
