-- F-18 payment paths, group 7: drift monitoring (read_ledger_integrity) and the orphan definition in
-- docs/engineering/f18-review-map.md. Drift is injected the way only a bug or a hand edit could
-- (triggers off), to prove the check sees it. The orphan query is the review map's definition made
-- concrete: it flags unexplained money rows and does not flag the ones DEC-32, card updates,
-- imports and manual payments legitimately leave. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(16);

select set_config('wmt.test_now', '2027-03-10 10:00+00', true) is null;
insert into auth.users (id, email)
select ('f1893000-0000-4000-8000-0000000000' || s)::uuid, 'f18-p3-' || s || '@example.test' from unnest(array['a1', 'b1', 'c1', 'e1']) s;
insert into public.spaces (id, slug, name) values ('f1893000-0000-4000-8000-000000000001', 'f18-p3', 'F18 drift, disposable');
insert into public.memberships (space_id, user_id, role)
select 'f1893000-0000-4000-8000-000000000001', ('f1893000-0000-4000-8000-0000000000' || s)::uuid,
       case s when 'e1' then 'owner'::public.space_role else 'member'::public.space_role end from unnest(array['a1', 'b1', 'c1', 'e1']) s;
insert into public.member_plans (id, space_id, name, amount_kobo) values ('f1893000-0000-4000-8000-000000000002', 'f1893000-0000-4000-8000-000000000001', 'Monthly', 500000);
insert into public.coin_ledger (space_id, user_id, amount, reason, key)
select 'f1893000-0000-4000-8000-000000000001', ('f1893000-0000-4000-8000-0000000000' || s)::uuid, 20, 'F18 seed', 'f18-p3-seed'
  from unnest(array['a1', 'b1']) s;

-- The orphan definition (review map): count, by kind, money rows whose authoritative source is missing.
-- A payment's source: payment.succeeded (Paystack), payment.marked_paid (manual), a legacy- reference
-- (the old app's confirmed payment), or, for a card update (wmt_c, kind other), its own start audit.
-- A missing member (DEC-32) or a missing invoice on a card update is not an orphan.
create function pg_temp.orphans(p_space uuid) returns jsonb language sql as $$
  select jsonb_build_object(
    'paid_without_source', (select count(*) from public.payments p where p.space_id = p_space and p.status in ('success', 'reversed')
        and not exists (select 1 from public.audit_log a where a.target_id = p.id and a.action in ('payment.succeeded', 'payment.marked_paid'))
        and p.reference not like 'legacy-%'),
    'membership_paid_without_invoice', (select count(*) from public.payments p where p.space_id = p_space and p.kind = 'membership'
        and p.status in ('success', 'reversed') and (p.invoice_id is null
          or not exists (select 1 from public.invoices i where i.id = p.invoice_id and i.space_id = p.space_id and i.status = 'paid'))),
    'invoice_paid_without_payment', (select count(*) from public.invoices i where i.space_id = p_space and i.status = 'paid'
        and not exists (select 1 from public.payments p where p.invoice_id = i.id and p.status in ('success', 'reversed'))),
    'refund_without_paid_payment', (select count(*) from public.refunds r join public.payments p on p.id = r.payment_id
        where r.space_id = p_space and r.status = 'processed' and p.status not in ('success', 'reversed')),
    'refund_without_audit', (select count(*) from public.refunds r where r.space_id = p_space and r.status = 'processed'
        and not exists (select 1 from public.audit_log a where a.target_id = r.payment_id
                         and a.action in ('payment.refund', 'payment.chargeback', 'payment.refund_requested')))) $$;
create function pg_temp.total(j jsonb) returns integer language sql as $$
  select coalesce(sum(value::int), 0)::int from jsonb_each_text(j) $$;

-- ---- read_ledger_integrity: authorisation, a clean read, repeats
select ok(has_function_privilege('service_role', 'public.read_ledger_integrity()', 'execute')
      and not has_function_privilege('authenticated', 'public.read_ledger_integrity()', 'execute')
      and not has_function_privilege('anon', 'public.read_ledger_integrity()', 'execute')
      and not has_function_privilege('service_role', 'private.ledger_integrity(uuid)', 'execute'),
  'F18-P3 auth: only the service key reads the integrity summary, and only the summary');
select is((private.ledger_integrity('f1893000-0000-4000-8000-000000000001') ->> 'ok'), 'true', 'F18-P3 drift: a clean Space reads ok');
select is((select (r ->> 'ok') || '/' || (r ?& array['coin_mismatches', 'missing_stats', 'negative_stats'])::text from (select public.read_ledger_integrity() r) x), 'true/true',
  'F18-P3 drift: the service summary is aggregate counts only (no member names or ids)');
create temp table f18_p3_before as select count(*) n from public.audit_log;
select public.read_ledger_integrity(); select public.read_ledger_integrity();
select is((select count(*) from public.audit_log) - (select n from f18_p3_before), 0::bigint, 'F18-P3 repeats: reading it twice writes nothing');

-- ---- Drift it must see (each injected with triggers off, as only a bug or a hand edit could)
set local session_replication_role = replica;
update public.member_stats set coins = coins + 5 where user_id = 'f1893000-0000-4000-8000-0000000000a1';
insert into public.coin_ledger (space_id, user_id, amount, reason, key)
values ('f1893000-0000-4000-8000-000000000001', 'f1893000-0000-4000-8000-0000000000c1', -3, 'F18 injected', 'f18-p3-injected');
set local session_replication_role = origin;
select is((select (r ->> 'coin_mismatches')::int from (select private.ledger_integrity('f1893000-0000-4000-8000-000000000001') r) x), 2,
  'F18-P3 drift: a balance that no longer equals its ledger is counted (A; and C, whose row has no balance)');
select is((select (r ->> 'missing_stats')::int || '/' || (r ->> 'negative_coin_ledger')::int || '/' || (r ->> 'ok') from (select private.ledger_integrity('f1893000-0000-4000-8000-000000000001') r) x),
  '1/1/false', 'F18-P3 drift: a ledger with no balance row, and a ledger below zero, are counted, and ok turns false');
select is((public.read_ledger_integrity() ->> 'ok'), 'false', 'F18-P3 drift: the service summary turns false too');

-- ---- The orphan definition: none of the legitimate shapes are flagged ...
-- A Paystack payment (B), a manual one (A), an import (C), a card update, and B's payment after she deletes her account.
create temp table f18_p3_b as select public.begin_membership_payment('f1893000-0000-4000-8000-000000000001', 'f1893000-0000-4000-8000-0000000000b1', 'f18-p3-b1@example.test') j;
select public.apply_payment_success((select j ->> 'reference' from f18_p3_b),
  jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN', 'id', 990001, 'paid_at', '2027-03-10 10:05+00'));
select set_config('request.jwt.claims', json_build_object('sub', 'f1893000-0000-4000-8000-0000000000e1', 'role', 'authenticated')::text, true) is null;
set local role authenticated;
select public.admin_mark_membership_paid('f1893000-0000-4000-8000-000000000001', 'f1893000-0000-4000-8000-0000000000a1', 'f18-p3-cash-1');
reset role;
insert into public.invoices (id, space_id, user_id, kind, amount_kobo, currency, status, period_start, period_end, due_at, paid_at)
values ('f1893000-0000-4000-8000-0000000000c9', 'f1893000-0000-4000-8000-000000000001', 'f1893000-0000-4000-8000-0000000000c1', 'membership', 500000, 'NGN', 'paid',
        '2027-02-01', '2027-03-01', '2027-02-01', '2027-02-01');
insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, kind, status, channel, paid_at, verified_at, gateway_response)
values ('f1893000-0000-4000-8000-000000000001', 'f1893000-0000-4000-8000-0000000000c1', 'f1893000-0000-4000-8000-0000000000c9', 'legacy-f18-p3-1', 500000,
        'membership', 'success', 'other', '2027-02-01', '2027-02-01', 'Moved from the old app (confirmed by an admin)');
create temp table f18_p3_card as select public.begin_card_update('f1893000-0000-4000-8000-000000000001', 'f1893000-0000-4000-8000-0000000000b1', 'f18-p3-b1@example.test') j;
select public.apply_payment_success((select j ->> 'reference' from f18_p3_card),
  jsonb_build_object('status', 'success', 'amount', (select amount_kobo from public.payments where reference = (select j ->> 'reference' from f18_p3_card)),
                     'currency', 'NGN', 'id', 990002, 'paid_at', '2027-03-10 10:10+00'));
update public.profiles set deletion_requested_at = '2027-03-10 10:20+00' where id = 'f1893000-0000-4000-8000-0000000000b1';
select private.delete_account('f1893000-0000-4000-8000-0000000000b1');
select is((select count(*)::int from public.payments where space_id = 'f1893000-0000-4000-8000-000000000001' and user_id is null), 2,
  'F18-P3 orphans: B''s two payments are kept with no member (DEC-32)');
select is(pg_temp.total(pg_temp.orphans('f1893000-0000-4000-8000-000000000001')), 0,
  'F18-P3 orphans: Paystack, manual, imported and card-update payments, and those of a deleted account, are not orphans');

-- ... and each real orphan is.
set local session_replication_role = replica;
insert into public.payments (space_id, user_id, reference, amount_kobo, kind, status, paid_at, verified_at)
values ('f1893000-0000-4000-8000-000000000001', 'f1893000-0000-4000-8000-0000000000a1', 'f18-p3-ghost', 500000, 'membership', 'success', '2027-03-10', '2027-03-10');
set local session_replication_role = origin;
select is((pg_temp.orphans('f1893000-0000-4000-8000-000000000001') ->> 'paid_without_source')::int, 1,
  'F18-P3 orphans: a paid payment with no Paystack, manual or import source is counted');
select is((pg_temp.orphans('f1893000-0000-4000-8000-000000000001') ->> 'membership_paid_without_invoice')::int, 1,
  'F18-P3 orphans: a paid membership payment with no paid invoice is counted');
set local session_replication_role = replica;
insert into public.invoices (space_id, user_id, kind, amount_kobo, currency, status, due_at, paid_at)
values ('f1893000-0000-4000-8000-000000000001', 'f1893000-0000-4000-8000-0000000000a1', 'membership', 500000, 'NGN', 'paid', '2027-03-10', '2027-03-10');
insert into public.refunds (space_id, payment_id, amount_kobo, status, reason, processed_at)
values ('f1893000-0000-4000-8000-000000000001', (select id from public.payments where reference = 'f18-p3-cash-1'), 500000, 'processed', 'refund', '2027-03-10');
set local session_replication_role = origin;
select is((pg_temp.orphans('f1893000-0000-4000-8000-000000000001') ->> 'invoice_paid_without_payment')::int, 1,
  'F18-P3 orphans: a paid invoice with no payment for it is counted');
select is((pg_temp.orphans('f1893000-0000-4000-8000-000000000001') ->> 'refund_without_audit')::int, 1,
  'F18-P3 orphans: a processed refund that no refund, chargeback or request audit explains is counted');
select is((select count(*)::int from jsonb_object_keys(pg_temp.orphans('f1893000-0000-4000-8000-000000000001'))), 5,
  'F18-P3 orphans: five counts, no member details');
select is((pg_temp.orphans('f1893000-0000-4000-8000-000000000001') ->> 'refund_without_paid_payment')::int, 0,
  'F18-P3 orphans: a refund on a paid payment isn''t counted as unpaid');
select ok((private.ledger_integrity('f1893000-0000-4000-8000-000000000001') ->> 'ok') = 'false'
      and not (private.ledger_integrity('f1893000-0000-4000-8000-000000000001') ? 'paid_without_source'),
  'F18-P3 gap: read_ledger_integrity checks the coin and XP ledgers only; the payment orphan counts are not in it yet');

select * from finish();
rollback;
