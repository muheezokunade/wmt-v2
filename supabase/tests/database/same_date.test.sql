-- SAME-DATE (996500): a renewal paid late, inside the days to pay, keeps its date. Due 1 January and paid on the 4th:
-- paid up to 31 January, due again on 1 February. Unchanged: paying early, 3, 6 and 12 months at once, a saved card, a
-- refund, a first month (from the day they pay), the free days. Not decided: paying after the last day (as before).
-- The end of a month comes back to the 31st. Made-up people only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(54);

create function pg_temp.u(p text) returns uuid language sql as $$ select ('96500000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.s() returns uuid language sql as $$ select '96500000-0000-4000-8000-0000000000a0'::uuid $$;
create function pg_temp.at(t text) returns boolean language sql as $$ select set_config('wmt.test_now', t, true) is null $$;
create function pg_temp.sub(p text) returns public.subscriptions language sql as $$
  select * from public.subscriptions where user_id = pg_temp.u(p) and status not in ('ended', 'cancelled') order by created_at desc limit 1 $$;
-- A payment that opens now and arrives through the webhook's call, on plan p_plan (the monthly one if null).
create function pg_temp.pay(p text, p_plan uuid default null, p_ref text default null) returns text language plpgsql as $$
declare v_ref text := coalesce(p_ref, 'wmt_sd_' || p || '_' || extract(epoch from private.rules_now())::bigint);
        v_amount bigint := coalesce((select amount_kobo from public.member_plans where id = p_plan), 500000);
        v_invoice uuid;
        v_said text;
begin
  insert into public.invoices (space_id, user_id, kind, amount_kobo, currency, status, due_at, plan_id)
  values (pg_temp.s(), pg_temp.u(p), 'membership', v_amount, 'NGN', 'open', private.rules_now(), p_plan) returning id into v_invoice;
  insert into public.payments (space_id, user_id, invoice_id, kind, status, amount_kobo, currency, reference, created_at, plan_id)
  values (pg_temp.s(), pg_temp.u(p), v_invoice, 'membership', 'pending', v_amount, 'NGN', v_ref, private.rules_now(), p_plan);
  v_said := public.apply_payment_success(v_ref, jsonb_build_object('status', 'success', 'amount', v_amount, 'currency', 'NGN',
           'channel', 'bank_transfer', 'paid_at', private.rules_now()));
  -- It's stamped as checked by the real clock. The days here are made up, so it's stamped by them: or, once a day has really
  -- passed, the payment before looks newer than this one's checkout, and this one reads as a second payment for that month.
  update public.payments set verified_at = private.rules_now() where reference = v_ref and verified_at is not null;
  return v_said;
end $$;

select pg_temp.at('2026-12-01 09:00+00');
insert into auth.users (id, email) select pg_temp.u(x), 'sd-' || x || '@example.test'
  from unnest(array['01','21','22','23','24','25','26','27','28','29','30','31','32','33','34','35','36','40','41','42','43','44','45','46','47','48']) x;
update public.profiles set first_name = 'Made-up ' || right(id::text, 2), time_zone = 'Africa/Lagos'
 where id in (select pg_temp.u(x) from unnest(array['01','21','22','23','24','25','26','27','28','29','30','31','32','33','34','35','36','40','41','42','43','44','45','46','47','48']) x);
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'sd-space', 'Made-up group');
insert into public.space_settings (space_id) values (pg_temp.s());
insert into public.memberships (space_id, user_id, role)
select pg_temp.s(), pg_temp.u(x), (case x when '01' then 'owner' else 'member' end)::public.space_role
  from unnest(array['01','21','22','23','24','25','26','27','28','29','30','31','32','33','34','35','36','40','41','42','43','44','45','46','47','48']) x;
insert into public.member_plans (id, space_id, name, amount_kobo, interval_months, trial_days) values
  ('96500000-0000-4000-8000-0000000000b1', pg_temp.s(), 'Monthly', 500000, 1, 10),
  ('96500000-0000-4000-8000-0000000000b3', pg_temp.s(), '3 months', 1400000, 3, 10),
  ('96500000-0000-4000-8000-0000000000b6', pg_temp.s(), '6 months', 2700000, 6, 10),
  ('96500000-0000-4000-8000-0000000000bc', pg_temp.s(), '12 months', 5000000, 12, 10);
-- Due at 11am Lagos on 1 January. 22 is paid to 1 February. 30 is due at 11pm on 31 January. 31's date was moved by days.
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, same_date_from)
select pg_temp.s(), pg_temp.u(x), '96500000-0000-4000-8000-0000000000b1', 'active',
       case x when '22' then '2027-01-01 10:00+00' when '30' then '2026-12-31 22:00+00' when '31' then '2027-01-31 22:00+00' else '2026-12-01 10:00+00' end::timestamptz,
       case x when '22' then '2027-02-01 10:00+00' when '30' then '2027-01-31 22:00+00' when '31' then '2027-03-03 22:00+00' else '2027-01-01 10:00+00' end::timestamptz,
       case x when '22' then '2027-02-01 10:00+00' when '30' then '2027-01-31 22:00+00' when '31' then '2027-03-03 22:00+00' else '2027-01-01 10:00+00' end::timestamptz,
       case x when '31' then '2027-01-31 22:00+00' end::timestamptz
  from unnest(array['21','22','23','24','25','26','27','29','30','31','32','33','34']) x;
-- 28 and 35: free days to 11pm on 10 January.
insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at)
select pg_temp.s(), pg_temp.u(x), '96500000-0000-4000-8000-0000000000b1', 'trialing', '2027-01-10 22:00+00' from unnest(array['28','35']) x;
-- 26 has a saved card (a made-up authorization).
insert into public.billing_customers (space_id, user_id, email) values (pg_temp.s(), pg_temp.u('26'), 'sd-26@example.test');
insert into public.payment_methods (space_id, customer_id, authorization_code, channel, last4, exp_month, exp_year, reusable, is_default)
select pg_temp.s(), id, 'AUTH_sd_26', 'card', '4081', 12, 2030, true, true from public.billing_customers where user_id = pg_temp.u('26');
update public.subscriptions set payment_method_id = (select id from public.payment_methods where authorization_code = 'AUTH_sd_26') where user_id = pg_temp.u('26');

-- 1 January, 11:10am: the renewals by link are missed (the days to pay run to 11pm on the 6th).
select pg_temp.at('2027-01-01 10:10+00');
select private.renewal_missed(id, 'no reusable card: renew link sent') from public.subscriptions
 where user_id in (select pg_temp.u(x) from unnest(array['21','23','24','25','27','29','32','34']) x);
select is((pg_temp.sub('21')).grace_ends_at, '2027-01-06 22:00+00'::timestamptz, 'due 1 January: until 11pm on the 6th');

-- The card is charged on the 1st, 11 minutes after its date.
insert into public.payments (space_id, user_id, kind, status, amount_kobo, currency, reference, created_at, payment_method_id)
select pg_temp.s(), pg_temp.u('26'), 'membership', 'pending', 500000, 'NGN', 'wmt_r_sd26', private.rules_now(), payment_method_id from pg_temp.sub('26');
select public.apply_payment_success('wmt_r_sd26', '{"status": "success", "amount": 500000, "currency": "NGN", "channel": "card"}'::jsonb || jsonb_build_object('paid_at', private.rules_now()));
select is((pg_temp.sub('26')).current_period_end, '2027-02-01 10:00+00'::timestamptz, 'a saved card: due again on 1 February, at the same time');

-- 4 January, 12:15: paid late, inside the days to pay.
select pg_temp.at('2027-01-04 11:15+00');
select is(pg_temp.pay('21'), 'applied', 'the late payment is applied');
select is((pg_temp.sub('21')).current_period_start, '2027-01-01 10:00+00'::timestamptz, 'SAME-DATE: the month starts on the date it was due');
select is((pg_temp.sub('21')).current_period_end, '2027-02-01 10:00+00'::timestamptz, 'paid up to 31 January');
select is((pg_temp.sub('21')).next_charge_at, '2027-02-01 10:00+00'::timestamptz, 'due again on 1 February');
select is((pg_temp.sub('21')).status::text, 'active', 'active again');
select is((select body from public.notifications where user_id = pg_temp.u('21') and title = 'Your payment arrived'), 'You''re paid up to 31 January.',
  'the notice follows by itself');
select is((select array[period_start, period_end] from public.invoices where user_id = pg_temp.u('21') and period_start is not null),
  array['2027-01-01 10:00+00', '2027-02-01 10:00+00']::timestamptz[], 'the receipt''s period follows by itself');
-- 3, 6 and 12 months at once, on the 4th: the same date, that many months on.
select is(pg_temp.pay('23', '96500000-0000-4000-8000-0000000000b3'), 'applied', '3 months applied');
select is((pg_temp.sub('23')).current_period_end, '2027-04-01 10:00+00'::timestamptz, '3 months: due again on 1 April');
select is(pg_temp.pay('24', '96500000-0000-4000-8000-0000000000b6'), 'applied', '6 months applied');
select is((pg_temp.sub('24')).current_period_end, '2027-07-01 10:00+00'::timestamptz, '6 months: due again on 1 July');
select is(pg_temp.pay('25', '96500000-0000-4000-8000-0000000000bc'), 'applied', '12 months applied');
select is((pg_temp.sub('25')).current_period_end, '2028-01-01 10:00+00'::timestamptz, '12 months: due again on 1 January 2028');
-- An owner records 32's cash payment by hand on the 4th: the same.
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('01'), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.admin_mark_membership_paid(pg_temp.s(), pg_temp.u('32'), 'CASH-sd-0032', null);
reset role;
select is((pg_temp.sub('32')).current_period_end, '2027-02-01 10:00+00'::timestamptz, 'recorded by hand on the 4th: due again on 1 February');
-- 27 pays on the 4th and is refunded in full: the month is taken back, never before now, as before.
select is(pg_temp.pay('27', null, 'wmt_sd_27'), 'applied', '27 paid');
select public.apply_payment_reversal('wmt_sd_27', 'refund', 500000, null);
select is((pg_temp.sub('27')).status::text || ' to ' || ((pg_temp.sub('27')).current_period_end = '2027-01-04 11:15+00')::text,
  'past_due to true', 'a full refund takes the month back: due from now, as before');

-- 5 January: 35 pays during the free days: the month starts when they end, as before.
select pg_temp.at('2027-01-05 09:00+00');
select is(pg_temp.pay('35'), 'applied', '35 paid in the free days');
select is((pg_temp.sub('35')).current_period_start, '2027-01-10 22:00+00'::timestamptz, 'paid in the free days: the month starts when they end');
select is((pg_temp.sub('35')).current_period_end, '2027-02-10 22:00+00'::timestamptz, 'and runs a month from there');

-- 6 January, 10:59pm: the last minute of the days to pay still keeps the date.
select pg_temp.at('2027-01-06 21:59+00');
select is(pg_temp.pay('34'), 'applied', '34 paid at 10:59pm on the 6th');
select is((pg_temp.sub('34')).current_period_end, '2027-02-01 10:00+00'::timestamptz, 'the last minute: due again on 1 February');

-- After the last day, less than a whole month late (Muheez, 28 Dec): 29 pays at 12:56 on the 8th, once ticking has paused: the date stays.
select pg_temp.at('2027-01-06 22:10+00');
select private.block_lapsed_memberships();
select pg_temp.at('2027-01-08 11:56+00');
select is(pg_temp.pay('29'), 'applied', '29 paid after the last day');
select is((pg_temp.sub('29')).current_period_start, '2027-01-01 10:00+00'::timestamptz, 'paid after the last day: the month still starts on its date');
select is((pg_temp.sub('29')).current_period_end, '2027-02-01 10:00+00'::timestamptz, 'paid after the last day: paid to 31 January, due again 1 February');

-- 13 January: 28's free days ended on the 10th; their first month starts the day they pay (the Terms).
select pg_temp.at('2027-01-10 22:10+00');
select private.trial_payments();
select pg_temp.at('2027-01-13 11:00+00');
select is(pg_temp.pay('28'), 'applied', '28 paid their first month');
select is((pg_temp.sub('28')).current_period_start, '2027-01-13 11:00+00'::timestamptz, 'a first month starts the day they pay');

-- 20 January: 22 pays early: the new month follows the paid one.
select pg_temp.at('2027-01-20 09:00+00');
select is(pg_temp.pay('22'), 'applied', '22 paid early');
select is((pg_temp.sub('22')).current_period_end, '2027-03-01 10:00+00'::timestamptz, 'paid early: due again on 1 March');

-- The end of a month: 30 is due at 11pm on the 31st of January, pays late in February and March, then early: the 31st comes back.
select pg_temp.at('2027-01-31 22:10+00');
select private.renewal_missed(id, 'no reusable card: renew link sent') from pg_temp.sub('30');
select pg_temp.at('2027-02-02 11:00+00');
select pg_temp.pay('30');
select is((pg_temp.sub('30')).current_period_end, '2027-02-28 22:00+00'::timestamptz, 'due on the 31st: then the 28th of February');
select pg_temp.at('2027-02-28 22:10+00');
select private.renewal_missed(id, 'no reusable card: renew link sent') from pg_temp.sub('30');
select pg_temp.at('2027-03-02 11:00+00');
select pg_temp.pay('30');
select is((pg_temp.sub('30')).current_period_end, '2027-03-31 22:00+00'::timestamptz, 'then back to the 31st of March');
select pg_temp.at('2027-03-25 11:00+00');
select pg_temp.pay('30');
select is((pg_temp.sub('30')).current_period_end, '2027-04-30 22:00+00'::timestamptz, 'paid early: the 30th of April');
select pg_temp.at('2027-04-25 11:00+00');
select pg_temp.pay('30');
select is((pg_temp.sub('30')).current_period_end, '2027-05-31 22:00+00'::timestamptz, 'and the 31st of May');
-- 31's date was moved on by three days since it counted from the 31st: it counts from where it moved.
select pg_temp.at('2027-02-25 11:00+00');
select pg_temp.pay('31');
select is((pg_temp.sub('31')).current_period_end, '2027-04-03 22:00+00'::timestamptz, 'a date moved by days: a month from where it is');

-- Midnight in Lagos is 11pm the day before in the database's clock: due at 00:00 on 1 January and paid early each month
-- to April, every due date still reads the 1st in Lagos (it would drift to the 28th after February without the anchor).
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
values (pg_temp.s(), pg_temp.u('36'), '96500000-0000-4000-8000-0000000000b1', 'active', '2026-11-30 23:00+00', '2026-12-31 23:00+00', '2026-12-31 23:00+00');
create function pg_temp.lagos_due(p text) returns text language sql as $$
  select to_char((pg_temp.sub(p)).current_period_end at time zone 'Africa/Lagos', 'DD Mon HH24:MI') $$;
select pg_temp.at('2026-12-28 09:00+00'); select pg_temp.pay('36');
select is(pg_temp.lagos_due('36'), '01 Feb 00:00', 'midnight Lagos: due 1 February');
select pg_temp.at('2027-01-28 09:00+00'); select pg_temp.pay('36');
select is(pg_temp.lagos_due('36'), '01 Mar 00:00', 'midnight Lagos: due 1 March, after February');
select pg_temp.at('2027-02-25 09:00+00'); select pg_temp.pay('36');
select is(pg_temp.lagos_due('36'), '01 Apr 00:00', 'midnight Lagos: due 1 April');
select pg_temp.at('2027-03-28 09:00+00'); select pg_temp.pay('36');
select is(pg_temp.lagos_due('36'), '01 May 00:00', 'midnight Lagos: due 1 May');

-- A whole period late (Muheez, 28 Dec): paid at or after the moment the month they'd be paying for would have ended, a new
-- month starts the day they pay. The edge is that moment itself in Lagos time: one second before keeps the date; on it doesn't.
-- 40/41: due on the 31st (00:00 on 31 January, Lagos), so that month ends at 00:00 on 28 February.
-- 42/43: due on 28 February (00:00 Lagos), so it ends at 00:00 on 28 March.
-- 44/45: a 3-month plan due 1 January (00:00 Lagos): "a whole month" is still one month, to 00:00 on 1 February.
-- 46/47: a 12-month plan, the same.
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
select pg_temp.s(), pg_temp.u(x), case when x in ('44','45') then '96500000-0000-4000-8000-0000000000b3' when x in ('46','47') then '96500000-0000-4000-8000-0000000000bc'
                                      else '96500000-0000-4000-8000-0000000000b1' end::uuid, 'blocked',
       e - interval '1 month', e, e
  from (values ('40', '2027-01-30 23:00+00'::timestamptz), ('41', '2027-01-30 23:00+00'), ('42', '2027-02-27 23:00+00'), ('43', '2027-02-27 23:00+00'),
               ('44', '2026-12-31 23:00+00'), ('45', '2026-12-31 23:00+00'), ('46', '2026-12-31 23:00+00'), ('47', '2026-12-31 23:00+00'),
               ('48', '2027-01-30 23:00+00')) v (x, e);
select pg_temp.at('2027-02-27 22:59:59+00'); select pg_temp.pay('40');
select is((pg_temp.sub('40')).current_period_start, '2027-01-30 23:00+00'::timestamptz, 'due on the 31st, paid a second before 28 February: the date stays');
select is((pg_temp.sub('40')).current_period_end, '2027-02-27 23:00+00'::timestamptz, 'the month it pays for ends on 28 February, the next date');
select pg_temp.at('2027-02-27 23:00+00'); select pg_temp.pay('41');
select is((pg_temp.sub('41')).current_period_start, '2027-02-27 23:00+00'::timestamptz, 'paid on the moment the month would have ended: a new month from then');
select is((pg_temp.sub('41')).current_period_end, '2027-03-27 23:00+00'::timestamptz, 'to 28 March, its new date');
select is((pg_temp.sub('41')).same_date_from, '2027-02-27 23:00+00'::timestamptz, 'and that day is where their dates count from');
select pg_temp.at('2027-03-27 22:59:59+00'); select pg_temp.pay('42');
select is((pg_temp.sub('42')).current_period_start, '2027-02-27 23:00+00'::timestamptz, 'due 28 February, paid a second before 28 March: the date stays');
select pg_temp.at('2027-03-27 23:00+00'); select pg_temp.pay('43');
select is((pg_temp.sub('43')).current_period_start, '2027-03-27 23:00+00'::timestamptz, 'paid on 28 March itself: a new month from then');
select pg_temp.at('2027-01-31 22:59:59+00'); select pg_temp.pay('44', '96500000-0000-4000-8000-0000000000b3');
select is((pg_temp.sub('44')).current_period_start, '2026-12-31 23:00+00'::timestamptz, '3 months, paid a second before 1 February: the date stays');
select is((pg_temp.sub('44')).current_period_end, '2027-03-31 23:00+00'::timestamptz, 'three months on from 1 January: 1 April');
select pg_temp.at('2027-01-31 23:00+00'); select pg_temp.pay('45', '96500000-0000-4000-8000-0000000000b3');
select is((pg_temp.sub('45')).current_period_start, '2027-01-31 23:00+00'::timestamptz, '3 months, paid on 1 February itself: one month is a whole period here too');
select is((pg_temp.sub('45')).current_period_end, '2027-04-30 23:00+00'::timestamptz, 'and three months from then: 1 May');
select pg_temp.at('2027-01-31 22:59:59+00'); select pg_temp.pay('46', '96500000-0000-4000-8000-0000000000bc');
select is((pg_temp.sub('46')).current_period_end, '2027-12-31 23:00+00'::timestamptz, '12 months, a second before: due again 1 January 2028');
select pg_temp.at('2027-01-31 23:00+00'); select pg_temp.pay('47', '96500000-0000-4000-8000-0000000000bc');
select is((pg_temp.sub('47')).current_period_start, '2027-01-31 23:00+00'::timestamptz, '12 months, on the moment: a new year from 1 February');
-- An owner recording a payment by hand follows the same edge.
select pg_temp.at('2027-02-27 23:00+00');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('01'), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.admin_mark_membership_paid(pg_temp.s(), pg_temp.u('48'), 'CASH-sd-0048', null);
reset role;
select is((pg_temp.sub('48')).current_period_start, '2027-02-27 23:00+00'::timestamptz, 'recorded by hand on the moment: a new month from then, the same rule');

-- Dates already given don't move: 33 made no payment and is as it was.
select is(array[(pg_temp.sub('33')).current_period_end, (pg_temp.sub('33')).same_date_from],
  array['2027-01-01 10:00+00', null]::timestamptz[], 'nobody''s date changes without a payment');

select * from finish();
rollback;
