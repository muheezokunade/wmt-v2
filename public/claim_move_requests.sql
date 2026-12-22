-- public.claim_move_requests(p_limit integer)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221240000_mg04_move_me.sql

CREATE OR REPLACE FUNCTION public.claim_move_requests(p_limit integer DEFAULT 1)
 RETURNS SETOF uuid
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  update public.move_requests r
     set status = 'moving', started_at = now(), attempts = r.attempts + 1
   where r.id in (select q.id from public.move_requests q
                   where (q.status = 'queued' or (q.status = 'moving' and q.started_at < now() - interval '30 minutes'))
                     and q.attempts < 10
                   order by q.requested_at
                   limit greatest(1, least(p_limit, 5))
                   for update skip locked)
  returning r.id;
$function$;
