-- private.pays_no_fee(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222930000_no_fee.sql

CREATE OR REPLACE FUNCTION private.pays_no_fee(p_space uuid, p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.memberships m
                  where m.space_id = p_space and m.user_id = p_user and m.status = 'active' and m.role in ('owner', 'admin'))
      or exists (select 1 from private.fee_free f where f.space_id = p_space and f.user_id = p_user)
$function$;
