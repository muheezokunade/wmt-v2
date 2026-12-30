-- private.prayers_apart_before(p_space uuid, p_user uuid, p_tz text)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222997500_prayers_apart.sql

CREATE OR REPLACE FUNCTION private.prayers_apart_before(p_space uuid, p_user uuid, p_tz text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select (ms.created_at at time zone p_tz)::date < s.prayers_apart_from
     and coalesce(private.first_counted_day(p_space, p_user) < s.prayers_apart_from, true)
    from public.memberships ms join public.space_settings s on s.space_id = ms.space_id
   where ms.space_id = p_space and ms.user_id = p_user and s.prayers_apart_from is not null;
$function$;
