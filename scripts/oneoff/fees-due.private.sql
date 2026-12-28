-- Read-only (Reviewer, 27 Dec, before Monday's fee updates): whose free days, paid month or time to pay ends before 16 January,
-- and when, so nobody is asked to pay by mistake. Members only; the newest membership row of each.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Names nobody here. Delete after 16 January.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
select s.status, count(*) as members
  from public.memberships m
  left join lateral (select s0.status::text from public.subscriptions s0 where s0.space_id = m.space_id and s0.user_id = m.user_id
                      order by (s0.ended_at is null) desc, s0.created_at desc limit 1) s on true
 where m.status = 'active' group by 1 order by 1;
select p.first_name, (select u.email from auth.users u where u.id = p.id) as email, s.status,
       (s.trial_ends_at at time zone 'Africa/Lagos')::timestamp(0) as free_days_end,
       (s.current_period_end at time zone 'Africa/Lagos')::timestamp(0) as paid_until,
       (s.grace_ends_at at time zone 'Africa/Lagos')::timestamp(0) as time_to_pay_ends,
       (s.next_charge_at at time zone 'Africa/Lagos')::timestamp(0) as next_charge,
       s.under_notice,
       exists (select 1 from public.pauses z where z.space_id = m.space_id and z.user_id = m.user_id) as any_pause,
       (m.created_at at time zone 'Africa/Lagos')::date as joined
  from public.memberships m
  join public.profiles p on p.id = m.user_id
  join lateral (select * from public.subscriptions s0 where s0.space_id = m.space_id and s0.user_id = m.user_id
                 order by (s0.ended_at is null) desc, s0.created_at desc limit 1) s on true
 where m.status = 'active'
   and (s.trial_ends_at < '2027-01-16' or s.current_period_end < '2027-01-16' or s.grace_ends_at < '2027-01-16' or s.next_charge_at < '2027-01-16')
 order by coalesce(s.trial_ends_at, s.current_period_end, s.grace_ends_at, s.next_charge_at), 1;
rollback;
