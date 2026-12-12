-- Dec-58, 3: on 1 Jan, the beta families' old-app payments come across again. Between the beta
-- move (20 Dec) and 1 Jan they kept paying in the old app (C-07: no payments in the beta), so a
-- payment made there after their move isn't in v2. migration.rerun_beta_payments(moved_before):
-- for every member moved before that date (the beta), adds each confirmed old-app payment not yet
-- in v2 (once: reference legacy-<id>, as run_records does) and moves their paid-until on to the end
-- of the latest paid month when that is later. A past-due or blocked membership paid that way is
-- active again. Nothing else of theirs is re-run. Audited; safe to run twice.
create function migration.rerun_beta_payments(p_moved_before date)
returns jsonb
language plpgsql
set search_path = ''
as $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_now timestamptz := private.rules_now();
  v_plan public.member_plans;
  m record;
  r record;
  s public.subscriptions;
  v_invoice uuid;
  v_latest date;
  v_end timestamptz;
  v_members integer := 0;
  v_payments integer := 0;
  v_extended integer := 0;
  v_started integer := 0;
begin
  if v_space is null then raise exception 'no WMT space'; end if;
  if p_moved_before is null then raise exception 'give the date the beta members were moved before'; end if;
  select * into v_plan from public.member_plans where space_id = v_space and active order by created_at limit 1;

  for m in select im.old_id::uuid as old_id, im.new_id as uid
             from migration.id_map im
            where im.old_table = 'users'
              and im.moved_at < (p_moved_before::timestamp at time zone 'Africa/Lagos')
            order by im.old_id loop
    v_members := v_members + 1;

    for r in select * from migration.old_membership_payments
              where user_id = m.old_id and confirmed and confirmed_at is not null order by month_start loop
      continue when exists (select 1 from public.payments where reference = 'legacy-' || r.id);
      insert into public.invoices (space_id, user_id, kind, amount_kobo, currency, status, period_start, period_end, due_at, paid_at)
      values (v_space, m.uid, 'membership', case when r.amount >= 100000 then r.amount else r.amount * 100 end, 'NGN', 'paid',
              r.month_start, (r.month_start + interval '1 month'), r.month_start, r.confirmed_at)
      returning id into v_invoice;
      insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, currency, kind, status, channel,
                                   paid_at, verified_at, gateway_response)
      values (v_space, m.uid, v_invoice, 'legacy-' || r.id, case when r.amount >= 100000 then r.amount else r.amount * 100 end, 'NGN',
              'membership', 'success', 'other', r.confirmed_at, r.confirmed_at, 'Moved from the old app (confirmed by an admin)');
      v_payments := v_payments + 1;
    end loop;

    select max(month_start) into v_latest from migration.old_membership_payments
     where user_id = m.old_id and confirmed and confirmed_at is not null;
    continue when v_latest is null or v_plan.id is null;
    v_end := (v_latest + interval '1 month')::timestamptz;
    continue when v_end <= v_now;

    select * into s from public.subscriptions
     where space_id = v_space and user_id = m.uid and status not in ('cancelled', 'ended')
     order by created_at desc limit 1 for update;
    if s.id is null then
      insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at)
      values (v_space, m.uid, v_plan.id, 'active', v_latest, v_end, v_end);
      v_started := v_started + 1;
    elsif s.current_period_end is null or s.current_period_end < v_end then
      update public.subscriptions
         set status = case when status in ('past_due', 'blocked') then 'active' else status end,
             current_period_start = v_latest, current_period_end = v_end, next_charge_at = v_end,
             failed_attempts = 0, grace_ends_at = null
       where id = s.id;
      insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
      values (v_space, null, 'subscription.paid_in_old_app', 'subscriptions', s.id,
              jsonb_build_object('paid_until', v_end, 'was', s.current_period_end));
      v_extended := v_extended + 1;
    end if;
  end loop;

  return jsonb_build_object('beta_members', v_members, 'payments_added', v_payments,
                            'paid_until_moved_on', v_extended, 'memberships_started', v_started);
end;
$$;
revoke execute on function migration.rerun_beta_payments(date) from public, anon, authenticated;
