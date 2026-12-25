-- public.admin_payment_overview(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270202130000_admin_payments.sql
--   20270221245000_f18_11_payment_after_cancel.sql
--   20270221410000_f18_12_duplicate_checkout.sql
--   20270222800000_owner_only.sql

CREATE OR REPLACE FUNCTION public.admin_payment_overview(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_members jsonb; v_payments jsonb; v_exits jsonb;
begin
  perform private.require_owner(p_space); /* OWNER-ONLY */
  select coalesce(jsonb_agg(jsonb_build_object('id', m.user_id, 'name', coalesce(nullif(p.first_name, ''), 'Member'),
    'membership', m.status, 'subscription', s.status, 'paid_until', s.current_period_end, 'next_payment', s.next_charge_at)
    order by p.first_name, m.user_id), '[]') into v_members
  from public.memberships m join public.profiles p on p.id = m.user_id
  left join lateral (
    select ss.status, ss.current_period_end, ss.next_charge_at from public.subscriptions ss
    where ss.space_id = m.space_id and ss.user_id = m.user_id
    order by (ss.status not in ('ended', 'cancelled')) desc, ss.created_at desc limit 1
  ) s on true where m.space_id = p_space;

  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'user', p.user_id, 'reference', p.reference,
    'amount', p.amount_kobo, 'currency', p.currency, 'kind', p.kind, 'status', p.status,
    'recorded_at', coalesce(p.paid_at, p.created_at), 'manual', p.recorded_manually,
    'refundable', p.paystack_id is not null and not p.recorded_manually and p.kind = 'membership' and p.status = 'success'
      and not exists (select from public.refunds f where f.payment_id = p.id and f.status = 'processed'),
    'refund', case when r.status = 'pending' and r.provider_status is null then 'reserved'
                   else coalesce(r.provider_status, r.status) end,
    'dispute', d.details->>'status',
    -- F18-11: paid after she cancelled; refund it by hand.
    'after_cancel', exists (select from public.audit_log a where a.space_id = p_space and a.target_id = p.id and a.action = 'payment.after_cancel'),
    -- F18-12: the second of two checkouts open at once; it gave no month. Refund it by hand.
    'duplicate', exists (select from public.audit_log a where a.space_id = p_space and a.target_id = p.id and a.action = 'payment.duplicate')
                 and private.gave_no_month(p.id),
    'possible_duplicate', exists (
      select from public.audit_log a where a.space_id = p_space and a.target_id = p.id and a.action = 'payment.possible_double'
    )) order by coalesce(p.paid_at, p.created_at) desc, p.id), '[]') into v_payments
  from public.payments p
  left join lateral (
    select fr.status, fr.provider_status from public.refunds fr
    where fr.space_id = p_space and fr.payment_id = p.id order by fr.created_at desc limit 1
  ) r on true
  left join lateral (
    select a.details from public.audit_log a
    where a.space_id = p_space and a.target_id = p.id and a.action = 'payment.dispute'
    order by a.created_at desc limit 1
  ) d on true where p.space_id = p_space;

  select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'user', e.user_id, 'amount', e.amount_kobo,
    'days', e.days_remaining, 'voice_notes', e.voice_notes, 'settled_at', e.settled_at,
    'settlement', a.details->>'settlement') order by e.cancelled_at desc), '[]') into v_exits
  from public.membership_exits e left join lateral (
    select l.details from public.audit_log l where l.space_id = e.space_id and l.target_id = e.id
      and l.action = 'membership.exit_fee_settled' order by l.created_at desc limit 1
  ) a on true where e.space_id = p_space;

  return jsonb_build_object('members', v_members, 'payments', v_payments, 'exits', v_exits);
end $function$;
