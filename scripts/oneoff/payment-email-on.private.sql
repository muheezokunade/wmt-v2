-- PAYMENT-EMAIL: turns on the email after a membership payment (`payment_email`), with a line in the audit log.
-- On production it needs Muheez's explicit yes. Before it, in this order (docs/engineering/payment-email.md): the update is in; the two
-- pictures are live with the app; the notify Worker is deployed with PAYMENT_EMAIL_SEND "true", Brevo's key and an address to send from.
-- From the next minute, every membership paid since send_from (31 December 2026, midnight in Lagos) that had no email gets one, oldest
-- first, 2 a minute and at most the day's limit. It prints how many that is. A second run changes nothing. Off again: payment-email-off.sql.
-- PRIVATE: that number says how many people paid, and the run logs are public, so go-live encrypts the output.
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
begin
  if v_space is null then raise exception 'PAYMENT_EMAIL: the WMT Space was not found'; end if;
  if not exists (select 1 from public.platform_flags where key = 'payment_email') then
    raise exception 'PAYMENT_EMAIL: the switch is missing: its database update is not live yet';
  end if;
  update public.platform_flags set enabled = true, reason = 'On: a message after each membership payment (Muheez)', updated_at = now()
   where key = 'payment_email' and not enabled;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, details)
    values (v_space, null, 'platform_flag.set', 'platform_flags',
            jsonb_build_object('key', 'payment_email', 'from', false, 'to', true, 'reason', 'Muheez', 'by', 'one-off'));
  end if;
  if not public.feature_enabled('payment_email', v_space) then
    raise exception 'PAYMENT_EMAIL: still off for WMT: its own switch (feature_flags) says off';
  end if;
end $$;
commit;
select public.feature_enabled('payment_email', (select id from public.spaces where slug = 'wmt')) as payment_email_on,
       (select send_from from private.payment_email_state) at time zone 'Africa/Lagos' as from_lagos_time,
       (select count(*) from public.payments p
         where p.kind = 'membership' and p.status = 'success' and p.user_id is not null and (p.recorded_manually or p.reference not like 'legacy-%')
           and coalesce(p.paid_at, p.verified_at) >= (select send_from from private.payment_email_state)
           and not exists (select 1 from private.payment_emails x where x.payment_id = p.id)) as paid_with_no_email_yet;
