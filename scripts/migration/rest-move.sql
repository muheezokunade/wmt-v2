-- REST-MOVE (Muheez, 26 Dec; Reviewer, #830 06:26 and 07:12): the old app's deactivated accounts that have real records
-- come across switched off ('deactivated', as Admin's Deactivate leaves someone), so an admin can reactivate them later. Moves only the old accounts whose md5(id) is given, all or nothing: everything after the emails
-- step is one transaction, and any check that fails undoes all of it. Counts only in the output, never a name or an email.
--
--   -v ids='md5,md5,…'      md5 of each old user id (the list Muheez has seen)
--   -v expect=N             how many there are; the run stops unless every one is found
--   -v step=emails          writes users_to_move.csv (those with no account here yet) for create-accounts.mjs, and stops
--   -v step=move
--   -v since=TIMESTAMP      (move) when this run began, before create-accounts.mjs: an account made before then already
--                           has a life here, so its person is left out and counted, never merged
--   -v apply=yes            anything else: does it all, checks it all, then undoes it (the dry run, the default)
--
-- How they come in: migration.run brings a deactivated account in as 'left'; then it's switched off, with a
-- member_deactivations row from the move day (no family, no membership to freeze, a plain reason). A member, in no family
-- and no buddy pair, with their history, ticks, coins and belt, goals as past goals, and the months they paid. Nothing owed, asked or
-- running comes, and nothing is sent: no email (create-accounts.mjs sends none), no notice, no fee due.
-- Daytime only: refused between 22:30 and 06:00 Lagos, so it never meets the nightly close or the go-live window.
-- Needs a fresh load-export.sql first, in the same run: it edits those loaded copies, never the old app.
\set ON_ERROR_STOP on
set client_min_messages = warning;
\if :{?apply}
\else
  \set apply no
\endif
\if :{?since}
\else
  \set since 'infinity'
\endif
select set_config('rest.ids', :'ids', false) as a, set_config('rest.expect', :'expect', false) as b,
       set_config('rest.since', :'since', false) as c \gset rest_

do $$
declare
  v_now time := (private.rules_now() at time zone 'Africa/Lagos')::time;
begin
  if v_now >= time '22:30' or v_now < time '06:00' then raise exception 'daytime only: not between 22:30 and 06:00 Lagos'; end if;
end $$;

drop table if exists rest_people;
create temp table rest_people (id uuid primary key, email text not null, last_tick date, left_out boolean not null default false);
do $$
declare
  v_ids text[] := array(select distinct lower(btrim(x)) from unnest(string_to_array(current_setting('rest.ids'), ',')) x where btrim(x) <> '');
  v_expect integer := current_setting('rest.expect')::integer;
  v_n integer;
begin
  if cardinality(v_ids) <> v_expect then raise exception 'the list has % different entries, not %', cardinality(v_ids), v_expect; end if;
  insert into rest_people (id, email, last_tick)
  select u.id, lower(btrim(u.email)), (select max(c.date) from migration.old_checkins c where c.user_id = u.id and c.completed)
    from migration.old_users u where md5(u.id::text) = any (v_ids);
  get diagnostics v_n = row_count;
  if v_n <> v_expect then raise exception 'found % of the % old accounts', v_n, v_expect; end if;
  select count(*) into v_n from rest_people p join migration.id_map m on m.old_table = 'users' and m.old_id = p.id::text;
  if v_n > 0 then raise exception '% of them have moved already', v_n; end if;
  select count(*) into v_n from rest_people p join migration.old_users u on u.id = p.id where coalesce(u.is_active, true);
  if v_n > 0 then raise exception '% of them are still active in the old app', v_n; end if;
  -- An email that already has an account here (made before this run began) is someone with a life here: left out, counted.
  update rest_people p set left_out = true
   where exists (select 1 from auth.users a where lower(a.email) = p.email and a.created_at < current_setting('rest.since')::timestamptz);
end $$;

\echo 'The list (counts only):'
select count(*) as listed, count(*) filter (where left_out) as left_out_email_already_here,
       count(*) filter (where not left_out) as to_move, count(*) filter (where not left_out and last_tick is null) as never_ticked
  from rest_people;

select :'step' = 'emails' as rest_emails \gset
\if :rest_emails
  \copy (select p.email from rest_people p where not p.left_out and not exists (select 1 from auth.users a where lower(a.email) = p.email) order by p.email) to 'users_to_move.csv' with (format csv, header)
  \echo 'Wrote users_to_move.csv.'
  \quit
\endif
select set_config('rest.apply', :'apply', false) as d \gset rest_

-- Repeatable read: members tick in the daytime, and the before-and-after compare must see one snapshot of everyone else,
-- or someone's tick between the two counts would read as a change and undo the run.
begin isolation level repeatable read;
delete from rest_people where left_out;
alter table rest_people add uid uuid;
-- A dry run makes the missing accounts itself, only inside this transaction, so it leaves none behind.
insert into auth.users (id, email) select gen_random_uuid(), p.email from rest_people p
 where current_setting('rest.apply') <> 'yes' and not exists (select 1 from auth.users a where lower(a.email) = p.email);
update rest_people p set uid = a.id from auth.users a where lower(a.email) = p.email;
do $$
begin
  if exists (select 1 from rest_people where uid is null) then raise exception 'some have no account yet: run create-accounts.mjs first'; end if;
end $$;

-- What everyone else has, before: compared again at the end. The messages count covers everyone, them included.
create function pg_temp.rest_others() returns jsonb language sql as $$
  select jsonb_build_object(
    'memberships', (select md5(string_agg(m::text, '|' order by m.id)) from public.memberships m where m.user_id not in (select uid from rest_people)),
    'active members', (select count(*) from public.memberships where status = 'active'),
    'families', (select md5(string_agg(m::text, '|' order by m.id)) from public.buddy_family_members m),
    'pairs', (select md5(string_agg(x::text, '|' order by x.id)) from public.buddy_pairs x),
    'goals', (select md5(string_agg(g::text, '|' order by g.id)) from public.goals g where g.owner_id not in (select uid from rest_people)),
    'actions', (select md5(string_agg(g::text, '|' order by g.id)) from public.tasks g where g.owner_id not in (select uid from rest_people)),
    'days', (select md5(string_agg(d::text, '|' order by d.space_id, d.user_id, d.day)) from public.day_results d where d.user_id not in (select uid from rest_people)),
    'open items', (select md5(string_agg(x::text, '|' order by x.id)) from public.miss_items x where x.owner_id not in (select uid from rest_people) and x.member_id not in (select uid from rest_people)),
    'fees', (select md5(string_agg(x::text, '|' order by x.id)) from public.subscriptions x where x.user_id is null or x.user_id not in (select uid from rest_people)),
    'payments', (select md5(string_agg(x::text, '|' order by x.id)) from public.payments x where x.user_id not in (select uid from rest_people)),
    'coins, XP and streaks', (select md5(string_agg(x::text, '|' order by x.space_id, x.user_id)) from public.member_stats x where x.user_id not in (select uid from rest_people)),
    'messages', (select count(*) from public.notifications) + (select count(*) from public.whatsapp_messages))
$$;
create temp table rest_before on commit drop as select pg_temp.rest_others() as j;
\if :{?pause}
  select pg_sleep(:pause);   -- tests only: room for another session to tick here
\endif

-- 1. The loaded copy, for these people only. The old app isn't touched, and every load replaces it.
update migration.old_users u set is_active = false, is_admin = false from rest_people p where p.id = u.id;
delete from migration.old_family_members m using rest_people p where p.id = m.user_id;
-- Nothing owed, asked or running: only what was settled comes.
delete from migration.old_penalties x using rest_people p where p.id = x.user_id and x.settled_at is null;
delete from migration.old_pardon_requests x using rest_people p where p.id = x.user_id and x.decision_processed_at is null;
delete from migration.old_comeback_plans x using rest_people p where p.id = x.user_id;
delete from migration.old_pip_plans x using rest_people p where p.id = x.member_id;
delete from migration.old_leave_bookings x using rest_people p where p.id = x.user_id and x.leave_date > coalesce(p.last_tick, '-infinity');
delete from migration.old_journal_shares s using migration.old_journal_entries e, rest_people p where e.id = s.entry_id and p.id = e.user_id;
-- An action ends on their last tick, so the time away has no actions and no later month's goal.
delete from migration.old_goals g using rest_people p
 where p.id = g.user_id and (p.last_tick is null or coalesce(g.start_date, (g.created_at at time zone 'Africa/Lagos')::date, p.last_tick) > p.last_tick)
   and not exists (select 1 from migration.old_checkins c where c.goal_id = g.id);
update migration.old_goals g set end_date = least(g.end_date, p.last_tick) from rest_people p where p.id = g.user_id;
-- Their old streak is over; the best one and its certificates come from the days themselves.
delete from migration.old_streaks s using rest_people p where p.id = s.user_id;
insert into migration.old_streaks (user_id, streak_days, as_of)
select id, 0, (private.rules_now() at time zone 'Africa/Lagos')::date - 1 from rest_people;
-- Old pairs are marked as dealt with, so no later run makes one again.
select count(migration.remember('pairs', x.old_id, migration.stable_uuid('rest:no-pair:' || x.old_id))) as old_pairs_closed
  from (select b.id::text as old_id from migration.old_buddy_relationships b
         where b.user_one_id in (select id from rest_people) or b.user_two_id in (select id from rest_people)
        union
        select s.host_id || ':' || s.member_id from migration.old_support_connections s
         where s.host_id in (select id from rest_people) or s.member_id in (select id from rest_people)) x
 where migration.new_id('pairs', x.old_id) is null;

-- 2. The same steps as everyone else's move.
select (private.rules_now() at time zone 'Africa/Lagos')::date as rest_cutover \gset
\o /dev/null
select format('select migration.run(%L)', email) from rest_people order by email \gexec
select format('select migration.run_history(%L, %L)', email, :'rest_cutover') from rest_people order by email \gexec
select format('select migration.run_records(%L, %L)', email, :'rest_cutover') from rest_people order by email \gexec
select migration.report_checkin_gaps_for(array(select id from rest_people), :'rest_cutover');
\o

-- 3. Switched off, as Admin's Deactivate leaves someone.
create temp table rest_new on commit drop as
select p.id as old_id, m.new_id as uid, s.id as space_id, p.last_tick
  from rest_people p join migration.id_map m on m.old_table = 'users' and m.old_id = p.id::text
  cross join (select id from public.spaces where slug = 'wmt') s;
-- No goal carries on: what they set in the old app is past goals.
update public.goals g set dropped_from = :'rest_cutover'::date from rest_new n
 where g.owner_id = n.uid and g.space_id = n.space_id and g.dropped_from is null and g.month >= date_trunc('month', :'rest_cutover'::date)::date;
-- The months they paid stay in their payments; nothing runs on to fall due.
update public.subscriptions x set status = 'ended' from rest_new n
 where x.user_id = n.uid and x.space_id = n.space_id and x.status not in ('cancelled', 'ended');
-- If they come back, the whole Welcome, first goals and the rules included.
update public.onboarding o set from_old_app = false from rest_new n where o.user_id = n.uid and o.space_id = n.space_id;
update public.memberships m set status = 'deactivated', role = 'member' from rest_new n
 where m.user_id = n.uid and m.space_id = n.space_id and m.status = 'left';
insert into public.member_deactivations (space_id, user_id, reason, deactivated_by, deactivated_at, from_day, family_id, subscription_id, subscription_status)
select space_id, uid, 'Came over from the old app, switched off', null, private.rules_now(), :'rest_cutover'::date, null, null, null from rest_new;
-- Rules first, as returning.sql does for the January returners: if an admin reactivates them, nothing counts (no prayer,
-- no missed day, nothing owed) until the day after they accept the rules, however long they take to open the app.
insert into private.rules_first (space_id, user_id, since) select space_id, uid, :'rest_cutover'::date from rest_new
on conflict (space_id, user_id) do update set since = excluded.since, first_day = null;

-- 4. Every check, or nothing stays.
do $$
declare
  v_expect integer := (select count(*) from rest_people);
  v_cut date := (private.rules_now() at time zone 'Africa/Lagos')::date;
  v_bad text[] := '{}';
  r record;
begin
  for r in
    select * from (values
      ('not moved', (select v_expect - count(*) from rest_new)),
      ('not switched off as a member', (select v_expect - count(*) from rest_new n join public.memberships m on m.user_id = n.uid and m.space_id = n.space_id and m.status = 'deactivated' and m.role = 'member')),
      ('not rules first', (select v_expect - count(*) from rest_new n join private.rules_first rf on rf.space_id = n.space_id and rf.user_id = n.uid and rf.first_day is null)),
      ('no switched-off record from today', (select v_expect - count(*) from rest_new n join public.member_deactivations x on x.space_id = n.space_id and x.user_id = n.uid and x.reactivated_at is null and x.from_day = v_cut and x.family_id is null and x.subscription_id is null)),
      ('a membership anywhere else', (select count(*) from rest_new n join public.memberships m on m.user_id = n.uid and m.space_id <> n.space_id)),
      ('in a family', (select count(*) from rest_new n join public.buddy_family_members f on f.user_id = n.uid)),
      ('in a pair', (select count(*) from rest_new n join public.buddy_pairs b on n.uid in (b.member_a, b.member_b))),
      ('goals that could carry on', (select count(*) from rest_new n join public.goals g on g.owner_id = n.uid and g.month >= date_trunc('month', v_cut)::date and g.dropped_from is null)),
      ('actions of their own still running', (select count(*) from rest_new n join public.tasks t on t.owner_id = n.uid and t.builtin is null and (t.effective_to is null or t.effective_to >= v_cut))),
      ('a fee that could fall due', (select count(*) from rest_new n join public.subscriptions x on x.user_id = n.uid and x.status not in ('cancelled', 'ended'))),
      ('something owed', (select count(*) from rest_new n join public.miss_items i on n.uid in (i.owner_id, i.member_id) and i.status in ('open', 'submitted'))),
      ('an open pardon', (select count(*) from rest_new n join public.pardon_requests x on x.member_id = n.uid and x.status = 'open')),
      ('a plan still running', (select count(*) from rest_new n join public.comeback_plans x on x.user_id = n.uid) + (select count(*) from rest_new n join public.support_plans x on x.user_id = n.uid)),
      ('leave ahead', (select count(*) from rest_new n join public.leave_days l on l.user_id = n.uid and l.status = 'booked' and l.day >= v_cut)),
      ('missed days after their last tick', (select count(*) from rest_new n join public.day_results d on d.user_id = n.uid and d.status = 'missed' and d.day > coalesce(n.last_tick, '-infinity'))),
      ('journal shared', (select count(*) from rest_new n join public.journal_entries j on j.user_id = n.uid and (j.share_with_family or cardinality(j.share_with) > 0))),
      ('check-ins without a known reason', (select count(*) from migration.issues i join migration.old_checkins c on c.id::text = i.old_id join rest_people p on p.id = c.user_id where i.kind = 'checkin_not_moved' and i.detail ->> 'reason' = 'other'))
    ) t (what, n) where n <> 0
  loop v_bad := v_bad || format('%s: %s', r.what, r.n); end loop;
  for r in select check_name from migration.compare_totals(array(select id from rest_people)) where gated and not ok loop
    v_bad := v_bad || format('compare: %s', r.check_name);
  end loop;
  for r in select k.key from rest_before b, jsonb_each(b.j) k where k.value is distinct from pg_temp.rest_others() -> k.key loop
    v_bad := v_bad || format('changed for someone else: %s', r.key);
  end loop;
  if cardinality(v_bad) > 0 then raise exception 'nothing was moved. %', array_to_string(v_bad, '; '); end if;
end $$;
\echo 'Every check passes. What came (counts only):'
insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
select space_id, null, 'migration.rest_move', 'memberships', uid, jsonb_build_object('as', 'deactivated') from rest_new;
select count(*) as members,
       (select count(*) from public.task_days d join rest_new n on n.uid = d.owner_id) as ticks,
       (select count(*) from public.goals g join rest_new n on n.uid = g.owner_id) as past_goals,
       (select count(*) from public.payments j join rest_new n on n.uid = j.user_id) as paid_months,
       (select count(*) from public.journal_entries j join rest_new n on n.uid = j.user_id) as journal_entries
  from rest_new;
select :'apply' = 'yes' as rest_apply \gset
\if :rest_apply
  commit;
  \echo 'Moved.'
\else
  rollback;
  \echo 'Dry run: undone, nothing stays.'
\endif
