-- F-02: reminders for 1,000 members within minutes on Workers Free. A sender run may make 50 outside
-- requests. claim_notifications (A-03) leaves room for one report per notification, so a run sends at
-- most 15. Here a run reports its whole batch in one call: the claim fills the run's budget with
-- 1 claim + 1 push per device + 1 report, which is up to 48 single-device reminders a run.
-- claim_notifications and report_notification stay unchanged for the Worker that is live now.

create or replace function public.claim_notification_batch(p_budget integer default 50)
returns table (id uuid, user_id uuid, title text, body text, url text, urgent boolean, devices jsonb)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_now timestamptz := private.rules_now();
  v_budget integer := least(greatest(coalesce(p_budget, 50), 3), 50);
  v_calls integer := 2; -- This claim and the one batch report.
  n record;
  v_devices jsonb;
  v_cost integer;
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
                            and s.sent_at > v_now - interval '24 hours') >= 4 then
      update public.notifications set push_status = 'capped' where public.notifications.id = n.id;
      continue;
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('endpoint', p.endpoint, 'p256dh', p.p256dh, 'auth', p.auth)), '[]'::jsonb)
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
    return next;
  end loop;
end;
$$;

-- One call reports a run's batch: [{"id", "sent", "error", "gone": [endpoints]}]. Only rows still being
-- sent change, and a gone endpoint is removed only from that notification's member.
create or replace function public.report_notifications(p_reports jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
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
$$;

revoke execute on function public.claim_notification_batch(integer), public.report_notifications(jsonb)
  from public, anon, authenticated;
grant execute on function public.claim_notification_batch(integer), public.report_notifications(jsonb) to service_role;
