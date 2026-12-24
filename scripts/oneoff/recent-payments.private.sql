-- Read-only (Muheez, 24 Dec: a first live payment to check): the last three days' payments, whether each was recorded whole
-- (verified, its invoice, the card, Paystack's message handled), what that membership charges next, and whether the longer plans are on.
-- PRIVATE: go-live encrypts the whole output to ops/oneoff-recipient.pem. Names nobody here. Kept for the first weeks of payments.
begin transaction read only;
set local statement_timeout = '30s';
\pset pager off
\x on
select p.first_name, pay.kind, pay.amount_kobo / 100 as naira, pay.status, pay.channel, pay.gateway_response,
       (pay.created_at at time zone 'Africa/Lagos')::timestamp(0) as started, (pay.paid_at at time zone 'Africa/Lagos')::timestamp(0) as paid,
       pay.verified_at is not null as verified, i.status as invoice, c.id is not null as card_saved, c.is_default as card_is_default,
       c.reusable as card_reusable, c.disabled_at is not null as card_disabled,
       s.status as membership, s.payment_method_id is not distinct from pay.payment_method_id as renews_on_this_card,
       (s.trial_ends_at at time zone 'Africa/Lagos')::timestamp(0) as trial_ends, (s.current_period_end at time zone 'Africa/Lagos')::timestamp(0) as paid_until,
       (s.next_charge_at at time zone 'Africa/Lagos')::timestamp(0) as next_charge,
       (select string_agg(o.kind || ' ' || o.amount_kobo / 100 || ' ' || o.status || ' due ' || o.due_at::date, '; ') from public.invoices o
         where o.space_id = pay.space_id and o.user_id = pay.user_id and o.status not in ('paid', 'void')) as still_owed
  from public.payments pay
  join public.profiles p on p.id = pay.user_id
  left join public.invoices i on i.id = pay.invoice_id
  left join public.payment_methods c on c.id = pay.payment_method_id
  left join lateral (select * from public.subscriptions s0 where s0.space_id = pay.space_id and s0.user_id = pay.user_id
                      order by (s0.ended_at is null) desc, s0.created_at desc limit 1) s on true
 where pay.created_at > now() - interval '3 days'
 order by pay.created_at;
select event, processed_at is not null as handled, result, attempts, error is not null as had_error, count(*)
  from public.webhook_events where received_at > now() - interval '3 days' group by 1, 2, 3, 4, 5 order by 1;
select 'platform' as switch, f.enabled, f.reason, (f.updated_at at time zone 'Africa/Lagos')::timestamp(0) as changed, null::text as by from public.platform_flags f where f.key = 'long_plans'
union all
select 'group', g.enabled, g.reason, (g.updated_at at time zone 'Africa/Lagos')::timestamp(0), p.first_name from public.feature_flags g left join public.profiles p on p.id = g.updated_by where g.key = 'long_plans';
select a.action, a.details, (a.created_at at time zone 'Africa/Lagos')::timestamp(0) as at, a.actor_id is not null as by_a_person
  from public.audit_log a where a.details ->> 'key' = 'long_plans' order by a.created_at;
select public.feature_enabled('long_plans', s.id) as longer_plans_on, (select max(version) from supabase_migrations.schema_migrations) as newest_update,
       (select count(*) from public.subscriptions b where b.space_id = s.id and b.next_plan_id is not null and b.status in ('active', 'past_due')) as members_moving_to_one,
       (select string_agg(m.interval_months || ' months ' || m.amount_kobo / 100, ', ' order by m.interval_months) from public.member_plans m where m.space_id = s.id and (m.active or m.offered)) as plans
  from public.spaces s where s.slug = 'wmt';
rollback;
