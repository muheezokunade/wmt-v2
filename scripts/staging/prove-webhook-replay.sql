-- PAY-03: five duplicate deliveries at the existing post-signature storage boundary.
-- Reuses the exact payload/key and verified flag already stored by the Worker for an
-- applied Paystack test-mode payment, and NEVER prints or sends that payload.
\set ON_ERROR_STOP on
begin;
select set_config('wmt.staging_first_name', :'first_name', true) as _test_name \gset
do $$
declare
  v_name text := btrim(current_setting('wmt.staging_first_name'));
  v_user uuid;
  v_space uuid;
  v_payment public.payments;
  v_event public.webhook_events;
  v_seen record;
  v_before jsonb;
  v_after jsonb;
  n integer;
begin
  if v_name = '' then raise exception 'Enter a synthetic member first name'; end if;
  select m.user_id, m.space_id into strict v_user, v_space
    from public.memberships m join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt'
    join public.profiles p on p.id = m.user_id join auth.users u on u.id = p.id
    where m.status = 'active' and m.role = 'member' and lower(p.first_name) = lower(v_name)
      and lower(u.email) ~ '^(qa-e2e(\+pr[0-9]+)?|wmt-staging-[a-z0-9-]+)@example\.test$';

  select p.* into v_payment
    from public.payments p join public.webhook_events e
      on e.event_key = 'charge.success:' || p.reference
    where p.space_id = v_space and p.user_id = v_user and p.verified_at is not null
      and p.status = 'success' and p.kind = 'membership'
      and e.provider = 'paystack' and e.event = 'charge.success' and e.signature_ok
      and e.result in ('applied','already') and e.processed_at is not null
      and e.payload #>> '{data,domain}' = 'test'
      and e.payload #>> '{data,reference}' = p.reference
    order by e.processed_at desc, e.id limit 1
    for update of p;
  if v_payment.id is null then
    raise exception 'No processed, verified Paystack test membership event for this fixture';
  end if;
  select e.* into strict v_event from public.webhook_events e
    where e.provider = 'paystack' and e.event_key = 'charge.success:' || v_payment.reference for update;
  if not coalesce(v_event.signature_ok,false) or v_event.payload #>> '{data,domain}' is distinct from 'test'
     or v_event.processed_at is null or v_event.result not in ('applied','already') then
    raise exception 'Stored event is not an applied and signed test-mode event';
  end if;

  -- Snapshot the entire protected records, excluding neither timestamps nor retry/attempt fields.
  -- Values stay in the transaction; only an assertion count is printed.
  select jsonb_build_array(
    (select to_jsonb(e) from public.webhook_events e where e.id = v_event.id),
    (select to_jsonb(p) from public.payments p where p.id = v_payment.id),
    (select to_jsonb(i) from public.invoices i where i.id = v_payment.invoice_id),
    (select coalesce(jsonb_agg(to_jsonb(s) order by s.id), '[]') from public.subscriptions s
       where s.space_id = v_space and s.user_id = v_user),
    (select count(*) from public.audit_log a where a.space_id = v_space and a.target_id = v_payment.id)
  ) into v_before;

  for n in 1..5 loop
    select * into strict v_seen from public.record_webhook_event(
      v_event.event, v_event.event_key, v_event.signature_ok, v_event.payload);
    if v_seen.id is distinct from v_event.id or v_seen.is_new is distinct from false
       or v_seen.process is distinct from false then
      raise exception 'Duplicate delivery % was not suppressed; the proof was rolled back', n;
    end if;
    select jsonb_build_array(
      (select to_jsonb(e) from public.webhook_events e where e.id = v_event.id),
      (select to_jsonb(p) from public.payments p where p.id = v_payment.id),
      (select to_jsonb(i) from public.invoices i where i.id = v_payment.invoice_id),
      (select coalesce(jsonb_agg(to_jsonb(s) order by s.id), '[]') from public.subscriptions s
         where s.space_id = v_space and s.user_id = v_user),
      (select count(*) from public.audit_log a where a.space_id = v_space and a.target_id = v_payment.id)
    ) into v_after;
    if v_after is distinct from v_before then
      raise exception 'Duplicate delivery % changed protected state; the proof was rolled back', n;
    end if;
    raise notice 'Replay %/5: same stored event, processing suppressed, state unchanged', n;
  end loop;
end $$;
-- This proof must leave staging unchanged even if an assertion missed a side effect.
rollback;
