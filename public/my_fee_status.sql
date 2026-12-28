-- public.my_fee_status(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270222930000_no_fee.sql

CREATE OR REPLACE FUNCTION public.my_fee_status(p_space uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'exempt', private.pays_no_fee(p_space, private.current_user_id()),
    'why', case when exists (select 1 from public.memberships m where m.space_id = p_space and m.user_id = private.current_user_id()
                               and m.status = 'active' and m.role in ('owner', 'admin')) then 'staff'
                when exists (select 1 from private.fee_free f where f.space_id = p_space and f.user_id = private.current_user_id()) then 'no_fee'
           end)
$function$;
