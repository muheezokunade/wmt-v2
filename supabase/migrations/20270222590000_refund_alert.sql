-- REFUND-ALERT: a payment that has to be refunded by hand only showed on the Payments page, so nobody knew until they looked. Now the
-- owner and admins are each told once, with a link there. No name and no amount: a notice can show on a locked phone.
-- When the first of the two was marked paid by hand, it's most likely the same money twice, so the words say to look first.
create function private.refund_alert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_check boolean := new.action = 'payment.duplicate' and exists (
    select 1 from public.payments p where p.space_id = new.space_id and p.reference = new.details ->> 'other_reference' and p.recorded_manually);
begin
  perform private.queue_notification(new.space_id, m.user_id, 'system',
    case when v_check then 'A payment to check' else 'A payment to refund' end,
    case when v_check then 'It may be the same money counted twice. Look in Payments before refunding.'
         when new.action = 'payment.duplicate' then 'Someone paid twice. Payments has the steps.'
         else 'Someone paid after cancelling. Payments has the steps.' end,
    '/admin/payments', 'refund-alert:' || new.target_id)
    from public.memberships m
   where m.space_id = new.space_id and m.role in ('owner', 'admin') and m.status = 'active';
  return null;
exception when others then
  -- This runs inside the payment itself, and a notice must never undo one. The code only: no words that could carry a name.
  raise warning 'REFUND-ALERT: no notice for payment %: %', new.target_id, sqlstate;
  return null;
end;
$$;
revoke all on function private.refund_alert() from public, anon, authenticated;
-- It waits 2 seconds at most for its table, then lets what's behind it through and tries again, for up to 60 seconds.
do $$
declare
  v_stop constant timestamptz := clock_timestamp() + interval '60 seconds';
begin
  perform set_config('lock_timeout', '2s', true);
  loop
    begin
      lock table public.audit_log in share row exclusive mode;
      exit;
    exception when lock_not_available then
      if clock_timestamp() > v_stop then raise; end if;
      perform pg_sleep(0.5);
    end;
  end loop;
end $$;
create trigger refund_alert after insert on public.audit_log for each row
  when (new.action in ('payment.duplicate', 'payment.after_cancel') and new.space_id is not null) execute function private.refund_alert();
