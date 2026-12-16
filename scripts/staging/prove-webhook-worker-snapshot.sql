-- PAY-03. Read only; this does not deliver a webhook.
-- Use only via the staging QA job. Emits synthetic rows and a comparable fingerprint,
-- never provider payloads, emails, credentials, card fields, or free-text audit details.
\set ON_ERROR_STOP on
begin isolation level repeatable read read only;
select set_config('wmt.proof_first_name', :'first_name', true) as _proof_name \gset
select set_config('wmt.proof_reference', :'payment_reference', true) as _proof_reference \gset

do $$
begin
  if (select count(*) from public.memberships m
      join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
      join public.profiles p on p.id = m.user_id
      join auth.users u on u.id = p.id
      where m.role = 'member' and m.status = 'active'
        and lower(p.first_name) = lower(btrim(current_setting('wmt.proof_first_name')))
        and lower(u.email) ~ '^wmt-staging-[a-z0-9-]+@example\.test$') <> 1 then
    raise exception 'Expected exactly one active named synthetic WMT member';
  end if;
end $$;

with fixture as (
  select m.user_id, m.space_id from public.memberships m
  join public.spaces s on s.id = m.space_id and s.slug = 'wmt'
  join public.profiles p on p.id = m.user_id join auth.users u on u.id = p.id
  where m.role = 'member' and m.status = 'active'
    and lower(p.first_name) = lower(btrim(current_setting('wmt.proof_first_name')))
    and lower(u.email) ~ '^wmt-staging-[a-z0-9-]+@example\.test$'
), verified as (
  select p, i, e, f.user_id, f.space_id
  from fixture f
  join public.payments p on p.user_id = f.user_id and p.space_id = f.space_id
  join public.invoices i on i.id = p.invoice_id and i.space_id = p.space_id and i.user_id = f.user_id
  join public.webhook_events e on e.provider = 'paystack' and e.event = 'charge.success'
    and e.event_key = 'charge.success:' || p.reference
  where p.reference = btrim(current_setting('wmt.proof_reference'))
    and p.kind = 'membership' and p.status = 'success' and p.verified_at is not null
    and i.status = 'paid'
    and e.signature_ok and e.processed_at is not null and e.result in ('applied','already')
    and e.payload #>> '{data,domain}' = 'test'
    and e.payload #>> '{data,reference}' = p.reference
), snapshot as (
  select
    jsonb_build_object(
      'payment', jsonb_build_object('id', (v.p).id, 'status', (v.p).status, 'amount_kobo', (v.p).amount_kobo, 'verified_at', (v.p).verified_at),
      'invoice', jsonb_build_object('id', (v.i).id, 'status', (v.i).status, 'paid_at', (v.i).paid_at),
      'webhook', jsonb_build_object('id', (v.e).id, 'result', (v.e).result, 'processed_at', (v.e).processed_at),
      'subscriptions', a.summary, 'audit', b.summary) as rows,
    md5(jsonb_build_array(
      (to_jsonb(v.p) - 'gateway_response'), v.i, (to_jsonb(v.e) - 'payload' - 'error'),
      a.protected, b.summary)::text) as fingerprint
  from verified v
  cross join lateral (
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'status', s.status,
      'period_end', s.current_period_end) order by s.id), '[]'::jsonb) as summary,
      coalesce(jsonb_agg(to_jsonb(s) order by s.id), '[]'::jsonb) as protected
    from public.subscriptions s where s.space_id = v.space_id and s.user_id = v.user_id
  ) a
  cross join lateral (
    select coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'action', l.action,
      'target_id', l.target_id, 'created_at', l.created_at) order by l.id), '[]'::jsonb) as summary
    from public.audit_log l where l.space_id = v.space_id
      and (l.target_id in ((v.p).id, (v.i).id, (v.e).id)
        or (l.target_table = 'subscriptions' and l.target_id = (v.i).subscription_id))
  ) b
)
select count(*) = 1 as ready, coalesce(max(rows::text), '') as evidence,
       coalesce(max(fingerprint), '') as fingerprint from snapshot \gset
\if :ready
  \echo PAY-03 proof rows: :evidence
  \echo PAY-03 fingerprint: :fingerprint
\else
  do $$ begin raise exception 'No unique, verified Paystack test delivery for this fixture and reference'; end $$;
\endif
rollback;
