-- public.claim_whatsapp(p_limit integer)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221490000_mt07_whatsapp.sql

CREATE OR REPLACE FUNCTION public.claim_whatsapp(p_limit integer DEFAULT 20)
 RETURNS TABLE(id uuid, phone text, template text, language text, fields text[])
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not private.whatsapp_on() then return; end if;
  -- Too late to help, tried enough, or she has stopped (or has no number any more).
  update public.whatsapp_messages m set status = case when m.tries >= 3 then 'failed' else 'skipped' end, fields = '{}'
   where m.status in ('queued', 'sending') and (m.status = 'queued' or m.claimed_at < private.rules_now() - interval '10 minutes')
     and (m.expires_at <= private.rules_now() or m.tries >= 3
       or not exists (select 1 from public.whatsapp_contacts c where c.user_id = m.user_id and c.stopped_at is null and (m.notification_id is null or c.verified_at is not null)));
  return query
  with due as (
    select m.id from public.whatsapp_messages m join public.whatsapp_templates t on t.key = m.template
     where t.approved and m.send_after <= private.rules_now()
       and (m.status = 'queued' or (m.status = 'sending' and m.claimed_at < private.rules_now() - interval '10 minutes'))
     order by m.notification_id is not null, m.send_after
     limit greatest(1, least(coalesce(p_limit, 20), 40))
     for update of m skip locked
  ), taken as (
    update public.whatsapp_messages m set status = 'sending', claimed_at = private.rules_now(), tries = m.tries + 1
      from due where m.id = due.id returning m.*
  )
  select k.id, c.phone, k.template, t.language, k.fields from taken k
    join public.whatsapp_contacts c on c.user_id = k.user_id join public.whatsapp_templates t on t.key = k.template;
end;
$function$;
