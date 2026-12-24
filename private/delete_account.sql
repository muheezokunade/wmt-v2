-- private.delete_account(p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20261208090000_you_account.sql
--   20270222250000_delete_sign_ups.sql

CREATE OR REPLACE FUNCTION private.delete_account(p_user uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if not exists (select 1 from public.profiles where id = p_user and deletion_requested_at is not null) then
    return false;
  end if;
  if exists (select 1 from public.files where owner_id = p_user) then
    raise exception 'files_still_in_r2';
  end if;
  -- DEC-32: a live membership ends; the payment records stay, without the person (the foreign
  -- keys set user_id to null). Raw Paystack webhooks about them lose the email and card details.
  update public.subscriptions set status = 'ended', ended_at = coalesce(ended_at, now()), cancel_at_period_end = false
   where user_id = p_user and status not in ('cancelled', 'ended');
  -- Saved cards and the billing email go now, unlinked first: left to the cascade, a membership
  -- row would be re-checked while it still pointed at a card being deleted.
  update public.subscriptions set payment_method_id = null where user_id = p_user and payment_method_id is not null;
  update public.payments set payment_method_id = null where user_id = p_user and payment_method_id is not null;
  update public.webhook_events w
     set payload = jsonb_build_object('event', w.event, 'scrubbed', true,
                                      'reference', w.payload #>> '{data,reference}',
                                      'amount', w.payload #> '{data,amount}', 'status', w.payload #>> '{data,status}')
   where w.payload #>> '{data,reference}' in (select reference from public.payments where user_id = p_user)
      or lower(w.payload #>> '{data,customer,email}') in (select lower(email) from public.billing_customers where user_id = p_user)
      or lower(w.payload #>> '{data,customer,email}') = (select lower(email) from auth.users where id = p_user);
  delete from public.billing_customers where user_id = p_user;   -- with their saved cards
  insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
  values (null, null, 'account.deleted', 'profiles', p_user, '{}'::jsonb);
  perform private.delete_sign_ups(p_user);   -- while the account still has its email address
  delete from auth.users where id = p_user;
  return true;
end;
$function$;
