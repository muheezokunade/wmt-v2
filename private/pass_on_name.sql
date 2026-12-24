-- private.pass_on_name(p_key text, p_from uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222168000_unique_names.sql

CREATE OR REPLACE FUNCTION private.pass_on_name(p_key text, p_from uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  insert into private.profile_names (key, user_id)
  select p_key, p.id
    from public.profiles p
   where p_key is not null
     and private.name_key(p.first_name) = p_key
     and p.id <> p_from
     and not exists (select 1 from private.profile_names n where n.user_id = p.id)
   order by p.created_at, p.id
   limit 1
     -- An account being deleted or renamed this moment is passed over, so this never waits on it or points at it.
     for share of p skip locked
  on conflict do nothing
$function$;
