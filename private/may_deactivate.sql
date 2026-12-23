-- private.may_deactivate(p_space uuid, p_user uuid, p_role space_role)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222166000_deactivate_member.sql

CREATE OR REPLACE FUNCTION private.may_deactivate(p_space uuid, p_user uuid, p_role space_role)
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
  if p_user = private.current_user_id() then raise exception 'yourself' using errcode = 'P0001'; end if;
  if p_role = 'owner' then raise exception 'owner_not_here' using errcode = 'P0001'; end if;
  if p_role = 'admin' and not private.has_role(p_space, '{owner}') then raise exception 'owner_only' using errcode = '42501'; end if;
end;
$function$;
