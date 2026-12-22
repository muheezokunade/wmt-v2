-- public.my_whatsapp()
-- Can run it: authenticated, service_role
-- Migrations that create or patch it:
--   20270221490000_mt07_whatsapp.sql

CREATE OR REPLACE FUNCTION public.my_whatsapp()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object('open', private.whatsapp_on(), 'phone', c.phone,
    'status', case when c.user_id is null or c.stopped_at is not null then 'off' when c.verified_at is null then 'waiting' else 'on' end)
    from (select private.current_user_id() as id) me left join public.whatsapp_contacts c on c.user_id = me.id
   where me.id is not null
$function$;
