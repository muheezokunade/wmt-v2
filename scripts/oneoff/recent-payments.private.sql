-- Read-only (Muheez, 24 Dec: a first live payment to check): the last three days' payments, whether each was recorded whole
-- (verified, its invoice, the card, Paystack's message handled), and what that membership charges next.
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
rollback;
