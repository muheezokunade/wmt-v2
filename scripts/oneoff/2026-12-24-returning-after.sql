-- Read-only: the members moved by Go live → returning, counted after it. Counts only (this log is public).
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
with r as (select distinct target_id as uid, space_id from public.audit_log where action = 'migration.returning')
select (select count(*) from r) as moved,
  (select count(*) from r join public.memberships m on m.user_id = r.uid and m.space_id = r.space_id where m.status = 'active' and m.role = 'member') as active_members,
  (select count(*) from r join public.pauses p on p.user_id = r.uid and p.space_id = r.space_id where p.cancelled_at is null and p.end_day = date '2026-12-31') as paused_to_31_dec,
  (select count(*) from r join public.subscriptions s on s.user_id = r.uid) as memberships,
  (select count(*) from r join public.subscriptions s on s.user_id = r.uid join public.member_plans pl on pl.id = s.plan_id
    where s.status = 'active' and s.payment_method_id is null and pl.amount_kobo = 500000
      and s.next_charge_at = timestamptz '2027-01-01 00:00+01') as fee_due_1_jan,
  (select count(*) from r join public.buddy_family_members f on f.user_id = r.uid) as in_a_family,
  (select count(*) from r join public.buddy_pairs b on r.uid in (b.member_a, b.member_b)) as in_a_pair,
  (select count(*) from r join public.miss_items i on r.uid in (i.owner_id, i.member_id) where i.status in ('open', 'submitted')) as open_items,
  (select count(*) from r join public.notifications n on n.user_id = r.uid) as messages,
  (select count(*) from r join public.goals g on g.owner_id = r.uid where g.month >= date '2026-12-01' and g.dropped_from is null) as goals_now,
  (select count(*) from r join private.rules_first f on f.user_id = r.uid and f.space_id = r.space_id where f.first_day is null) as waiting_to_accept_rules,
  (select count(*) from r join public.task_days d on d.owner_id = r.uid) as ticks;
select f.name ilike '%azm%' as azm, count(*) as members, count(*) filter (where m.status = 'active') as active
  from public.buddy_family_members x join public.buddy_families f on f.id = x.family_id join public.memberships m on m.user_id = x.user_id and m.space_id = f.space_id
 where f.name ilike '%azm%' group by 1;
rollback;
