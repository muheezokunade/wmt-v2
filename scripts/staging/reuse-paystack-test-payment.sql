-- Use only after inspecting the exact earlier synthetic payment and confirming
-- that Paystack does not have that reference. No new invoice/member is created.
\set ON_ERROR_STOP on
begin;
select set_config('wmt.pay03_name', :'first_name', true) as _name,
       set_config('wmt.pay03_old_ref', :'old_reference', true) as _ref
\gset
do $$
declare
  f record;
  old_ref text := current_setting('wmt.pay03_old_ref');
begin
  if old_ref !~ '^wmt_[a-f0-9]{32}$' then
    raise exception 'Expected the synthetic reference from the prior attempt';
  end if;
  select p.id, p.amount_kobo, p.currency, u.email into strict f
    from public.memberships m join public.spaces s on s.id=m.space_id and s.slug='wmt'
    join public.profiles profile on profile.id=m.user_id join auth.users u on u.id=profile.id
    join public.payments p on p.user_id=m.user_id and p.space_id=m.space_id
    join public.invoices i on i.id=p.invoice_id and i.user_id=m.user_id and i.space_id=m.space_id
    where m.role='member' and m.status='active'
      and lower(profile.first_name)=lower(btrim(current_setting('wmt.pay03_name')))
      and u.email ~ '^wmt-staging-[a-z0-9-]+@example\.test$'
      and p.reference=old_ref and p.kind='membership' and p.status='pending'
      and p.verified_at is null and p.paystack_id is null and i.status='open'
      -- Reviewer 15 Dec: a reservation whose initialize was refused (HTTP 400) may be reused,
      -- because verify-old proves Paystack never created this reference.
      and (p.gateway_response is null or p.gateway_response='PAY-03 hosted synthetic checkout reserved')
      and p.currency='NGN' and p.amount_kobo between 1 and 1000000
      and not exists (select 1 from public.webhook_events e
        where e.provider='paystack' and e.payload #>> '{data,reference}'=old_ref)
    for update of p, i;
  perform set_config('wmt.pay03_id', f.id::text, true);
  perform set_config('wmt.pay03_fixture', jsonb_build_object('email',f.email,
    'reference',old_ref,'amount_kobo',f.amount_kobo,'currency',f.currency)::text,true);
exception when no_data_found or too_many_rows then
  raise exception 'No unique reusable pending synthetic payment. Do not create another automatically';
end $$;
\if :reserve_checkout
  -- Keep the immutable reference. A second dispatch cannot reserve this row,
  -- even if the provider response was lost.
  update public.payments set gateway_response='PAY-03 hosted synthetic checkout reserved'
    where id=current_setting('wmt.pay03_id')::uuid;
\endif
select current_setting('wmt.pay03_fixture');
commit;
