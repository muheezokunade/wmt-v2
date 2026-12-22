-- private.backfill_missing_profiles()
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221380000_mg02b_profiles_backfill.sql

CREATE OR REPLACE FUNCTION private.backfill_missing_profiles()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_added integer;
begin
  insert into public.profiles (id)
  select u.id from auth.users u
   where not exists (select 1 from public.profiles p where p.id = u.id)
  on conflict (id) do nothing;
  get diagnostics v_added = row_count;
  return v_added;
end;
$function$;
