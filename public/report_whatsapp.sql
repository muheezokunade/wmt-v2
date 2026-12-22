-- public.report_whatsapp(p_reports jsonb)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221490000_mt07_whatsapp.sql

CREATE OR REPLACE FUNCTION public.report_whatsapp(p_reports jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare r record; v_user uuid;
begin
  for r in select * from jsonb_to_recordset(coalesce(p_reports, '[]')) as x(id uuid, outcome text, provider_id text, error text) loop
    update public.whatsapp_messages set
        status = case r.outcome when 'sent' then 'sent' when 'retry' then 'queued' else 'failed' end,
        fields = case when r.outcome = 'retry' then fields else '{}' end,
        send_after = case when r.outcome = 'retry' then private.rules_now() + interval '5 minutes' else send_after end,
        provider_id = r.provider_id, error = left(r.error, 200)
     where id = r.id and status = 'sending' returning user_id into v_user;
    -- The number isn't on WhatsApp: don't keep trying it.
    if found and r.outcome = 'no_account' then
      update public.whatsapp_contacts set stopped_at = now() where user_id = v_user and stopped_at is null;
    end if;
  end loop;
end;
$function$;
