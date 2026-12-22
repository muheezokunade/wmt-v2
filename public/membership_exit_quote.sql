-- public.membership_exit_quote(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270131090000_cancel_membership.sql

CREATE OR REPLACE FUNCTION public.membership_exit_quote(p_space uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := private.current_user_id();
begin
  if v_user is null then raise exception 'not_signed_in' using errcode = '42501'; end if;
  if not private.is_member(p_space) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return private.exit_quote(p_space, v_user);
end;
$function$;
