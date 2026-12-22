-- private.pause_overlaps(p_space uuid, p_user uuid, p_start date, p_end date, p_except uuid)
-- Can run it: only other database functions
-- Migrations that create or patch it:
--   20270221900000_pause_requests.sql

CREATE OR REPLACE FUNCTION private.pause_overlaps(p_space uuid, p_user uuid, p_start date, p_end date, p_except uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (select 1 from public.pause_requests r
                  where r.space_id = p_space and r.user_id = p_user and r.id is distinct from p_except
                    and r.status in ('waiting', 'approved')
                    and coalesce(r.effective_from, r.start_day) <= p_end and r.end_day >= p_start)
      or exists (select 1 from public.pauses p
                  where p.space_id = p_space and p.user_id = p_user and p.cancelled_at is null
                    and p.start_day <= p_end and p.end_day >= p_start
                    and not exists (select 1 from public.pause_requests r where r.pause_id = p.id and r.id = p_except))
$function$;
