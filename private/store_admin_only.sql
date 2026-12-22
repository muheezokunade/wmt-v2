-- private.store_admin_only(p_space uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221500000_g05b_store.sql

CREATE OR REPLACE FUNCTION private.store_admin_only(p_space uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.has_role(p_space, '{owner,admin}') or not exists (select 1 from public.spaces where id = p_space and slug = 'wmt') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
end;
$function$;
