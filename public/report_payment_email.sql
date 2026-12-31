-- public.report_payment_email(p_id uuid, p_result text, p_code text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270222997595_payment_email.sql

CREATE OR REPLACE FUNCTION public.report_payment_email(p_id uuid, p_result text, p_code text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_now timestamptz := private.rules_now();
  v_code text := case when p_code ~ '^[A-Za-z0-9_]{1,40}$' then p_code end;
  c_waits constant interval[] := array['5 minutes', '30 minutes', '2 hours', '12 hours']::interval[];
begin
  if p_result is null or p_result not in ('sent', 'refused', 'hold', 'unsure') then raise exception 'bad_result' using errcode = '22023'; end if;
  if p_result = 'sent' then
    update private.payment_emails set status = 'sent', sent_at = v_now, note = null where id = p_id and status in ('sending', 'unsure');
    return;
  end if;
  update private.payment_emails e
     set status = case when p_result = 'unsure' then 'unsure'
                       when p_result = 'refused' and e.tries >= 4 then 'failed'
                       else 'waiting' end,
         tries = case when p_result = 'hold' then e.tries else e.tries + 1 end,
         next_try_at = case p_result when 'refused' then v_now + c_waits[least(e.tries + 1, 4)] when 'hold' then v_now + interval '1 hour'
                                     else e.next_try_at end,
         note = v_code
   where e.id = p_id and e.status = 'sending';
  if found and p_result = 'hold' then update private.payment_email_state set hold_until = v_now + interval '1 hour'; end if;
end;
$function$;
