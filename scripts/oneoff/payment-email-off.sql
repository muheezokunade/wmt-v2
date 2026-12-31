-- PAYMENT-EMAIL: turns off the email after a membership payment (`payment_email`), with a line in the audit log. It works
-- from the next minute; at most 2 already handed over still go. Payments aren't affected. Whatever is waiting stays, and goes if it's
-- switched on again: to leave those out for good, move private.payment_email_state.send_from on and mark the waiting rows 'skipped'.
-- A second run changes nothing. Prints counts only.
begin;
do $$
begin
  update public.platform_flags set enabled = false, reason = 'Off again: a message after each membership payment', updated_at = now()
   where key = 'payment_email' and enabled;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, details)
    values ((select id from public.spaces where slug = 'wmt'), null, 'platform_flag.set', 'platform_flags',
            jsonb_build_object('key', 'payment_email', 'from', true, 'to', false, 'by', 'one-off'));
  end if;
end $$;
commit;
select public.feature_enabled('payment_email', (select id from public.spaces where slug = 'wmt')) as payment_email_on, status, count(*) as emails
  from (select status from private.payment_emails union all select 'waiting' where false) e group by status order by status;
