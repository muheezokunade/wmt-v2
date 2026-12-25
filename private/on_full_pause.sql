-- private.on_full_pause(p_space uuid, p_user uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222790000_admin_waiting.sql

CREATE OR REPLACE FUNCTION private.on_full_pause(p_space uuid, p_user uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.pauses pz
                  where pz.space_id = p_space and pz.user_id = p_user and pz.cancelled_at is null
                    and private.member_date(p_space, p_user) between pz.start_day and pz.end_day);
$function$;
