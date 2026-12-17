-- AUD-06 (re-audit, 17 Dec): each Space's admins read only their own Space's nightly Paystack report;
-- the platform report (with references that match no payment) is for owners of the WMT Space only.
-- Two Spaces, synthetic members and payments in 2031; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(16);

insert into auth.users (id, email) values
  ('a0600000-0000-4000-8000-0000000000a1', 'aud06-a-admin@example.test'),
  ('a0600000-0000-4000-8000-0000000000a2', 'aud06-a-member@example.test'),
  ('a0600000-0000-4000-8000-0000000000b1', 'aud06-b-admin@example.test'),
  ('a0600000-0000-4000-8000-0000000000c1', 'aud06-wmt-owner@example.test');
insert into public.spaces (id, slug, name) values
  ('a0600000-0000-4000-8000-00000000000a', 'aud06-a', 'Space A'),
  ('a0600000-0000-4000-8000-00000000000b', 'aud06-b', 'Space B');
-- A Space has one owner; on a restored staging copy the WMT Space has one already (rolled back with the rest).
update public.memberships set role = 'admin' where space_id = (select id from public.spaces where slug = 'wmt') and role = 'owner';
insert into public.memberships (space_id, user_id, role) values
  ('a0600000-0000-4000-8000-00000000000a', 'a0600000-0000-4000-8000-0000000000a1', 'owner'),
  ('a0600000-0000-4000-8000-00000000000a', 'a0600000-0000-4000-8000-0000000000a2', 'member'),
  ('a0600000-0000-4000-8000-00000000000b', 'a0600000-0000-4000-8000-0000000000b1', 'admin'),
  ((select id from public.spaces where slug = 'wmt'), 'a0600000-0000-4000-8000-0000000000c1', 'owner');
insert into public.payments (space_id, user_id, reference, amount_kobo, status, paid_at, verified_at) values
  ('a0600000-0000-4000-8000-00000000000a', 'a0600000-0000-4000-8000-0000000000a2', 'aud06-a-fine', 500000, 'success', '2031-04-10 10:00+00', '2031-04-10 10:00+00'),
  ('a0600000-0000-4000-8000-00000000000a', 'a0600000-0000-4000-8000-0000000000a2', 'aud06-a-reversed-there', 500000, 'success', '2031-04-10 11:00+00', '2031-04-10 11:00+00'),
  ('a0600000-0000-4000-8000-00000000000b', 'a0600000-0000-4000-8000-0000000000b1', 'aud06-b-not-at-paystack', 700000, 'success', '2031-04-10 12:00+00', '2031-04-10 12:00+00');

create function pg_temp.act_as(p_user uuid, p_aal text default 'aal2') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.refs(p_items jsonb) returns text language sql as $$
  select coalesce(string_agg(e ->> 'reference', ',' order by e ->> 'reference'), '') from jsonb_array_elements(p_items) e
$$;

-- One night: A has a payment Paystack reversed, B a payment Paystack never saw, and Paystack has a
-- payment we have no record of (no Space).
create temp table night as
select * from public.reconcile_payments('2031-04-10 00:00+00', '2031-04-11 00:00+00', jsonb_build_array(
  jsonb_build_object('reference', 'aud06-a-fine', 'status', 'success', 'amount', 500000, 'currency', 'NGN'),
  jsonb_build_object('reference', 'aud06-a-reversed-there', 'status', 'reversed', 'amount', 500000, 'currency', 'NGN'),
  jsonb_build_object('reference', 'aud06-ghost', 'status', 'success', 'amount', 900000, 'currency', 'NGN')));
create temp table rows_of_night as
select r.* from public.payment_reconciliations r, night n
 where r.window_from = n.window_from and r.window_to = n.window_to and r.run_at = n.run_at;
grant select on night, rows_of_night to authenticated;

-- The platform row is returned as before, with everything.
select is((select space_id from night), null::uuid, 'AUD-06: reconcile_payments still returns the platform row (the Worker alerts on it)');
select is((select pg_temp.refs(missing_in_wmt) || '|' || pg_temp.refs(missing_in_paystack) || '|' || pg_temp.refs(status_mismatch) from night),
  'aud06-ghost|aud06-b-not-at-paystack|aud06-a-reversed-there', 'AUD-06: the platform row has every Space''s items and the one with no Space');

-- A row for each Space, with only that Space's items.
select is((select string_agg(s.slug, ',' order by s.slug) from rows_of_night r join public.spaces s on s.id = r.space_id),
  'aud06-a,aud06-b', 'AUD-06: one row for each Space with payments in the night');
select is((select pg_temp.refs(missing_in_wmt) || '|' || pg_temp.refs(missing_in_paystack) || '|' || pg_temp.refs(status_mismatch)
                  || '|' || paystack_count || '/' || wmt_count || '|' || ok
             from rows_of_night where space_id = 'a0600000-0000-4000-8000-00000000000a'),
  '||aud06-a-reversed-there|1/2|false', 'AUD-06: Space A''s row has only A''s payment, and A''s counts');
select is((select pg_temp.refs(missing_in_wmt) || '|' || pg_temp.refs(missing_in_paystack) || '|' || pg_temp.refs(status_mismatch)
                  || '|' || paystack_count || '/' || wmt_count || '|' || ok
             from rows_of_night where space_id = 'a0600000-0000-4000-8000-00000000000b'),
  '|aud06-b-not-at-paystack||0/1|false', 'AUD-06: Space B''s row has only B''s payment, and B''s counts');

-- Who reads what.
select pg_temp.act_as('a0600000-0000-4000-8000-0000000000a1');
select is((select string_agg(coalesce(space_id::text, 'platform'), ',') from public.payment_reconciliations
            where id in (select id from rows_of_night) or id = (select id from night)),
  'a0600000-0000-4000-8000-00000000000a', 'AUD-06: Space A''s owner reads A''s row, not B''s or the platform row');
select is((select count(*)::int from public.payment_reconciliations
            where missing_in_paystack::text like '%aud06-b-%' or missing_in_wmt::text like '%aud06-ghost%'), 0,
  'AUD-06: nothing of Space B''s, and no reference without a Space, reaches A''s owner');
select pg_temp.act_as('a0600000-0000-4000-8000-0000000000b1');
select is((select string_agg(coalesce(space_id::text, 'platform'), ',') from public.payment_reconciliations
            where id in (select id from rows_of_night) or id = (select id from night)),
  'a0600000-0000-4000-8000-00000000000b', 'AUD-06: Space B''s admin reads B''s row only');
select pg_temp.act_as('a0600000-0000-4000-8000-0000000000a1', 'aal1');
select is((select count(*)::int from public.payment_reconciliations), 0, 'AUD-06: an owner without the second sign-in step reads none (F-10)');
select pg_temp.act_as('a0600000-0000-4000-8000-0000000000a2');
select is((select count(*)::int from public.payment_reconciliations), 0, 'AUD-06: a member reads none');
select pg_temp.act_as('a0600000-0000-4000-8000-0000000000c1');
select is((select string_agg(coalesce(space_id::text, 'platform'), ',') from public.payment_reconciliations
            where id in (select id from rows_of_night) or id = (select id from night)),
  'platform', 'AUD-06: an owner of the WMT Space reads the platform row (and no other Space''s row)');
select pg_temp.act_as('a0600000-0000-4000-8000-0000000000c1', 'aal1');
select is((select count(*)::int from public.payment_reconciliations where space_id is null), 0,
  'AUD-06: but not without the second sign-in step');
reset role;
select throws_ok($$ select set_config('role', 'anon', true); select count(*) from public.payment_reconciliations $$, '42501', null,
  'AUD-06: anon reads nothing');
reset role;

-- Existing rows: given their payments' Space when it's one Space.
create function pg_temp.space_of(p_items jsonb) returns text language sql as $$
  select coalesce(s.slug, 'platform') from (select private.reconciliation_space_of(
    row(gen_random_uuid(), now(), '2031-01-01', '2031-01-02', 0, 0, p_items, '[]', '[]', false, '[]', '[]', null)::public.payment_reconciliations) as id) x
    left join public.spaces s on s.id = x.id
$$;
select is(pg_temp.space_of('[{"reference":"aud06-a-fine"},{"reference":"aud06-a-reversed-there"}]'), 'aud06-a',
  'AUD-06 backfill: a row whose references are all one Space''s gets that Space');
select is(pg_temp.space_of('[{"reference":"aud06-a-fine"},{"reference":"aud06-b-not-at-paystack"}]'), 'platform',
  'AUD-06 backfill: references of two Spaces stay platform');
select is(pg_temp.space_of('[{"reference":"aud06-a-fine"},{"reference":"aud06-ghost"}]'), 'platform',
  'AUD-06 backfill: a reference with no payment stays platform');

select * from finish();
rollback;
