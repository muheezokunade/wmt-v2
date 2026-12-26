-- private.coach_open_for(p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222893000_coach.sql

CREATE OR REPLACE FUNCTION private.coach_open_for(p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from private.coach_people p where p.user_id = p_user)
     and exists (select 1 from public.memberships m
                  where m.user_id = p_user and m.status = 'active' and public.feature_enabled('coach', m.space_id))
$function$;
