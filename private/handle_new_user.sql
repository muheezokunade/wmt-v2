-- private.handle_new_user()
-- Can run it: only other database functions
-- Trigger: on_auth_user_created on auth.users
-- Migrations that create or patch it:
--   20261201130000_spaces_core.sql

CREATE OR REPLACE FUNCTION private.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  insert into public.profiles (id) values (new.id) on conflict (id) do nothing;
  return new;
end;
$function$;
