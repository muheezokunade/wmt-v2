-- PAYMENTS-CHECK (#334, 22 Dec): two gaps in who claim_renewals charges, found while proving the 1 February renewals.
--
-- 1. A renewal and a checkout started in the same instant. begin_membership_payment queues on the A-05 lock and then
--    looks for a renewal being charged, and claim_renewals skips someone with an open checkout. But the renewal never
--    took that lock, so when both ran at once neither saw the other: her card was charged and the checkout could be paid
--    as well. The renewal now takes the same lock without waiting. If a checkout is opening, she's left for the next run
--    (five minutes later), and it looks again for an open payment once it has the lock.
-- 2. Someone who isn't an active member of the group any more (removed or left) kept a live subscription, and their saved
--    card was charged on the renewal date. begin_membership_payment already refuses to take money from them; the renewal
--    now does too, and its reminders ("N5,000 from your card") stop with it. The queue's age (AP-08) leaves them out
--    the same way, or it would grow for ever.
--
-- The functions are patched where they stand, because DEACTIVATE (20270222090000) patches claim_renewals too and either
-- may be applied first. If the text has changed, this stops.
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text, p_times integer default 1) returns void language plpgsql as $$
declare def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) / length(p_old) <> p_times then
    raise exception 'PAYMENTS-CHECK: % has changed; update this migration', p_fn;
  end if;
  execute replace(def, p_old, p_new);
end $$;

select pg_temp.patch('public.claim_renewals(integer)',
  'where s.status in (''active'', ''past_due'') and not s.cancel_at_period_end',
  'where s.status in (''active'', ''past_due'') and not s.cancel_at_period_end
       -- PAYMENTS-CHECK: only someone who is in the group.
       and exists (select 1 from public.memberships am where am.space_id = s.space_id and am.user_id = s.user_id and am.status = ''active'')');
select pg_temp.patch('public.claim_renewals(integer)',
  'for update of s skip locked
  loop
',
  'for update of s skip locked
  loop
    -- PAYMENTS-CHECK: a checkout opening right now holds this lock (A-05); one that has just opened shows up here.
    continue when not pg_try_advisory_xact_lock(hashtextextended(''a05_checkout:'' || r.space_id::text || '':'' || r.user_id::text, 0));
    continue when exists (select 1 from public.payments x
                           where x.space_id = r.space_id and x.user_id = r.user_id and x.kind = ''membership'' and x.status = ''pending''
                             and x.created_at > private.rules_now() - case when x.reference like ''wmt\_r%'' then interval ''1 day'' else interval ''1 hour'' end);
');
select pg_temp.patch('public.payment_queue_age(text)',
  'where s.status in (''active'', ''past_due'') and not s.cancel_at_period_end',
  'where s.status in (''active'', ''past_due'') and not s.cancel_at_period_end
       and exists (select 1 from public.memberships am where am.space_id = s.space_id and am.user_id = s.user_id and am.status = ''active'')');
-- Both reminders: the day before, and a week before a longer plan.
select pg_temp.patch('private.renewal_reminders()',
  'where s.status = ''active'' and not s.cancel_at_period_end and s.next_charge_at is not null',
  'where s.status = ''active'' and not s.cancel_at_period_end and s.next_charge_at is not null
              and exists (select 1 from public.memberships am where am.space_id = s.space_id and am.user_id = s.user_id and am.status = ''active'')', 2);
