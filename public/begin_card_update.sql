-- public.begin_card_update(p_space uuid, p_user uuid, p_email text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270220110000_update_card.sql

CREATE OR REPLACE FUNCTION public.begin_card_update(p_space uuid, p_user uuid, p_email text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_payment uuid;
  v_reference text := 'wmt_c' || replace(gen_random_uuid()::text, '-', '');
  v_amount bigint := 5000;   -- ₦50, the smallest charge Paystack takes on a card
begin
  if p_user is null or not exists (select 1 from public.memberships
                                     where space_id = p_space and user_id = p_user and status = 'active') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if not exists (select 1 from public.subscriptions where space_id = p_space and user_id = p_user
                  and status in ('trialing', 'active', 'past_due', 'blocked')) then
    raise exception 'no_membership' using errcode = 'P0001';
  end if;
  if coalesce(btrim(p_email), '') = '' then raise exception 'no_email' using errcode = '22023'; end if;

  insert into public.billing_customers as c (space_id, user_id, email)
  values (p_space, p_user, btrim(p_email))
  on conflict (space_id, user_id) do update set email = excluded.email;

  insert into public.payments (space_id, user_id, reference, amount_kobo, currency, kind, status)
  values (p_space, p_user, v_reference, v_amount, 'NGN', 'other', 'pending')
  returning id into v_payment;
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (p_space, p_user, 'card.update_started', 'payments', v_payment, jsonb_build_object('reference', v_reference));
  return jsonb_build_object('payment_id', v_payment, 'reference', v_reference, 'amount_kobo', v_amount, 'currency', 'NGN');
end;
$function$;
