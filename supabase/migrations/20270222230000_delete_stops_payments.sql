-- DELETE-STOPS-PAYMENTS: asking for the account to be deleted stops the payments at once.
--
-- request_account_deletion (G-10, F-11) only wrote down that they had asked. The membership stayed live and the card
-- stayed saved until the nightly job deleted the account, so a renewal in between was still charged, to someone who
-- can no longer sign in. On production the job doesn't run yet, so "in between" had no end.
--
-- Now the request itself ends every live membership they have (no next charge, no reminder) and switches off their
-- saved cards. cancelled_at is set too: a payment already on its way then never restarts it (F18-11), and is flagged
-- for a refund by hand. Payment records aren't touched (DEC-32), and no early-exit charge is made. The rest of the deletion is
-- still the job's.

create function private.stop_payments_for_deletion(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  s record;
begin
  for s in
    update public.subscriptions
       set status = 'ended', cancelled_at = coalesce(cancelled_at, private.rules_now()), ended_at = private.rules_now(), next_charge_at = null
     where user_id = p_user and status <> 'ended'
    returning id, space_id
  loop
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (s.space_id, p_user, 'subscription.stopped_by_deletion', 'subscriptions', s.id, '{}'::jsonb);
  end loop;
  update public.payment_methods m set disabled_at = private.rules_now()
    from public.billing_customers c
   where c.id = m.customer_id and c.user_id = p_user and m.disabled_at is null;
end;
$$;
revoke execute on function private.stop_payments_for_deletion(uuid) from public, anon, authenticated;

-- A payment already on its way saves its card again (apply_payment_success switches it on). Once they've asked for the
-- account to be deleted, every card of theirs stays off, whatever writes it.
create function private.keep_deleted_card_off()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.disabled_at is null and exists (
    select 1 from public.billing_customers c join public.profiles p on p.id = c.user_id
     where c.id = new.customer_id and p.deletion_requested_at is not null
  ) then
    new.disabled_at := private.rules_now();
  end if;
  return new;
end;
$$;
revoke execute on function private.keep_deleted_card_off() from public, anon, authenticated;
create trigger payment_methods_keep_deleted_off
  before insert or update of disabled_at on public.payment_methods
  for each row execute function private.keep_deleted_card_off();

create or replace function public.request_account_deletion()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  update public.profiles set deletion_requested_at = now() where id = v_user and deletion_requested_at is null;
  if found then
    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (null, v_user, 'account.deletion_requested', 'profiles', v_user, '{}'::jsonb);
  end if;
  perform private.stop_payments_for_deletion(v_user);
end;
$$;

-- Anyone who asked before this, and is still waiting to be deleted.
select private.stop_payments_for_deletion(id) from public.profiles where deletion_requested_at is not null;
