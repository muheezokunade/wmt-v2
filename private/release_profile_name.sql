-- private.release_profile_name()
-- Can run it: only other database functions
-- Trigger: profiles_release_name on profiles
-- Migrations that create or patch it:
--   20270222168000_unique_names.sql

CREATE OR REPLACE FUNCTION private.release_profile_name()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_released text;
begin
  perform private.lock_names(private.name_key(old.first_name), null);
  delete from private.profile_names where user_id = old.id returning key into v_released;
  perform private.pass_on_name(coalesce(v_released, private.name_key(old.first_name)), old.id);
  return old;
end
$function$;
