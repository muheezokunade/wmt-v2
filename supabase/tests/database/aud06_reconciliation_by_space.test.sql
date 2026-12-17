-- AUD-06: the nightly check with Paystack, one report per Space, read only by that Space's owner and admins.
-- Own rows only (references a06-*, June 2027); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(17);

-- Space A: a1 owner, a2 admin, a3 member. Space B: b1 owner, b3 member. WMT (the account's own): w1 admin. c1 has no Space.
insert into auth.users (id, email)
select ('a0600000-0000-4000-8000-0000000000' || x)::uuid, 'a06-' || x || '@example.test' from unnest(array['a1','a2','a3','b1','b3','c1','e1']) x;
insert into public.spaces (id, slug, name) values
  ('a0600000-0000-4000-8000-00000000000a', 'a06-a', 'A06 A'), ('a0600000-0000-4000-8000-00000000000b', 'a06-b', 'A06 B'),
  ('a0600000-0000-4000-8000-00000000000c', 'a06-c', 'A06 no payments');
insert into public.memberships (space_id, user_id, role) values
  ('a0600000-0000-4000-8000-00000000000a', 'a0600000-0000-4000-8000-0000000000a1', 'owner'),
  ('a0600000-0000-4000-8000-00000000000a', 'a0600000-0000-4000-8000-0000000000a2', 'admin'),
  ('a0600000-0000-4000-8000-00000000000a', 'a0600000-0000-4000-8000-0000000000a3', 'member'),
  ('a0600000-0000-4000-8000-00000000000b', 'a0600000-0000-4000-8000-0000000000b1', 'owner'),
  ('a0600000-0000-4000-8000-00000000000b', 'a0600000-0000-4000-8000-0000000000b3', 'member'),
  ((select id from public.spaces where slug = 'wmt'), 'a0600000-0000-4000-8000-0000000000e1', 'admin');
create function pg_temp.pay(p_space text, p_user text, p_ref text) returns void language plpgsql as $$
begin
  insert into public.payments (space_id, user_id, reference, amount_kobo, status, kind)
  values (('a0600000-0000-4000-8000-00000000000' || p_space)::uuid, ('a0600000-0000-4000-8000-0000000000' || p_user)::uuid, p_ref, 500000, 'pending', 'membership');
  update public.payments set status = 'success', paid_at = '2027-06-10 10:00+00', verified_at = '2027-06-10 10:00+00' where reference = p_ref;
end $$;
select pg_temp.pay('a', 'a3', 'a06-a-matched');
select pg_temp.pay('a', 'a3', 'a06-a-amount');
select pg_temp.pay('b', 'b3', 'a06-b-ours-only');
create function pg_temp.tx(p_ref text, p_amount bigint default 500000) returns jsonb language sql as $$
  select jsonb_build_object('reference', p_ref, 'amount', p_amount, 'currency', 'NGN', 'status', 'success', 'paid_at', '2027-06-10T10:00:00Z') $$;
create temp table night as select * from public.reconcile_payments('2027-06-09 00:30+00', '2027-06-11 00:30+00',
  jsonb_build_array(pg_temp.tx('a06-a-matched'), pg_temp.tx('a06-a-amount', 400000), pg_temp.tx('a06-unknown')));
create temp table mine as select r.*, s.slug from public.payment_reconciliations r join public.spaces s on s.id = r.space_id
 where r.window_from = '2027-06-09 00:30+00';
create function pg_temp.act_as(p_user text, p_aal text default 'aal2') returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', 'a0600000-0000-4000-8000-0000000000' || p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.reads() returns text language sql as $$
  select coalesce(string_agg(s.slug, ',' order by s.slug), 'nothing') from public.payment_reconciliations r left join public.spaces s on s.id = r.space_id
   where r.window_from = '2027-06-09 00:30+00' $$;
create function pg_temp.reads_rows() returns int language sql as $$ select count(*)::int from public.payment_reconciliations where window_from = '2027-06-09 00:30+00' $$;

-- What's in them.
select is((select jsonb_array_length(missing_in_wmt) || ' ' || jsonb_array_length(missing_in_paystack) || ' ' || jsonb_array_length(amount_mismatch) || ' ' || paystack_count || ' ' || wmt_count from night),
  '1 1 1 3 3', 'AUD-06: the Worker still gets the whole account');
select is((select space_id from night), null, 'AUD-06: which belongs to no Space');
select results_eq($$ select paystack_count, wmt_count, amount_mismatch #>> '{0,reference}', jsonb_array_length(missing_in_wmt) + jsonb_array_length(missing_in_paystack), ok from mine where slug = 'a06-a' $$,
  $$ values (2, 2, 'a06-a-amount', 0, false) $$, 'AUD-06: Space A''s report has only Space A''s payments');
select results_eq($$ select paystack_count, wmt_count, missing_in_paystack #>> '{0,reference}', jsonb_array_length(missing_in_wmt) + jsonb_array_length(amount_mismatch), ok from mine where slug = 'a06-b' $$,
  $$ values (0, 1, 'a06-b-ours-only', 0, false) $$, 'AUD-06: and Space B''s only Space B''s');
select results_eq($$ select paystack_count, missing_in_wmt #>> '{0,reference}', jsonb_array_length(missing_in_paystack) + jsonb_array_length(amount_mismatch), ok from mine where slug = 'wmt' $$,
  $$ values (1, 'a06-unknown', 0, false) $$, 'AUD-06: money nobody''s payment explains goes to WMT, which holds the account');
select is((select count(*)::int from mine where slug = 'a06-c'), 0, 'AUD-06: a Space that never took a payment gets no report');
select is((select sum(paystack_count)::int || ' ' || sum(wmt_count) from mine where slug like 'a06-%' or slug = 'wmt'), '3 3', 'AUD-06: together they add up to the account');
select is((select ok from (select (public.reconcile_payments('2027-06-20', '2027-06-21', '[]')).ok) x), true, 'AUD-06: a quiet night is ok');
select is((select bool_and(ok) from public.payment_reconciliations where window_from = '2027-06-20' and space_id is not null), true, 'AUD-06: for each Space too');

-- Who reads them.
select pg_temp.act_as('a1'); select is(pg_temp.reads(), 'a06-a', 'AUD-06: Space A''s owner reads Space A''s report and no other');
select pg_temp.act_as('a2'); select is(pg_temp.reads_rows(), 1, 'AUD-06: so does its admin');
select pg_temp.act_as('b1'); select is(pg_temp.reads(), 'a06-b', 'AUD-06: Space B''s owner reads Space B''s');
select pg_temp.act_as('e1'); select is(pg_temp.reads() || ' ' || pg_temp.reads_rows(), 'wmt 1', 'AUD-06: WMT''s admin reads WMT''s, and not the whole account');
select pg_temp.act_as('a1', 'aal1'); select is(pg_temp.reads_rows(), 0, 'AUD-06: an owner without the second step reads none');
select pg_temp.act_as('a3'); select is(pg_temp.reads_rows(), 0, 'AUD-06: nor does a member');
select throws_ok($$ select public.reconcile_payments('2027-06-09', '2027-06-10', '[]') $$, '42501', null, 'AUD-06: only the Worker can run it');
reset role;
select ok(not has_function_privilege('service_role', 'private.reconcile_account(timestamptz, timestamptz, jsonb)', 'execute'), 'AUD-06: and the comparison only runs through it');
select * from finish();
rollback;
