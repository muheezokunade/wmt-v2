-- public.set_fee_free(p_space uuid, p_user uuid, p_on boolean, p_reason text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222930000_no_fee.sql

CREATE OR REPLACE FUNCTION public.set_fee_free(p_space uuid, p_user uuid, p_on boolean, p_reason text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_actor uuid := private.current_user_id();
  v_role public.space_role;
  v_plan public.member_plans;
  v_today date;
begin
  -- The owner's alone, after the second step (has_role asks for it), like 800000's other owner-only rights.
  if not private.has_role(p_space, '{owner}') then raise exception 'owner_required' using errcode = '42501'; end if;
  -- One at a time with a checkout or a renewal for this member: A-05's lock first, as the checkout takes it, then the rows.
  perform pg_advisory_xact_lock(hashtextextended('a05_checkout:' || p_space::text || ':' || p_user::text, 0));
  select role into v_role from public.memberships where space_id = p_space and user_id = p_user and status = 'active' for update;
  if not found then raise exception 'not_a_member' using errcode = 'P0001'; end if;
  if v_role in ('owner', 'admin') then raise exception 'staff' using errcode = 'P0001'; end if;
  perform 1 from public.subscriptions where space_id = p_space and user_id = p_user for update;
  -- Never under a payment on its way: a card renewal (a day to confirm) or one she started herself (an hour).
  if exists (select 1 from public.payments x
              where x.space_id = p_space and x.user_id = p_user and x.kind = 'membership' and x.status = 'pending'
                and x.reference like 'wmt\_r%' and x.created_at > private.rules_now() - interval '1 day') then
    raise exception 'renewal_pending' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.payments x
              where x.space_id = p_space and x.user_id = p_user and x.kind = 'membership' and x.status = 'pending'
                and x.reference not like 'wmt\_r%' and x.created_at > private.rules_now() - interval '1 hour') then
    raise exception 'payment_pending' using errcode = 'P0001';
  end if;

  if p_on then
    if exists (select 1 from private.fee_free where space_id = p_space and user_id = p_user) then return; end if;
    if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_needed' using errcode = '22023'; end if;
    insert into private.fee_free (space_id, user_id, since, reason, set_by)
    values (p_space, p_user, private.rules_now(), left(btrim(p_reason), 200), v_actor);
    perform private.end_membership_fee(p_space, p_user, v_actor);
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, v_actor, 'membership.no_fee_set', 'memberships', p_user, '{}'::jsonb);
  else
    if not exists (select 1 from private.fee_free where space_id = p_space and user_id = p_user) then return; end if;
    delete from private.fee_free where space_id = p_space and user_id = p_user;
    -- The fee starts today: due today, the usual 5 days to pay, nothing owed for the free time and no new trial.
    select * into v_plan from public.member_plans where space_id = p_space and active order by created_at limit 1;
    if v_plan.id is not null and v_plan.amount_kobo > 0 then
      v_today := private.member_date(p_space, p_user);
      insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_end, grace_ends_at)
      values (p_space, p_user, v_plan.id, 'past_due', private.rules_now(), private.lock_at(p_space, p_user, v_today + 5));
      perform private.queue_notification_by_day(p_space, p_user, 'system', 'Your membership is due',
        'Pay ' || private.money_text(v_plan.amount_kobo, v_plan.currency) || ' from Membership within 5 days to keep ticking.',
        '/you/membership', 'no-fee-ended:' || p_user || ':' || v_today, true);
    end if;
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (p_space, v_actor, 'membership.no_fee_ended', 'memberships', p_user, '{}'::jsonb);
  end if;
end;
$function$;
