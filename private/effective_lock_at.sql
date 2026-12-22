-- private.effective_lock_at(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221454000_aud01_backdated_ticks.sql

CREATE OR REPLACE FUNCTION private.effective_lock_at(p_space uuid, p_user uuid, p_day date)
 RETURNS timestamp with time zone
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select least(private.lock_at(p_space, p_user, p_day),
               (select q.lock_due from private.day_close_queue q
                 where q.space_id = p_space and q.user_id = p_user and q.day = p_day),
               (select m.lock_at from private.day_lock_marks m
                 where m.space_id = p_space and m.user_id = p_user and m.day = p_day))
$function$;
