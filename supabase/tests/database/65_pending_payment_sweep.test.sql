-- PAY-08 (audit, 6 Dec): the sweep sees pending payments started 2 to 30 minutes ago, and only those.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(2);

insert into auth.users (id, email) values ('f6500000-0000-4000-8000-0000000000e1', 'sweep@example.test');
insert into public.spaces (id, slug, name) values ('f6500000-0000-4000-8000-0000000000a1', 'p65-sweep', 'Sweep');
insert into public.space_settings (space_id) values ('f6500000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id) values ('f6500000-0000-4000-8000-0000000000a1', 'f6500000-0000-4000-8000-0000000000e1');
select set_config('wmt.test_now', '2027-03-10 12:00+00', true);
insert into public.payments (space_id, user_id, reference, amount_kobo, currency, kind, status, created_at)
select 'f6500000-0000-4000-8000-0000000000a1', 'f6500000-0000-4000-8000-0000000000e1', ref, 500000, 'NGN', 'membership', st::public.payment_status, at::timestamptz
  from (values ('wmt_just_now', 'pending', '2027-03-10 11:59+00'), ('wmt_five_min', 'pending', '2027-03-10 11:55+00'),
               ('wmt_hour_ago', 'pending', '2027-03-10 11:00+00'), ('wmt_failed', 'failed', '2027-03-10 11:55+00')) v(ref, st, at);

select results_eq($$ select reference from public.pending_payments_to_verify(20) $$, $$ values ('wmt_five_min'::text) $$,
  'only a pending payment started 2 to 30 minutes ago (not one just started, one an hour old, or a failed one)');
select ok(not has_function_privilege('authenticated', 'public.pending_payments_to_verify(integer)', 'execute'), 'members can''t call it');

select * from finish();
rollback;
