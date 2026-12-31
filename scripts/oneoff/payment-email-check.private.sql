-- PAYMENT-EMAIL, read only: is it on, from when, and how many emails are in each state. Counts and plain codes only.
--   unsure: the mail service gave no answer. It may have gone, so it's never sent again.
--   skipped: none was due (no_time: a second checkout or after cancelling; refunded; leaving; away; no_fee; not_current; no_address).
-- PRIVATE: these say how many people paid, and the run logs are public, so go-live encrypts the output.
select public.feature_enabled('payment_email', (select id from public.spaces where slug = 'wmt')) as payment_email_on,
       send_from at time zone 'Africa/Lagos' as from_lagos_time, hold_until at time zone 'Africa/Lagos' as resting_until_lagos_time
  from private.payment_email_state;
select status, note, count(*) as emails, max(tries) as most_tries from private.payment_emails group by 1, 2 order by 1, 2;
