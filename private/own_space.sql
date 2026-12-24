-- private.own_space(p_space uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222270000_close_group.sql

CREATE OR REPLACE FUNCTION private.own_space(p_space uuid)
 RETURNS spaces
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  s public.spaces;
begin
  if not exists (select 1 from public.memberships where space_id = p_space and user_id = private.current_user_id() and role = 'owner' and status = 'active') then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select * into s from public.spaces where id = p_space for update;
  if s.slug = 'wmt' then raise exception 'not_wmt' using errcode = 'P0001'; end if;
  return s;
end;
$function$;
