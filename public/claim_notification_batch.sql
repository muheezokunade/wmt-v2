-- public.claim_notification_batch(p_budget integer)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270221430000_f02_notification_batch.sql
--   20270221690000_aud03_recent_devices.sql
--   20270221720000_notif_123.sql

CREATE OR REPLACE FUNCTION public.claim_notification_batch(p_budget integer DEFAULT 50)
 RETURNS TABLE(id uuid, user_id uuid, title text, body text, url text, urgent boolean, devices jsonb)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
  v_now timestamptz := private.rules_now();
  v_budget integer := least(greatest(coalesce(p_budget, 50), 3), 50);
  v_calls integer := 2; -- This claim and the one batch report.
  n record;
  v_devices jsonb;
  v_cost integer;
  v_omitted integer := 0;
begin
  for n in
    select x.* from public.notifications x
     where (x.push_status = 'queued' and x.send_after <= v_now)
        or (x.push_status = 'sending'
            and coalesce(x.push_claimed_at, x.send_after) <= v_now - interval '10 minutes')
     order by x.urgent desc, x.send_after, x.id
     limit 100
     for update skip locked
  loop
    exit when v_calls >= v_budget;
    -- The same rules as claim_notifications (A-03): daily cap, no device, too old, attempt limit.
    if not n.urgent and (select count(*) from public.notifications s
                          where s.user_id = n.user_id and s.push_status = 'sent' and not s.urgent
                            and s.sent_at > v_now - interval '24 hours') >= 3 then
      update public.notifications set push_status = 'capped' where public.notifications.id = n.id;
      continue;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth)
              order by p.created_at desc, p.id desc), '[]'::jsonb)
      into v_devices from public.push_subscriptions p where p.user_id = n.user_id;
    if jsonb_array_length(v_devices) = 0 then
      update public.notifications set push_status = 'no_device' where public.notifications.id = n.id;
      continue;
    end if;
    if n.send_after < v_now - interval '3 hours' then
      update public.notifications x set push_status = 'expired', push_claimed_at = null where x.id = n.id;
      continue;
    end if;
    if n.push_attempts >= 3 then
      update public.notifications x set push_status = 'failed', push_claimed_at = null, error = 'delivery attempt limit reached'
       where x.id = n.id;
      continue;
    end if;
    v_cost := jsonb_array_length(v_devices);
    -- The beta sender reserves one claim and one report, leaving three pushes.
    -- Never cut a smaller list just to fill a partially occupied run.
    if v_budget = 5 and v_cost > 3 then
      if v_calls > 2 then
        continue;
      end if;
      v_omitted := v_cost - 3;
      v_devices := jsonb_build_array(v_devices->0, v_devices->1, v_devices->2);
      v_cost := 3;
    end if;
    if v_calls + v_cost > v_budget then
      if v_cost + 2 > 50 then
        update public.notifications x set push_status = 'failed', error = 'notification exceeds device budget'
         where x.id = n.id;
      end if;
      continue; -- Left queued for the next run.
    end if;
    v_calls := v_calls + v_cost;
    update public.notifications x
       set push_status = 'sending', push_claimed_at = v_now, push_attempts = x.push_attempts + 1
     where x.id = n.id;
    id := n.id; user_id := n.user_id; title := n.title; body := n.body; url := n.url; urgent := n.urgent; devices := v_devices;
    if v_omitted > 0 then
      raise log 'AUD-03: omitted % older push subscriptions', v_omitted;
    end if;
    return next;
  end loop;
end;
$function$;
