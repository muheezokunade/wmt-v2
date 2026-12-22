-- private.money_text(p_minor bigint, p_currency text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221124000_f20_reminder_currency.sql

CREATE OR REPLACE FUNCTION private.money_text(p_minor bigint, p_currency text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case upper(coalesce(p_currency, 'NGN'))
           when 'NGN' then '₦' when 'USD' then '$' when 'GBP' then '£' when 'EUR' then '€'
           else upper(p_currency) || ' ' end
      || case when p_minor % 100 = 0 then to_char(p_minor / 100, 'FM999,999,999,990')
              else to_char(p_minor / 100.0, 'FM999,999,999,990.00') end
$function$;
