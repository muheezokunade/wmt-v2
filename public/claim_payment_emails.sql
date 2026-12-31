-- public.claim_payment_emails(p_limit integer, p_daily integer, p_only text)
-- Can run it: service_role
-- Migrations that create or patch it:
--   20270222997595_payment_email.sql

CREATE OR REPLACE FUNCTION public.claim_payment_emails(p_limit integer DEFAULT 2, p_daily integer DEFAULT 100, p_only text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_now timestamptz := private.rules_now();
  v_room integer;
  v_facts jsonb;
  v_out jsonb := '[]';
  e record;
begin
  if not coalesce((select enabled from public.platform_flags where key = 'payment_email'), false) then return v_out; end if;
  -- One claim at a time, so two can't both use the last of the day.
  if not pg_try_advisory_xact_lock(hashtextextended('claim_payment_emails', 0)) then return v_out; end if;
  -- Handed over and never heard of again: it may have gone, so it isn't sent a second time.
  update private.payment_emails set status = 'unsure', note = 'no_report' where status = 'sending' and claimed_at < v_now - interval '10 minutes';
  -- Payments with no row yet. Those moved from the old app were paid there ('legacy-…'), whenever they were confirmed.
  insert into private.payment_emails (payment_id, space_id, user_id, queued_at, next_try_at)
  select p.id, p.space_id, p.user_id, v_now, v_now
    from public.payments p
   where p.kind = 'membership' and p.status = 'success' and p.user_id is not null
     and coalesce(p.paid_at, p.verified_at) >= (select send_from from private.payment_email_state)
     and (p.recorded_manually or p.reference not like 'legacy-%')
     and public.feature_enabled('payment_email', p.space_id)
     and (p_only is null or exists (select 1 from auth.users u where u.id = p.user_id and lower(u.email) = lower(p_only)))
     and not exists (select 1 from private.payment_emails x where x.payment_id = p.id)
  on conflict (payment_id) do nothing;
  if (select hold_until from private.payment_email_state) > v_now then return v_out; end if;
  v_room := least(greatest(p_limit, 0), 10, greatest(p_daily, 0) - (
    select count(*) from private.payment_emails
     where status in ('sending', 'sent', 'unsure') and claimed_at >= date_trunc('day', v_now at time zone 'UTC') at time zone 'UTC'))::integer;
  if v_room <= 0 then return v_out; end if;
  for e in
    select x.id, x.payment_id from private.payment_emails x join public.payments p on p.id = x.payment_id
     where x.status = 'waiting' and x.next_try_at <= v_now
       and (p_only is null or exists (select 1 from auth.users u where u.id = x.user_id and lower(u.email) = lower(p_only)))
       and public.feature_enabled('payment_email', x.space_id)
       and exists (select 1 from public.spaces g where g.id = x.space_id and g.status = 'active')   -- a closed group's dates stand still
     order by coalesce(p.paid_at, p.verified_at), x.id
     limit 50
     for update of x skip locked
  loop
    exit when jsonb_array_length(v_out) >= v_room;
    begin
      v_facts := private.payment_email_facts(e.payment_id);
    exception when others then
      -- One that can't be worked out never holds up the rest.
      v_facts := jsonb_build_object('skip', 'error_' || sqlstate);
    end;
    if v_facts ? 'skip' then
      update private.payment_emails set status = 'skipped', note = v_facts ->> 'skip' where id = e.id;
    else
      update private.payment_emails set status = 'sending', claimed_at = v_now, note = null where id = e.id;
      v_out := v_out || jsonb_build_array(v_facts || jsonb_build_object('id', e.id));
    end if;
  end loop;
  return v_out;
end;
$function$;
