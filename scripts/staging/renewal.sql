-- Staging only (PAY-04 / PAY-08 live tests, #27, 12 Dec). Run by .github/workflows/staging-tools.yml:
--   psql -v first_name=... -v renewal=due_now|refused|needs_member -f scripts/staging/renewal.sql
--
--   due_now       the member's renewal falls due now; the payments Worker charges the saved card
--                 within 5 minutes, as on the real date (a card that pays: the period moves a month).
--   refused       records a refused renewal exactly as the Worker does when the bank declines
--                 (claim, then renewal_failed): past due, 5 days' grace, retried tomorrow, notified.
--   needs_member  the same, for a bank that wants the member there (PAY-08): "renew from Membership".
-- Then the member renews from Membership with a test card that pays: the success path.
-- Finds the member by first name and stops unless exactly one active WMT member has it, and they
-- have a membership that renews (active or past due, not cancelled).
\set ON_ERROR_STOP on
begin;

create temp table target on commit drop as
select s.id as sub_id, s.space_id, s.user_id
  from public.memberships m
  join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt'
  join public.profiles p on p.id = m.user_id
  join public.subscriptions s on s.space_id = m.space_id and s.user_id = m.user_id
 where m.status = 'active' and lower(p.first_name) = lower(:'first_name')
   and s.status in ('active', 'past_due') and not s.cancel_at_period_end;

do $$
declare n integer := (select count(*) from target);
begin
  if n <> 1 then
    raise exception 'Expected one active WMT member with that first name and a membership that renews (active or past due, not cancelled); found %', n;
  end if;
end $$;

select :'renewal' = 'due_now' as due_now, :'renewal' in ('refused', 'needs_member') as fail \gset
\if :due_now
  update public.subscriptions s set next_charge_at = private.rules_now() - interval '1 minute' from target t where s.id = t.sub_id;
  \echo 'Due now: the payments Worker charges the saved card within 5 minutes.'
\elif :fail
  -- As claim_renewals does for one subscription, then as the Worker does when the charge is refused.
  select 'wmt_r' || replace(gen_random_uuid()::text, '-', '') as ref,
         case when :'renewal' = 'needs_member' then 'needs_member: Your bank asked for a one-time code'
              else 'Declined (staging tools test)' end as reason \gset
  update public.subscriptions s set next_charge_at = private.rules_now() from target t where s.id = t.sub_id;
  with inv as (
    insert into public.invoices (space_id, user_id, subscription_id, kind, amount_kobo, currency, status, due_at)
    select t.space_id, t.user_id, t.sub_id, 'membership', pl.amount_kobo, pl.currency, 'open', private.rules_now()
      from target t join public.subscriptions s on s.id = t.sub_id join public.member_plans pl on pl.id = s.plan_id
    returning id, space_id, user_id, amount_kobo, currency
  )
  insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, currency, kind, status, payment_method_id, created_at)
  select inv.space_id, inv.user_id, inv.id, :'ref', inv.amount_kobo, inv.currency, 'membership', 'pending', s.payment_method_id, private.rules_now()
    from inv join public.subscriptions s on s.space_id = inv.space_id and s.user_id = inv.user_id and s.id = (select sub_id from target);
  select public.renewal_failed(:'ref', :'reason');
  select status, failed_attempts, (grace_ends_at at time zone 'Africa/Lagos')::date as grace_ends,
         (next_charge_at at time zone 'Africa/Lagos')::date as next_retry
    from public.subscriptions where id = (select sub_id from target);
\else
  \echo 'renewal must be due_now, refused or needs_member.'
\endif

insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
select space_id, null, 'staging_tools.renewal', 'subscriptions', sub_id,
       jsonb_build_object('by', 'staging-tools', 'staging_only', true, 'renewal', :'renewal') from target;
commit;
