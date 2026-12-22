-- public.report_email(p_id uuid, p_sent boolean, p_error text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221321000_d08_email.sql

CREATE OR REPLACE FUNCTION public.report_email(p_id uuid, p_sent boolean, p_error text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  update public.notifications
     set email_status = case when p_sent then 'sent' else 'failed' end,
         error = case when p_sent then error else left(coalesce(error || ' · ', '') || 'email: ' || coalesce(p_error, 'failed'), 300) end
   where id = p_id and email_status = 'queued';
$function$;
