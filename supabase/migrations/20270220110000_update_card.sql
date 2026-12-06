-- PAY-06 part 2 (Dec-54, Muheez 6 Dec): Change card. "A small Paystack charge saves the new card, then it
-- becomes the default." The member starts a ₦50 card-only payment (reference wmt_c…); when Paystack's
-- verified answer is applied (apply_payment_success already saves a reusable card as the default), the
-- member's membership renews on that card from then on. Nothing else about the membership changes.
create function public.begin_card_update(p_space uuid, p_user uuid, p_email text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

-- Once a card-change payment succeeds, renewals use the card it saved.
create function private.card_update_applied()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_method uuid;
begin
  select m.id into v_method
    from public.payment_methods m join public.billing_customers c on c.id = m.customer_id
   where c.space_id = new.space_id and c.user_id = new.user_id and m.is_default and m.disabled_at is null
   order by m.created_at desc limit 1;
  if v_method is null then return null; end if;
  update public.subscriptions set payment_method_id = v_method, updated_at = now()
   where space_id = new.space_id and user_id = new.user_id and status in ('trialing', 'active', 'past_due', 'blocked');
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (new.space_id, new.user_id, 'card.updated', 'payments', new.id, jsonb_build_object('payment_method', v_method));
  return null;
end;
$$;
create trigger payments_card_update after update of status on public.payments
  for each row when (new.status = 'success' and old.status <> 'success' and new.reference like 'wmt\_c%')
  execute function private.card_update_applied();

revoke execute on function public.begin_card_update(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.begin_card_update(uuid, uuid, text) to service_role;
revoke execute on function private.card_update_applied() from public, anon, authenticated;
