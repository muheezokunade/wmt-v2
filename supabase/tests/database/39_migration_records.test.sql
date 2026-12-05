-- MG-01 part 2, slice 3: migration.run_records moves admin-confirmed membership payments (with an
-- active membership while the latest paid month runs) and the journal. Twice = the same result.
-- Synthetic old rows; all rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(8);

select set_config('wmt.test_now', '2026-11-10 09:00+00', true);
insert into auth.users (id, email) values ('a9200000-0000-4000-8000-0000000000e1', 'mgr-khadijah@example.test');
insert into migration.old_users (id, email, is_active) values ('b9200000-0000-4000-8000-000000000001', 'mgr-khadijah@example.test', true);
insert into migration.old_membership_payments (id, user_id, month_start, amount, confirmed, confirmed_at) values
  ('b9200000-0000-4000-8000-0000000000d1', 'b9200000-0000-4000-8000-000000000001', '2026-10-01', 5000, true, '2026-10-02 10:00+00'),
  ('b9200000-0000-4000-8000-0000000000d2', 'b9200000-0000-4000-8000-000000000001', '2026-11-01', 5000, true, '2026-11-02 10:00+00'),
  ('b9200000-0000-4000-8000-0000000000d3', 'b9200000-0000-4000-8000-000000000001', '2026-12-01', 5000, false, null);
insert into migration.old_journal_entries (id, user_id, entry_date, mood, went_well, challenge, gratitude, tomorrow_commitment) values
  ('b9200000-0000-4000-8000-0000000000e1', 'b9200000-0000-4000-8000-000000000001', '2026-11-05', 'good', 'Fajr on time', 'My phone', 'My mother', 'Sleep by 11'),
  ('b9200000-0000-4000-8000-0000000000e2', 'b9200000-0000-4000-8000-000000000001', '2026-11-12', 'great', 'Later', null, null, null);
insert into migration.old_journal_shares (id, entry_id, shared_with_user_id, share_type) values
  ('b9200000-0000-4000-8000-0000000000f1', 'b9200000-0000-4000-8000-0000000000e1', null, 'buddy'),
  ('b9200000-0000-4000-8000-0000000000f2', 'b9200000-0000-4000-8000-0000000000e1', null, 'family');

select migration.run('mgr-khadijah@example.test');
select results_eq($$ select (j ->> 'payments')::int, (j ->> 'journal_entries')::int from (select migration.run_records('mgr-khadijah@example.test') j) x $$,
  $$ values (2, 1) $$, 'two confirmed payments (not the unconfirmed one) and one past journal entry (not a future one)');
select results_eq($$ select p.amount_kobo, p.status::text, i.status, i.period_start from public.payments p join public.invoices i on i.id = p.invoice_id
                      where p.user_id = 'a9200000-0000-4000-8000-0000000000e1' order by i.period_start $$,
  $$ values (500000::bigint, 'success', 'paid', '2026-10-01 00:00+00'::timestamptz), (500000::bigint, 'success', 'paid', '2026-11-01 00:00+00'::timestamptz) $$,
  'each a successful ₦5,000 payment on a paid invoice for its month');
select results_eq($$ select status::text, current_period_end from public.subscriptions where user_id = 'a9200000-0000-4000-8000-0000000000e1' $$,
  $$ values ('active', '2026-12-01 00:00+00'::timestamptz) $$, 'November is still running: active to its end');
select results_eq($$ select mood::int, gratitude, share_with, share_with_family from public.journal_entries where user_id = 'a9200000-0000-4000-8000-0000000000e1' $$,
  $$ values (4, 'My mother', '{buddy,family}'::text[], true) $$, 'the entry: mood, gratitude and who it was shared with');
select is((select reflection from public.journal_entries where user_id = 'a9200000-0000-4000-8000-0000000000e1'),
  E'What went well: Fajr on time\n\nWhat was hard: My phone\n\nTomorrow: Sleep by 11', 'the old sections, joined under headings');

-- Twice: the same result.
select results_eq($$ select (j ->> 'payments')::int, (j ->> 'journal_entries')::int from (select migration.run_records('mgr-khadijah@example.test') j) x $$,
  $$ values (0, 0) $$, 'a second run moves nothing new');
select is((select count(*)::int from public.payments where user_id = 'a9200000-0000-4000-8000-0000000000e1'), 2, 'still two payments');
select is((select count(*)::int from public.subscriptions where user_id = 'a9200000-0000-4000-8000-0000000000e1'), 1, 'and one membership');

select * from finish();
rollback;
