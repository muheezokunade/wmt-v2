-- public.cancel_membership(p_space uuid, p_expected_kobo bigint)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270131090000_cancel_membership.sql
--   20270221245000_f18_11_payment_after_cancel.sql

CREATE OR REPLACE FUNCTION public.cancel_membership(p_space uuid, p_expected_kobo bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
  q jsonb;
  v_sub uuid;
  v_exit uuid;
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtext('cancel_membership'), hashtext(v_user::text || p_space::text));
  -- F18-11: one at a time with her payments. Lock her live subscription (a payment being applied
  -- holds it), then refuse while a membership payment is in progress: the quote below is then
  -- always today's, and no payment can land on a membership she has just cancelled.
  perform 1 from public.subscriptions where space_id = p_space and user_id = v_user and status not in ('cancelled', 'ended') for update;
  if exists (select 1 from public.payments x
              where x.space_id = p_space and x.user_id = v_user and x.kind = 'membership' and x.status = 'pending'
                and x.created_at > private.rules_now() - case when x.reference like 'wmt\_r%' then interval '1 day' else interval '1 hour' end) then
    raise exception 'payment_in_progress' using errcode = 'P0001';
  end if;
  q := private.exit_quote(p_space, v_user);
  if q is null then raise exception 'nothing_to_cancel' using errcode = 'P0001'; end if;
  -- An unpaid renewal is paid or settled with an admin first; there is no period left to run.
  if q ->> 'status' in ('past_due', 'blocked', 'paused') then raise exception 'not_cancellable' using errcode = 'P0001'; end if;
  if (q ->> 'amount_kobo')::bigint <> p_expected_kobo then raise exception 'quote_changed' using errcode = 'P0001'; end if;
  v_sub := (q ->> 'subscription_id')::uuid;

  update public.subscriptions
     set status = 'cancelled', cancel_at_period_end = true, cancelled_at = private.rules_now(), next_charge_at = null
   where id = v_sub;
  insert into public.membership_exits (space_id, user_id, subscription_id, cancelled_at, access_until, in_trial,
                                       days_remaining, amount_kobo, voice_notes)
  values (p_space, v_user, v_sub, private.rules_now(), (q ->> 'access_until')::timestamptz, (q ->> 'in_trial')::boolean,
          (q ->> 'days_remaining')::integer, (q ->> 'amount_kobo')::bigint, (q ->> 'voice_notes')::integer)
  returning id into v_exit;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, v_user, 'subscription.cancelled', 'subscriptions', v_sub,
          q - 'subscription_id' - 'status' || jsonb_build_object('exit_id', v_exit));
  return q - 'subscription_id' || jsonb_build_object('exit_id', v_exit);
end;
$function$;
