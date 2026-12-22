-- public.mark_belt_seen(p_space uuid, p_belt text)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270110090000_belts.sql

CREATE OR REPLACE FUNCTION public.mark_belt_seen(p_space uuid, p_belt text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  update public.member_belts b set seen_at = private.rules_now()
   where b.space_id = p_space and b.user_id = private.current_user_id() and b.seen_at is null
     and b.rank <= (select l.rank from private.belt_lines() l where l.belt = p_belt)
$function$;
