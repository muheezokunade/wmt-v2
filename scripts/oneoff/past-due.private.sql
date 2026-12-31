-- Read-only (Reviewer, 31 Dec): the members whose fee is past due now. For each: when it fell due and from what, the last
-- moment to pay (and what the rule gives: 11pm on the 5th day after), whether a pause or days away moved the date, and every
-- fee notice with when it went. Changes nothing.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Names nobody here. Delete after 16 January.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\pset null '-'
\x on
with due as (
  select s.*, private.member_time_zone(s.space_id, s.user_id) as tz from public.subscriptions s where s.status = 'past_due'
)
select p.first_name, sp.slug as space, m.status as member, m.role, private.pays_no_fee(s.space_id, s.user_id) as pays_no_fee,
       to_char(private.rules_now() at time zone s.tz, 'Dy DD Mon HH24:MI') as now_there, s.tz,
       to_char(s.unpaid_since at time zone s.tz, 'Dy DD Mon HH24:MI') as fell_due,
       to_char(s.trial_ends_at at time zone s.tz, 'Dy DD Mon HH24:MI') as free_days_ended,
       to_char(s.current_period_start at time zone s.tz, 'DD Mon YYYY') as last_month_from,
       to_char(s.current_period_end at time zone s.tz, 'Dy DD Mon HH24:MI') as last_month_to,
       to_char(s.next_charge_at at time zone s.tz, 'Dy DD Mon HH24:MI') as next_charge,
       to_char(s.grace_ends_at at time zone s.tz, 'Dy DD Mon HH24:MI') as last_moment_to_pay,
       to_char(private.lock_at(s.space_id, s.user_id, (s.unpaid_since at time zone s.tz)::date + 5) at time zone s.tz, 'Dy DD Mon HH24:MI') as rule_says,
       s.refunded_kobo is not null as refunded, s.under_notice, s.cancel_at_period_end as leaving,
       (m.created_at at time zone s.tz)::date as joined, (s.created_at at time zone s.tz)::date as membership_made,
       exists (select 1 from migration.id_map i where i.old_table = 'users' and i.new_id = s.user_id) as from_old_app,
       (select string_agg(z.start_day || ' to ' || z.end_day || ', made ' || (z.created_at at time zone s.tz)::date
               || case when z.cancelled_at is null then '' else ', ended ' || (z.cancelled_at at time zone s.tz)::date end, '; ' order by z.start_day)
          from public.pauses z where z.space_id = s.space_id and z.user_id = s.user_id) as pauses,
       (select string_agg(a.action || coalesce(' ' || (a.details ->> 'days') || ' days', '') || ' on ' || to_char(a.created_at at time zone s.tz, 'DD Mon HH24:MI'), '; ' order by a.created_at)
          from public.audit_log a where a.target_id = s.id and a.action in ('subscription.paused_fee_moved', 'subscription.pause_cancelled_fee_moved_back', 'subscription.away_days_added')) as moved_by,
       (select string_agg(e.status || ' to ' || coalesce((e.new_due_at at time zone s.tz)::date::text, '-'), '; ' order by e.created_at)
          from public.extension_requests e where e.subscription_id = s.id) as more_time_asked,
       (select string_agg(x.status || ' on ' || to_char(x.created_at at time zone s.tz, 'DD Mon HH24:MI'), '; ' order by x.created_at)
          from public.payments x where x.space_id = s.space_id and x.user_id = s.user_id and x.kind = 'membership') as payments,
       (select string_agg(E'\n  ' || to_char(n.send_after at time zone s.tz, 'DD Mon HH24:MI') || ' · ' || n.title || ' · push ' || coalesce(n.push_status, '-')
               || ', email ' || coalesce(n.email_status, '-') || case when n.read_at is null then '' else ', read' end, '' order by n.send_after)
          from public.notifications n where n.space_id = s.space_id and n.user_id = s.user_id
           and (n.url like '/you/membership%' or n.dedupe_key ~ '^(renew|trial|grace|price)' or (n.title like 'Ticking is%' and n.body like '%Membership%'))) as fee_notices
  from due s
  left join public.profiles p on p.id = s.user_id
  left join public.spaces sp on sp.id = s.space_id
  left join public.memberships m on m.space_id = s.space_id and m.user_id = s.user_id
 order by s.unpaid_since, p.first_name;
rollback;
