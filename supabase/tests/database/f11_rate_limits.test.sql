-- F-11 (#264): per-member and per-address limits. On main nothing stops a member uploading file after
-- file, starting checkout after checkout, or anyone walking certificate codes. The limits live in
-- private.rate_limit_rules; a refusal is SQLSTATE PT429, which PostgREST answers as HTTP 429.
-- Synthetic users only.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(9);

insert into auth.users (id, email)
select ('f1100000-0000-4000-8000-0000000000' || x)::uuid, 'f11-' || x || '@example.test'
  from unnest(array['c1', 'c2', 'c3']) x;
insert into public.spaces (id, slug, name) values ('f1100000-0000-4000-8000-0000000000aa', 'f11-limits', 'F11');
insert into public.memberships (space_id, user_id, role)
select 'f1100000-0000-4000-8000-0000000000aa', id, 'member' from auth.users where id::text like 'f1100000-%';

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'f1100000-0000-4000-8000-0000000000' || p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
-- AUD-02: uploads are recorded by the files Worker for the member (the limit counts per owner).
create function pg_temp.upload(p_user text) returns void language sql as $$
  select public.create_uploaded_file(gen_random_uuid(), ('f1100000-0000-4000-8000-0000000000' || p_user)::uuid,
    'f1100000-0000-4000-8000-0000000000aa', 'donation_proof', 'image/jpeg', 1000, null)
$$;
create function pg_temp.start_checkout(p_user text) returns void language sql as $$
  insert into public.payments (space_id, user_id, reference, amount_kobo, kind, status)
  values ('f1100000-0000-4000-8000-0000000000aa', ('f1100000-0000-4000-8000-0000000000' || p_user)::uuid,
          'f11_' || replace(gen_random_uuid()::text, '-', ''), 500000, 'membership', 'pending')
$$;

-- Uploads: 30 an hour per member ------------------------------------------------------------------
select lives_ok($$ select pg_temp.upload('c1') from generate_series(1, 30) $$, 'a member uploads 30 files in an hour');
select throws_ok($$ select pg_temp.upload('c1') $$, 'PT429', 'slow_down', 'the 31st upload in the hour is refused with 429');
select lives_ok($$ select pg_temp.upload('c2') $$, 'another member is not held back by the first');

-- Checkout: 10 pending payments an hour per member --------------------------------------------
select lives_ok($$ select pg_temp.start_checkout('c1') from generate_series(1, 10) $$, 'a member starts 10 checkouts in an hour');
select throws_ok($$ select pg_temp.start_checkout('c1') $$, 'PT429', 'slow_down', 'the 11th checkout start in the hour is refused with 429');

-- Certificate checks: 20 a minute per address, as anon ----------------------------------------
select set_config('request.headers', '{"x-forwarded-for": "203.0.113.9"}', true);
set local role anon;
select lives_ok($$ select public.verify_certificate('WMT-AAAA-' || lpad(n::text, 2, 'Q')) from generate_series(1, 20) n $$,
  'one address checks 20 codes in a minute');
select throws_ok($$ select public.verify_certificate('WMT-AAAA-ZZ') $$, 'PT429', 'slow_down',
  'the 21st check from that address in the minute is refused with 429');
reset role;

-- The limits are config: a lower limit applies at once ----------------------------------------
select lives_ok($$ update private.rate_limit_rules set max_hits = 1 where name = 'file_upload_member' $$,
  'the upload limit is changed in private.rate_limit_rules');
select throws_ok($$ select pg_temp.upload('c3') from generate_series(1, 2) $$, 'PT429', 'slow_down',
  'with a limit of 1, a second upload is refused');
reset role;

select * from finish();
rollback;
