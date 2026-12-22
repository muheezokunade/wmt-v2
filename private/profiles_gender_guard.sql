-- private.profiles_gender_guard()
-- Can run it: only other database functions
-- Trigger: profiles_gender_guard on profiles
-- Migrations that create or patch it:
--   20261208090000_you_account.sql

CREATE OR REPLACE FUNCTION private.profiles_gender_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if old.gender is not null and new.gender is distinct from old.gender
     and coalesce(current_setting('wmt.gender_change', true), '') <> 'on' then
    raise exception 'gender_set_by_admin' using errcode = '42501';
  end if;
  return new;
end;
$function$;
