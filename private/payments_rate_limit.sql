-- private.payments_rate_limit()
-- Can run it: only other database functions
-- Trigger: payments_rate_limit on payments
-- Migrations that create or patch it:
--   20270221112000_f11_rate_limits.sql

CREATE OR REPLACE FUNCTION private.payments_rate_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.status = 'pending' then
    perform private.rate_limit_rows('checkout_start_member',
      (select count(*) from public.payments p
        where p.user_id = new.user_id and p.status = 'pending'
          and p.created_at > now() - private.rate_limit_period('checkout_start_member')));
  end if;
  return new;
end $function$;
