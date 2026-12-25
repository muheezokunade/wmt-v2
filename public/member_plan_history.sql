-- public.member_plan_history(p_space uuid)
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221570000_plans01_long_plans.sql
--   20270222800000_owner_only.sql

CREATE OR REPLACE FUNCTION public.member_plan_history(p_space uuid)
 RETURNS TABLE(at timestamp with time zone, actor_name text, months integer, from_kobo bigint, to_kobo bigint, currency text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select a.created_at, coalesce(nullif(btrim(pr.first_name), ''), 'Someone'), (a.details ->> 'months')::integer,
         (a.details ->> 'from_kobo')::bigint, (a.details ->> 'to_kobo')::bigint, a.details ->> 'currency'
    from public.audit_log a
    left join public.profiles pr on pr.id = a.actor_id
   where a.space_id = p_space and a.action = 'member_plan.saved' and private.has_role(p_space, '{owner}') /* OWNER-ONLY */
   order by a.created_at desc
   limit 50
$function$;
