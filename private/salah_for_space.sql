-- private.salah_for_space()
-- Can run it: only other database functions
-- Trigger: space_settings_built_in_salah on space_settings
-- Migrations that create or patch it:
--   20261221090000_built_in_salah.sql

CREATE OR REPLACE FUNCTION private.salah_for_space()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.salah_built_in and not old.salah_built_in then
    perform private.ensure_built_in_salah(new.space_id, m.user_id)
       from public.memberships m where m.space_id = new.space_id and m.status = 'active';
  end if;
  return new;
end;
$function$;
