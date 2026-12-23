-- LAUNCH-EVENING: a member's receipt says "Paid twice" only when Paystack took the money twice.
--
-- The owner marks a transfer paid by hand, then the same transfer arrives through Paystack. That second record gives no
-- month and is flagged for the admins (F18-12), which is right: they look at it. But the member most likely paid once,
-- so their own receipt doesn't say otherwise. Nothing else changes, and no row is changed.
create or replace function public.my_double_payments(p_space uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select p.id from public.payments p
   where p.space_id = p_space and p.user_id = private.current_user_id() and p.status = 'success'
     and exists (select 1 from public.audit_log a where a.target_id = p.id and a.action = 'payment.duplicate'
                    and not exists (select 1 from public.payments o where o.reference = a.details ->> 'other_reference' and o.recorded_manually))
     and not exists (select 1 from public.audit_log a where a.target_id = p.id and a.action = 'payment.duplicate_kept')
$$;
