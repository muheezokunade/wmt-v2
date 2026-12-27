-- private.days_blocked_by(p_space uuid, p_user uuid, p_day date)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270222895000_sync_later.sql

CREATE OR REPLACE FUNCTION private.days_blocked_by(p_space uuid, p_user uuid, p_day date)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- Whoever owed something for it (the member, and the buddy for the buddy note), on a missed day whose lock found that
  -- item overdue.
  select coalesce(jsonb_agg(jsonb_build_object('user', r.user_id, 'day', r.day) order by r.day, r.user_id), '[]'::jsonb)
    from (select distinct owner_id from public.miss_items where space_id = p_space and member_id = p_user and day = p_day) o
    join public.day_results r on r.space_id = p_space and r.user_id = o.owner_id and r.day > p_day and r.status = 'missed' and r.blocked
   where exists (select 1 from private.overdue_items(p_space, r.user_id, private.lock_at(p_space, r.user_id, r.day)) i
                   join public.miss_items m on m.id = i.id
                  where m.member_id = p_user and m.day = p_day);
$function$;
