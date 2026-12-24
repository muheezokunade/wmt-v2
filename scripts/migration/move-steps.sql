-- The move, one member at a time, for the members in scope_old (scope.sql), with :'cutover'.
-- Included by move.sql (production) and run-and-compare.sql (dry run), so the dry run rehearses the
-- very steps production runs. All of each step first (so a pair forms once both buddies have
-- moved), then the next step. Each call is its own statement and transaction; output is hidden.
\o /dev/null
-- On the 1st: someone already in v2 gets their own last month's goals carried over now, as the app does within the hour. After
-- the move, only their own may be in the new month (own-v2-days.sql).
select private.carry_goals(sp.id, u.id, ((:'cutover')::date - interval '1 month')::date, (:'cutover')::date, (:'cutover')::date)
  from scope_old s join auth.users u on lower(u.email) = lower(s.email) join public.spaces sp on sp.slug = 'wmt'
 where extract(day from (:'cutover')::date) = 1
   and not exists (select 1 from migration.id_map im where im.old_table = 'users' and im.old_id = s.id::text);
select format('select migration.run(%L)', email) from scope_old order by email \gexec
\o
\ir own-v2-days.sql
\o /dev/null
select format('select migration.run_history(%L, %L)', email, :'cutover') from scope_old order by email \gexec
select format('select migration.run_records(%L, %L)', email, :'cutover') from scope_old order by email \gexec
\o
-- NEWCOMER-OLD-EMAIL: joining as a newcomer started free days, so the move didn't count the month they had paid for in the old
-- app, and they'd be asked to pay again. That month counts, as it does for everyone else who moves.
with paid as (
  select o.uid, max(m.month_start) as latest from own_v2 o
    join migration.old_membership_payments m on m.user_id = o.old_id and m.confirmed and m.confirmed_at is not null
   group by o.uid),
counted as (
  update public.subscriptions s
     set status = 'active', trial_ends_at = null, current_period_start = p.latest, current_period_end = p.latest + interval '1 month',
         next_charge_at = p.latest + interval '1 month'
    from paid p
   where s.user_id = p.uid and s.space_id = (select id from public.spaces where slug = 'wmt') and s.status = 'trialing'
     and p.latest + interval '1 month' > greatest(private.rules_now(), (:'cutover')::date)
  returning s.space_id, s.id, s.current_period_end),
logged as (
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  select space_id, null, 'subscription.paid_in_old_app', 'subscriptions', id, jsonb_build_object('paid_until', current_period_end, 'was', 'free days')
    from counted returning 1)
select count(*) as paid_months_counted from logged \gset
\echo 'Free days replaced by the month they paid for in the old app (count):' :paid_months_counted
-- DAY-30 (a) (Muheez's yes, 22 Dec): in the run that moves everyone on the night of 29 Dec (moved_before given, cutover
-- 30 Dec), 30 Dec is a leave day WMT gives, since they first hear about v2 that morning. It uses none of their own
-- leave. Never the beta families (not in scope_old).
-- DAY-1-JAN (#830, 24 Dec): the 1 Jan run gives 1 Jan for the same reason, except to someone who already had goals of their
-- own in v2: they know the app, and their day counts.
select :'moved_before' <> '' and :'cutover' in ('2026-12-30', '2027-01-01') as give_move_leave \gset
\if :give_move_leave
  select coalesce(sum(migration.give_move_leave(s.email, :'cutover')), 0) as move_leave_given from scope_old s
   where :'cutover' = '2026-12-30' or not exists (select 1 from own_v2 o where o.old_id = s.id and o.has_goals) \gset
  \echo 'Leave day given on the cutover day (count):' :move_leave_given
\endif
