-- RETURNING: members who come back in January. Moves only the old accounts whose md5(id) is given, all or nothing:
-- everything below the emails step is one transaction, and any check that fails undoes all of it. Counts only in the output.
--
--   -v ids='md5,md5,…'         md5 of each old user id (never an id, a name or an email)
--   -v expect=N                how many there are; the run stops unless it finds exactly N
--   -v step=emails             writes users_to_move.csv for create-accounts.mjs, and stops
--   -v step=move
--   -v cutover=YYYY-MM-DD      the day it runs (Lagos). Before 29 December, so the two later runs leave them alone.
--   -v first_day=2027-01-01    paused from the cutover to the day before
--                              The monthly fee is due that day too, with the usual 5 days' grace (Muheez, 23 Dec).
--   -v apply=yes               anything else: does it all, checks it all, then undoes it (the practice run)
--
-- Needs a fresh load-export.sql first, in the same run: it edits those loaded copies, never the old app.
\set ON_ERROR_STOP on
set client_min_messages = warning;
\if :{?apply}
\else
  \set apply no
\endif
\if :{?first_day}
\else
  \set first_day 2027-01-01
\endif
select set_config('returning.ids', :'ids', false) as a, set_config('returning.expect', :'expect', false) as b \gset returning_

drop table if exists returning_people;
create temp table returning_people (id uuid primary key, email text not null, last_tick date);
do $$
declare
  v_ids text[] := array(select distinct lower(btrim(x)) from unnest(string_to_array(current_setting('returning.ids'), ',')) x where btrim(x) <> '');
  v_expect integer := current_setting('returning.expect')::integer;
  v_n integer;
begin
  if cardinality(v_ids) <> v_expect then raise exception 'the list has % different entries, not %', cardinality(v_ids), v_expect; end if;
  insert into returning_people
  select u.id, u.email, (select max(c.date) from migration.old_checkins c where c.user_id = u.id and c.completed)
    from migration.old_users u where md5(u.id::text) = any (v_ids);
  get diagnostics v_n = row_count;
  if v_n <> v_expect then raise exception 'found % old accounts, not %', v_n, v_expect; end if;
  if exists (select 1 from migration.old_users u join returning_people p on p.id = u.id where coalesce(u.is_active, true)) then
    raise exception '% of them are still active in the old app', (select count(*) from migration.old_users u join returning_people p on p.id = u.id where coalesce(u.is_active, true));
  end if;
  -- Someone already in WMT here has a life here: that needs a person to look, not a move over it. The one exception is an
  -- account an earlier move brought in as "left", which nobody has used since: step 2 tidies that one.
  select count(*) into v_n from returning_people p join auth.users a on lower(a.email) = lower(p.email)
    join public.memberships m on m.user_id = a.id join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
   where not (m.status = 'left'
              and exists (select 1 from migration.id_map x where x.old_table = 'users' and x.old_id = p.id::text and x.new_id = a.id)
              and not exists (select 1 from public.covenant_acceptances c where c.user_id = a.id)
              -- A month paid in the old app gave them a membership in that move: allowed while nothing of theirs is on it.
              and not exists (select 1 from public.subscriptions c where c.user_id = a.id
                               and (c.status <> 'active' or c.payment_method_id is not null or c.trial_ends_at is not null))
              and not exists (select 1 from public.payments c where c.user_id = a.id and c.reference not like 'legacy-%')
              and not exists (select 1 from public.billing_customers c where c.user_id = a.id)
              and not exists (select 1 from public.pauses c where c.user_id = a.id)
              and migration.v2_from(a.id) is null
              and not exists (select 1 from public.goals g where g.owner_id = a.id
                               and not exists (select 1 from migration.id_map x where x.old_table = 'goals' and x.new_id = g.id)));
  if v_n > 0 then raise exception '% of them are already in WMT in the new app', v_n; end if;
end $$;

\echo 'The list (counts only):'
select count(*) as members, count(a.id) as have_an_account, count(x.id) as moved_once_already,
       count(*) filter (where p.last_tick is null) as never_ticked, count(*) filter (where p.last_tick >= date '2026-12-01') as ticked_in_december,
       count(*) filter (where exists (select 1 from public.profiles o where o.id is distinct from a.id and lower(btrim(o.first_name)) = lower(n.name))) as first_name_taken,
       count(*) filter (where n.name is null) as no_name, count(*) filter (where n.gender is null) as no_gender
  from returning_people p
  left join auth.users a on lower(a.email) = lower(p.email)
  left join lateral (select 1 as id from migration.id_map m where m.old_table = 'users' and m.old_id = p.id::text) x on true
  left join migration.old_user_profiles up on up.user_id = p.id
  left join migration.old_onboarding_profiles op on op.user_id = p.id
  cross join lateral (select nullif(btrim(coalesce(op.preferred_name, split_part(btrim(up.display_name), ' ', 1))), '') as name, coalesce(op.gender, up.gender) as gender) n;

select :'step' = 'emails' as returning_emails \gset
\if :returning_emails
  \copy (select email from returning_people order by email) to 'users_to_move.csv' with (format csv, header)
  \echo 'Wrote users_to_move.csv.'
  \quit
\endif

select set_config('returning.cutover', :'cutover', false) as a, set_config('returning.first_day', :'first_day', false) as b,
       set_config('returning.apply', :'apply', false) as d \gset returning_

begin;
alter table returning_people add uid uuid;
-- A practice run makes the missing accounts itself, only inside this transaction, so it leaves none behind.
insert into auth.users (id, email) select gen_random_uuid(), lower(btrim(p.email))
  from returning_people p
 where current_setting('returning.apply') <> 'yes' and not exists (select 1 from auth.users a where lower(a.email) = lower(p.email));
update returning_people p set uid = a.id from auth.users a where lower(a.email) = lower(p.email);
do $$
declare
  v_cutover date := current_setting('returning.cutover')::date;
  v_first date := current_setting('returning.first_day')::date;
begin
  if v_cutover <> (private.rules_now() at time zone 'Africa/Lagos')::date then raise exception 'the cutover must be today'; end if;
  if v_cutover >= date '2026-12-29' then raise exception 'too late: the runs of 29 December and 1 January would run them again'; end if;
  if v_first - v_cutover not between 1 and 30 then raise exception 'a pause is 1 to 30 days'; end if;
  if exists (select 1 from returning_people where uid is null) then
    raise exception 'some have no account yet: run create-accounts.mjs first';
  end if;
end $$;

-- What everyone else has, before: compared again at the end.
create function pg_temp.returning_others() returns jsonb language sql as $$
  select jsonb_build_object(
    'memberships', (select md5(string_agg(m::text, '|' order by m.id)) from public.memberships m where m.user_id not in (select uid from returning_people)),
    'families', (select md5(string_agg(m::text, '|' order by m.id)) from public.buddy_family_members m where m.user_id not in (select uid from returning_people)),
    'pairs', (select md5(string_agg(x::text, '|' order by x.id)) from public.buddy_pairs x where not exists (select 1 from returning_people where uid in (x.member_a, x.member_b))),
    'goals', (select md5(string_agg(g::text, '|' order by g.id)) from public.goals g where g.owner_id not in (select uid from returning_people)),
    'actions', (select md5(string_agg(g::text, '|' order by g.id)) from public.tasks g where g.owner_id not in (select uid from returning_people)),
    'days', (select md5(string_agg(d::text, '|' order by d.space_id, d.user_id, d.day)) from public.day_results d where d.user_id not in (select uid from returning_people)),
    'open items', (select md5(string_agg(x::text, '|' order by x.id)) from public.miss_items x where x.owner_id not in (select uid from returning_people) and x.member_id not in (select uid from returning_people)),
    'fees', (select md5(string_agg(x::text, '|' order by x.id)) from public.subscriptions x where x.user_id is null or x.user_id not in (select uid from returning_people)),
    'coins, XP and streaks', (select md5(string_agg(x::text, '|' order by x.space_id, x.user_id)) from public.member_stats x where x.user_id not in (select uid from returning_people)),
    'messages', (select count(*) from public.notifications) + (select count(*) from public.whatsapp_messages))
$$;
create temp table returning_before on commit drop as select pg_temp.returning_others() as j;

-- 1. The loaded copy, for these people only. The old app isn't touched, and every load replaces it.
update migration.old_users u set is_active = true, is_admin = false from returning_people p where p.id = u.id;
delete from migration.old_family_members m using returning_people p where p.id = m.user_id;
-- Nothing owed, asked or running: only what was settled comes.
delete from migration.old_penalties x using returning_people p where p.id = x.user_id and x.settled_at is null;
delete from migration.old_pardon_requests x using returning_people p where p.id = x.user_id and x.decision_processed_at is null;
delete from migration.old_comeback_plans x using returning_people p where p.id = x.user_id;
delete from migration.old_pip_plans x using returning_people p where p.id = x.member_id;
delete from migration.old_leave_bookings x using returning_people p where p.id = x.user_id and x.leave_date > coalesce(p.last_tick, '-infinity');
-- Shared with a family they're no longer in: theirs alone, so a new family never sees it.
delete from migration.old_journal_shares s using migration.old_journal_entries e, returning_people p where e.id = s.entry_id and p.id = e.user_id;
-- An action ends on their last tick, so the time away has no actions, no missed days and no later month's goal.
delete from migration.old_goals g using returning_people p
 where p.id = g.user_id and (p.last_tick is null or coalesce(g.start_date, (g.created_at at time zone 'Africa/Lagos')::date, p.last_tick) > p.last_tick)
   and not exists (select 1 from migration.old_checkins c where c.goal_id = g.id);
update migration.old_goals g set end_date = least(g.end_date, p.last_tick) from returning_people p where p.id = g.user_id;
-- Their old streak is over; the best one and its certificates come from the days themselves.
delete from migration.old_streaks s using returning_people p where p.id = s.user_id;
insert into migration.old_streaks (user_id, streak_days, as_of) select id, 0, current_setting('returning.cutover')::date - 1 from returning_people;
-- Old pairs are marked as dealt with, so no later run makes one again.
select count(migration.remember('pairs', x.old_id, migration.stable_uuid('returning:no-pair:' || x.old_id))) as old_pairs_closed
  from (select b.id::text as old_id from migration.old_buddy_relationships b
         where b.user_one_id in (select id from returning_people) or b.user_two_id in (select id from returning_people)
        union
        select s.host_id || ':' || s.member_id from migration.old_support_connections s
         where s.host_id in (select id from returning_people) or s.member_id in (select id from returning_people)) x
 where migration.new_id('pairs', x.old_id) is null;

-- 2. Anyone an earlier move already brought in (as "left"): what that move made after their last tick goes, so they end like the
-- others. Every row here was made by that move from the old app, which still has it all.
create temp table returning_again on commit drop as
select p.uid, p.last_tick from returning_people p join migration.id_map m on m.old_table = 'users' and m.old_id = p.id::text;
delete from public.buddy_pairs b using returning_again a where a.uid in (b.member_a, b.member_b);
delete from public.buddy_family_members f using returning_again a where f.user_id = a.uid;
with gone as (
  delete from public.tasks t using returning_again a
   where t.owner_id = a.uid and t.effective_from > coalesce(a.last_tick, '-infinity')
     and not exists (select 1 from public.task_days d where d.task_id = t.id and d.done) returning t.id)
delete from migration.id_map m using gone where m.old_table = 'tasks' and m.new_id = gone.id;
update public.tasks t set effective_to = a.last_tick from returning_again a
 where t.owner_id = a.uid and t.builtin is null and (t.effective_to is null or t.effective_to > a.last_tick);
with gone as (
  delete from public.goals g using returning_again a
   where g.owner_id = a.uid and not exists (select 1 from public.tasks t where t.goal_id = g.id) returning g.id)
delete from migration.id_map m using gone where m.old_table = 'goals' and m.new_id = gone.id;
update public.day_results d set status = 'no_tasks', tasks_total = 0, tasks_done = 0, pct = 0, must_missed = false, blocked = false
  from returning_again a where d.user_id = a.uid and d.day > coalesce(a.last_tick, '-infinity') and d.status = 'missed';
update public.leave_days l set status = 'cancelled', cancelled_at = now() from returning_again a
 where l.user_id = a.uid and l.status = 'booked' and l.day > coalesce(a.last_tick, '-infinity');
update public.miss_items i set status = 'void', voided_at = now() from returning_again a where a.uid in (i.owner_id, i.member_id) and i.status in ('open', 'submitted');
update public.pardon_requests x set status = 'rejected', decided_at = now() from returning_again a where x.member_id = a.uid and x.status = 'open';
delete from public.comeback_plans x using returning_again a where x.user_id = a.uid;
delete from public.support_plans x using returning_again a where x.user_id = a.uid;
update public.journal_entries j set share_with = '{}', share_with_family = false from returning_again a where j.user_id = a.uid;

-- 3. The same steps as everyone else.
\o /dev/null
select format('select migration.run(%L)', email) from returning_people order by email \gexec
select format('select migration.run_history(%L, %L)', email, :'cutover') from returning_people order by email \gexec
select format('select migration.run_records(%L, %L)', email, :'cutover') from returning_people order by email \gexec
select migration.report_checkin_gaps_for(array(select id from returning_people), :'cutover');
\o

-- 4. A clean start.
create temp table returning_new on commit drop as
select p.id as old_id, m.new_id as uid, s.id as space_id, p.last_tick
  from returning_people p join migration.id_map m on m.old_table = 'users' and m.old_id = p.id::text
  cross join (select id from public.spaces where slug = 'wmt') s;
update public.memberships m set status = 'active', role = 'member' from returning_new n where m.user_id = n.uid and m.space_id = n.space_id and m.status = 'left';
-- December's goal holds December's ticks. Dropped, it stays as history and doesn't carry on into January.
update public.goals g set dropped_from = current_setting('returning.cutover')::date from returning_new n
 where g.owner_id = n.uid and g.space_id = n.space_id and g.month >= date '2026-12-01';
-- The whole Welcome, first goals included, and no day counts until the day after they agree to the rules.
update public.onboarding o set from_old_app = false from returning_new n where o.user_id = n.uid and o.space_id = n.space_id;
insert into private.rules_first (space_id, user_id, since) select space_id, uid, current_setting('returning.cutover')::date from returning_new
on conflict (space_id, user_id) do update set since = excluded.since, first_day = null;
insert into public.pauses (space_id, user_id, start_day, end_day)
select space_id, uid, current_setting('returning.cutover')::date, current_setting('returning.first_day')::date - 1 from returning_new;
-- The month they had paid in the old app stays in their payments; its membership makes way for the one from the first day.
delete from public.subscriptions x using returning_new n where x.user_id = n.uid and x.space_id = n.space_id;
-- After the pause, which would move the due date on by its own days. No card, so nothing can be charged; paying early adds the
-- month after. A membership also means no free trial starts with their first tick.
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
select n.space_id, n.uid, (select id from public.member_plans where space_id = n.space_id and active and interval_months = 1 order by created_at limit 1), 'active',
       private.rules_now(), d.due, d.due
  from returning_new n cross join (select current_setting('returning.first_day')::date::timestamp at time zone 'Africa/Lagos' as due) d;

-- 5. Every check, or nothing stays.
do $$
declare
  v_expect integer := current_setting('returning.expect')::integer;
  v_cut date := current_setting('returning.cutover')::date;
  v_bad text[] := '{}';
  r record;
begin
  for r in
    select * from (values
      ('members who are not active members', (select v_expect - count(*) from returning_new n join public.memberships m on m.user_id = n.uid and m.space_id = n.space_id and m.status = 'active' and m.role = 'member')),
      ('in a family', (select count(*) from returning_new n join public.buddy_family_members f on f.user_id = n.uid)),
      ('in a pair', (select count(*) from returning_new n join public.buddy_pairs b on n.uid in (b.member_a, b.member_b))),
      ('goals that could carry on', (select count(*) from returning_new n join public.goals g on g.owner_id = n.uid and g.month >= date '2026-12-01' and g.dropped_from is null)),
      ('actions of their own still running', (select count(*) from returning_new n join public.tasks t on t.owner_id = n.uid and t.builtin is null and (t.effective_to is null or t.effective_to >= v_cut))),
      ('something open', (select count(*) from returning_new n join public.miss_items i on n.uid in (i.owner_id, i.member_id) and i.status in ('open', 'submitted'))),
      ('an open pardon', (select count(*) from returning_new n join public.pardon_requests x on x.member_id = n.uid and x.status = 'open')),
      ('a plan still running', (select count(*) from returning_new n join public.comeback_plans x on x.user_id = n.uid) + (select count(*) from returning_new n join public.support_plans x on x.user_id = n.uid)),
      ('leave ahead', (select count(*) from returning_new n join public.leave_days l on l.user_id = n.uid and l.status = 'booked' and l.day >= v_cut)),
      ('missed days while away', (select count(*) from returning_new n join public.day_results d on d.user_id = n.uid and d.status = 'missed' and d.day > coalesce(n.last_tick, '-infinity'))),
      ('no pause to the day before', (select v_expect - count(*) from returning_new n join public.pauses z on z.user_id = n.uid and z.cancelled_at is null and z.start_day = v_cut and z.end_day = current_setting('returning.first_day')::date - 1)),
      ('no membership due on the first day', (select v_expect - count(*) from returning_new n join public.subscriptions x on x.user_id = n.uid and x.status = 'active' and x.payment_method_id is null
         and x.next_charge_at = current_setting('returning.first_day')::date::timestamp at time zone 'Africa/Lagos' and x.current_period_end = x.next_charge_at
         join public.member_plans pl on pl.id = x.plan_id and pl.amount_kobo = 500000 and pl.currency = 'NGN')),
      ('more than one membership', (select count(*) from (select 1 from returning_new n join public.subscriptions x on x.user_id = n.uid group by n.uid having count(*) > 1) z)),
      ('journal shared', (select count(*) from returning_new n join public.journal_entries j on j.user_id = n.uid and (j.share_with_family or cardinality(j.share_with) > 0))),
      ('check-ins without a known reason', (select count(*) from migration.issues i join migration.old_checkins c on c.id::text = i.old_id join returning_people p on p.id = c.user_id where i.kind = 'checkin_not_moved' and i.detail ->> 'reason' = 'other'))
    ) t (what, n) where n <> 0
  loop v_bad := v_bad || format('%s: %s', r.what, r.n); end loop;
  for r in select check_name from migration.compare_totals(array(select id from returning_people)) where gated and not ok loop
    v_bad := v_bad || format('compare: %s', r.check_name);
  end loop;
  for r in select k.key from returning_before b, jsonb_each(b.j) k where k.value is distinct from pg_temp.returning_others() -> k.key loop
    v_bad := v_bad || format('changed for someone else: %s', r.key);
  end loop;
  if cardinality(v_bad) > 0 then raise exception 'nothing was moved. %', array_to_string(v_bad, '; '); end if;
end $$;
\echo 'Every check passes. What came (counts only):'
insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
select space_id, null, 'migration.returning', 'memberships', uid, jsonb_build_object('first_day', current_setting('returning.first_day')) from returning_new;
select count(*) as members, (select count(*) from returning_again) as already_moved_once,
       (select count(*) from public.task_days d join returning_new n on n.uid = d.owner_id) as ticks,
       (select count(*) from public.journal_entries j join returning_new n on n.uid = j.user_id) as journal_entries,
       (select count(*) from public.payments j join returning_new n on n.uid = j.user_id) as old_payments,
       (select count(*) from public.community_posts j join returning_new n on n.uid = j.author_id) as rants
  from returning_new;
select :'apply' = 'yes' as returning_apply \gset
\if :returning_apply
  commit;
  \echo 'Moved.'
\else
  rollback;
  \echo 'Practice run: undone, nothing stays.'
\endif
