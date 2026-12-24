-- MONEY-AFTER-STOPPING (Claude 6's crowd, #27, 23 Dec; his trial is docs/trials/money-after-stopping.sql on c6-money-crowd).
-- Six gaps around paying, cancelling, leaving and deleting. No price and no row changes.
--
-- 1. Cancelled, with days left: paying again (the owner's Mark paid, or an old tab) started a month that day, so the days
--    left were lost, and on the old end date the nightly job put them out though they'd paid. Now it waits until those
--    days are over, as the page already says by hiding Pay, and the job never puts out someone with a live membership.
-- 2. Deletion asked for, then a first payment lands or Mark paid is used: a membership started. Now none does, and a
--    payment that lands is flagged for a refund by hand (as F18-11 does after a cancel).
-- 3. A renewal refused just after either: the ended membership came back as past due, and they were told to pay.
-- 4. A payment landing at the same instant as the deletion request left the card on. They now take turns on the profile.
-- 5. A first payment that lands after they've left the group: flagged for a refund, no membership (Claude 8).
-- 6. One person paying in two groups: Paystack gives them one customer code and one saved card, and we allowed each only
--    once in the whole app, so the second group's payment was taken and then refused here. Each group keeps its own now
--    (Claude 8). Both rules allow more than before, so no existing row can break them.
drop function if exists pg_temp.patch(regprocedure, text, text);
drop function if exists pg_temp.patch(regprocedure, text, text, integer);
create function pg_temp.patch(p_fn regprocedure, p_old text, p_new text) returns void language plpgsql as $$
declare def text := pg_get_functiondef(p_fn);
begin
  if (length(def) - length(replace(def, p_old, ''))) <> length(p_old) then
    raise exception 'MONEY-AFTER-STOPPING: % has changed; update this migration', p_fn;
  end if;
  execute replace(def, p_old, p_new);
end $$;

-- They've cancelled and still have days left.
create function private.days_left_after_cancel(p_space uuid, p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.membership_exits x
                   join public.subscriptions s on s.id = x.subscription_id and s.status = 'cancelled'
                  where x.space_id = p_space and x.user_id = p_user and x.ended_at is null and x.access_until > private.rules_now())
$$;
-- They've asked for their account to be deleted. Takes a turn with the request itself (request_account_deletion updates
-- this row), so whichever comes second sees the first.
create function private.leaving_for_good(p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_asked timestamptz;
begin
  select deletion_requested_at into v_asked from public.profiles where id = p_user for share;
  return v_asked is not null;
end $$;
revoke execute on function private.days_left_after_cancel(uuid, uuid), private.leaving_for_good(uuid) from public, anon, authenticated;

select pg_temp.patch('public.begin_membership_payment(uuid, uuid, text, uuid)',
  $o$  if coalesce(btrim(p_email), '') = '' then raise exception 'no_email'$o$,
  $n$  if private.leaving_for_good(p_user) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if private.days_left_after_cancel(p_space, p_user) then raise exception 'already_leaving' using errcode = 'P0001'; end if;
  if coalesce(btrim(p_email), '') = '' then raise exception 'no_email'$n$);

select pg_temp.patch('public.admin_mark_membership_paid(uuid, uuid, text, bigint)',
  $o$  perform 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active' for no key update;$o$,
  $n$  if private.leaving_for_good(p_user) then raise exception 'member_unavailable' using errcode = '22023'; end if;
  perform 1 from public.memberships where space_id = p_space and user_id = p_user and status = 'active' for no key update;$n$);
select pg_temp.patch('public.admin_mark_membership_paid(uuid, uuid, text, bigint)',
  $o$  if v_sub.cancel_at_period_end then$o$,
  $n$  if v_sub.cancel_at_period_end or private.days_left_after_cancel(p_space, p_user) then$n$);

select pg_temp.patch('public.apply_payment_success(text, jsonb)',
  $o$  select * into p from public.payments where reference = p_reference for update;$o$,
  $n$  -- MONEY-AFTER-STOPPING: the same turn as request_account_deletion, taken before the payment's own row.
  perform private.leaving_for_good((select user_id from public.payments where reference = p_reference));
  select * into p from public.payments where reference = p_reference for update;$n$);
select pg_temp.patch('public.apply_payment_success(text, jsonb)',
  $o$    if v_sub.id is null and v_cancelled.id is not null then$o$,
  $n$    if v_sub.id is null and (v_cancelled.id is not null or private.leaving_for_good(p.user_id)
         -- They've left the group since they started paying.
         or not exists (select 1 from public.memberships where space_id = p.space_id and user_id = p.user_id and status in ('active', 'deactivated'))) then$n$);

-- The two rules and the line that relies on them change together: with only the rules changed, no card could be saved.
alter table public.billing_customers drop constraint billing_customers_paystack_customer_code_key,
  add constraint billing_customers_space_customer_code_key unique (space_id, paystack_customer_code);
alter table public.payment_methods drop constraint payment_methods_authorization_code_key,
  add constraint payment_methods_customer_authorization_key unique (customer_id, authorization_code);
select pg_temp.patch('public.apply_payment_success(text, jsonb)',
  'on conflict (authorization_code) do update', 'on conflict (customer_id, authorization_code) do update');

select pg_temp.patch('private.renewal_missed(uuid, text)',
  $o$  if s.id is null then return; end if;$o$,
  $n$  if s.id is null or s.status in ('cancelled', 'ended') then return; end if;$n$);

select pg_temp.patch('private.end_cancelled_memberships()',
  $o$    if e.left_group then$o$,
  $n$    if exists (select 1 from public.subscriptions s where s.space_id = e.space_id and s.user_id = e.user_id
                  and s.status not in ('cancelled', 'ended')) then
      null;   -- paid again since: they stay
    elsif e.left_group then$n$);

drop function if exists pg_temp.patch(regprocedure, text, text);
