-- public.report_notifications(p_reports jsonb)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221430000_f02_notification_batch.sql

CREATE OR REPLACE FUNCTION public.report_notifications(p_reports jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r jsonb;
  v_user uuid;
  v_sent boolean;
  v_done integer := 0;
begin
  if jsonb_typeof(p_reports) is distinct from 'array' or jsonb_array_length(p_reports) > 50 then
    raise exception 'report_notifications takes an array of at most 50 reports' using errcode = '22023';
  end if;
  for r in select value from jsonb_array_elements(p_reports) loop
    v_sent := coalesce((r->>'sent')::boolean, false);
    update public.notifications x
       set push_status = case when v_sent then 'sent' else 'failed' end,
           sent_at = case when v_sent then private.rules_now() end,
           error = case when v_sent then null else left(coalesce(r->>'error', 'send failed'), 300) end
     where x.id = (r->>'id')::uuid and x.push_status = 'sending'
    returning x.user_id into v_user;
    if not found then continue; end if;
    v_done := v_done + 1;
    delete from public.push_subscriptions p
     where p.user_id = v_user
       and p.endpoint in (select jsonb_array_elements_text(coalesce(r->'gone', '[]'::jsonb)));
    if v_sent then
      update public.push_subscriptions p set last_used_at = now() where p.user_id = v_user;
    end if;
  end loop;
  return v_done;
end;
$function$;
