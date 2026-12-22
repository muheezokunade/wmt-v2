-- public.payment_verify_hit(p_user uuid)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221127000_f11_verify_limit.sql

CREATE OR REPLACE FUNCTION public.payment_verify_hit(p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if p_user is null then raise exception 'user_needed' using errcode = '22004'; end if;
  perform private.rate_limit_hit('payment_verify_member', p_user::text);
end $function$;
