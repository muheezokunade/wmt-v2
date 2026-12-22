-- public.claim_emails(p_limit integer)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221321000_d08_email.sql

CREATE OR REPLACE FUNCTION public.claim_emails(p_limit integer DEFAULT 10)
 RETURNS TABLE(id uuid, email text, title text, body text, url text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_now timestamptz := private.rules_now();
  n record;
  v_email text;
begin
  for n in
    select x.* from public.notifications x
     where x.urgent and x.push_status = 'no_device'
       and (x.email_status = 'off' or (x.email_status = 'queued' and x.email_claimed_at < v_now - interval '10 minutes'))
       and x.send_after > v_now - interval '3 hours' and x.send_after <= v_now
     order by x.send_after
     limit greatest(1, least(p_limit, 20))
     for update skip locked
  loop
    if (select count(*) from public.notifications s
         where s.user_id = n.user_id and s.id <> n.id and s.email_status in ('queued', 'sent')
           and coalesce(s.email_claimed_at, s.created_at) > v_now - interval '24 hours') >= 2 then
      continue;
    end if;
    select u.email into v_email from auth.users u where u.id = n.user_id;
    if v_email is null or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+$' then continue; end if;
    update public.notifications set email_status = 'queued', email_claimed_at = v_now where public.notifications.id = n.id;
    id := n.id; email := v_email; title := n.title; body := n.body; url := n.url;
    return next;
  end loop;
end;
$function$;
