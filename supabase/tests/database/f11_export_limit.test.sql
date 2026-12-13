-- F-11 (#264): "Download my data" reads every member table in one call. On main a member can call
-- export_my_data as often as they like, and each "Delete my account" press adds another audit row.
-- The export limit lives in private.rate_limit_rules; a refusal is SQLSTATE PT429 (HTTP 429).
-- Synthetic users only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(7);

insert into auth.users (id, email)
select ('f1120000-0000-4000-8000-0000000000' || x)::uuid, 'f11-export-' || x || '@example.test'
  from unnest(array['e1', 'e2', 'e3']) x;

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'f1120000-0000-4000-8000-0000000000' || p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

-- The limit is config, and PostgREST can count it ----------------------------------------------
select results_eq(
  $$ select max_hits, period_seconds from private.rate_limit_rules where name = 'data_export_member' $$,
  $$ values (5, 3600) $$,
  'the export limit is 5 an hour per member, kept in private.rate_limit_rules');
select is(
  (select provolatile::text from pg_proc where oid = 'public.export_my_data()'::regprocedure), 'v',
  'export_my_data is volatile, because PostgREST runs stable functions read-only and the count is a write');

-- Exports: 5 an hour per member ----------------------------------------------------------------
select pg_temp.act_as('e1');
select lives_ok($$ select public.export_my_data() from generate_series(1, 5) $$, 'a member downloads their data 5 times in an hour');
select throws_ok($$ select public.export_my_data() $$, 'PT429', 'slow_down', 'the 6th download in the hour is refused with 429');
select pg_temp.act_as('e2');
select lives_ok($$ select public.export_my_data() $$, 'another member is not held back by the first');

-- Asking for deletion again adds no second audit row --------------------------------------------
select pg_temp.act_as('e3');
select public.request_account_deletion();
select public.request_account_deletion();
select public.request_account_deletion();
reset role;
select is(
  (select count(*)::int from public.audit_log
    where action = 'account.deletion_requested' and actor_id = 'f1120000-0000-4000-8000-0000000000e3'),
  1, 'three deletion requests leave one audit row');
select isnt(
  (select deletion_requested_at from public.profiles where id = 'f1120000-0000-4000-8000-0000000000e3'),
  null, 'the deletion request is recorded');

select * from finish();
rollback;
