-- F-11 (#264): a per-member limit on payment verify on return (PAY-08, POST /v1/payments/verify).
--
-- On main a signed-in member can call the payments Worker's verify route as often as they like for
-- their own pending payment, and every call asks Paystack's transaction API and spends Worker
-- subrequests. Checkout starts are already limited (checkout_start_member), but verifies are not.
--
-- The Worker now counts each verify with payment_verify_hit() before it asks Paystack, and answers
-- 429 past the limit. The limit is a row in private.rate_limit_rules, so it can be changed with one
-- update. Paying normally needs one verify per payment; the webhook and the sweep settle the rest.

insert into private.rate_limit_rules (name, max_hits, period_seconds, note) values
  ('payment_verify_member', 20, 3600, 'Payment verifies (PAY-08) a member can ask for in an hour');

-- Called by the payments Worker with the service key, never by members. Refuses with PT429 (HTTP 429).
create function public.payment_verify_hit(p_user uuid) returns void
language plpgsql volatile security definer set search_path = '' as $$
begin
  if p_user is null then raise exception 'user_needed' using errcode = '22004'; end if;
  perform private.rate_limit_hit('payment_verify_member', p_user::text);
end $$;
revoke all on function public.payment_verify_hit(uuid) from public, anon, authenticated;
grant execute on function public.payment_verify_hit(uuid) to service_role;
