-- A-03: bound one notification claim and recover abandoned claims without deleting outbox rows.
alter table public.notifications
  add column push_claimed_at timestamptz,
  add column push_attempts smallint not null default 0 check (push_attempts between 0 and 3);
create index notifications_stale_claim_idx
  on public.notifications ((coalesce(push_claimed_at,send_after))) where push_status='sending';

create or replace function public.claim_notifications(p_limit integer default 100)
returns table (id uuid, user_id uuid, title text, body text, url text, urgent boolean, devices jsonb)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_now timestamptz := private.rules_now();
  n record;
  v_devices jsonb;
  v_calls integer := 1; -- The claim itself.
  v_cost integer;
begin
  for n in
    select x.* from public.notifications x
     where (x.push_status = 'queued' and x.send_after <= v_now)
        or (x.push_status = 'sending'
            and coalesce(x.push_claimed_at, x.send_after) <= v_now - interval '10 minutes')
     order by x.urgent desc, x.send_after, x.id
     limit greatest(0, least(coalesce(p_limit,15),15))
     for update skip locked
  loop
    if n.send_after < v_now - interval '3 hours' then
      update public.notifications x set push_status = 'expired', push_claimed_at = null where x.id = n.id;
      continue;
    end if;
    if n.push_attempts >= 3 then
      update public.notifications x set push_status = 'failed', push_claimed_at = null, error = 'delivery attempt limit reached'
       where x.id = n.id;
      continue;
    end if;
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
    -- A report and one provider request per device. The existing sender invokes
    -- the claim once per run; leave a row for a subsequent claim if it will not fit.
    v_cost := 1 + jsonb_array_length(v_devices);
    if v_calls + v_cost > 50 then
      if v_cost + 1 > 50 then
        update public.notifications x set push_status = 'failed', error = 'notification exceeds device budget'
         where x.id = n.id;
      end if;
      continue;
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
