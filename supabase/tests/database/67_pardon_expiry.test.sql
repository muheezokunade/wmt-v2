-- Dec-54: an undecided pardon expires after 7 days as not granted, the sponsor gets 10 coins back, people are told.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(4);
-- The restore test runs this on a copy of a live group too: only this test's requests count. Rolls back.
delete from public.pardon_requests;

insert into auth.users (id, email)
select ('d6700000-0000-4000-8000-0000000000' || x)::uuid, 'd67-' || x || '@example.test' from unnest(array['e1', 'e2', 'c1', 'c2', 'c3']) x;
insert into public.spaces (id, slug, name) values ('d6700000-0000-4000-8000-0000000000a1', 'd67-expiry', 'Expiry');
insert into public.space_settings (space_id) values ('d6700000-0000-4000-8000-0000000000a1');
insert into public.memberships (space_id, user_id) select 'd6700000-0000-4000-8000-0000000000a1', id from auth.users where id::text like 'd6700000-%';
insert into public.pardon_reviewers (space_id, user_id)
select 'd6700000-0000-4000-8000-0000000000a1', ('d6700000-0000-4000-8000-0000000000' || x)::uuid from unnest(array['c1', 'c2', 'c3']) x;
insert into public.pardon_requests (id, space_id, member_id, day, requested_by, created_at) values
  ('d6700000-0000-4000-8000-0000000000f1', 'd6700000-0000-4000-8000-0000000000a1', 'd6700000-0000-4000-8000-0000000000e1', '2026-11-20',
   'd6700000-0000-4000-8000-0000000000e2', now() - interval '8 days'),
  ('d6700000-0000-4000-8000-0000000000f2', 'd6700000-0000-4000-8000-0000000000a1', 'd6700000-0000-4000-8000-0000000000e1', '2026-11-28',
   'd6700000-0000-4000-8000-0000000000e2', now() - interval '2 days');

select is(private.expire_pardons(), 1, 'only the request older than 7 days expires');
select is((select status from public.pardon_requests where id = 'd6700000-0000-4000-8000-0000000000f1'), 'rejected', 'as not granted');
select is((select sum(amount)::int from public.coin_ledger where user_id = 'd6700000-0000-4000-8000-0000000000e2'), 10, 'the sponsor gets 10 coins back');
select is((select count(*)::int from public.notifications where dedupe_key like 'pardon-expired:d6700000-0000-4000-8000-0000000000f1:%'), 5,
  'the member, the sponsor and the three panel members are told');

select * from finish();
rollback;
