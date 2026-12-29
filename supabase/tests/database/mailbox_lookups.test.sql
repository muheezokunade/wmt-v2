-- SIGNUP-NEXT, second step (Reviewer #830 14:04): the WhatsApp-number lookups and Sign-ups find a place saved with Gmail's
-- dots under the account's other spelling; when two accounts share a mailbox only the exact spelling matches, so a number
-- never shows on two people. Made-up addresses (zz.wmt.fixture...), synthetic accounts only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(12);

create function pg_temp.u(p text) returns uuid language sql as $$ select ('1f000000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.number(p text) returns text language plpgsql as $$
declare v text;
begin
  perform pg_temp.as_user(pg_temp.u('01'));
  v := public.member_whatsapp('1f000000-0000-4000-8000-0000000000a0', pg_temp.u(p)) ->> 'whatsapp';
  execute 'reset role';
  return v;
end $$;
create function pg_temp.members() returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.as_user(pg_temp.u('01'));
  v := public.admin_members('1f000000-0000-4000-8000-0000000000a0', true);
  execute 'reset role';
  return v;
end $$;
grant execute on all functions in schema pg_temp to authenticated;

-- 01 the owner. 11 saved as zz.wmt.lookup.one@gmail.com, signed in without the dots. 21 and 22 share one mailbox (two
-- spellings, two accounts); the place was saved as 21's spelling. 31 is not Gmail: dots count.
insert into auth.users (id, email) values
  (pg_temp.u('01'), 'zz-owner@example.test'),
  (pg_temp.u('11'), 'zzwmtlookupone@gmail.com'),
  (pg_temp.u('21'), 'zz.wmt.lookup.two@gmail.com'),
  (pg_temp.u('22'), 'zzwmtlookuptwo@gmail.com'),
  (pg_temp.u('31'), 'zzwmtlookupthree@example.test');
update public.profiles set first_name = 'Made-up' where id in (select pg_temp.u(x) from unnest(array['01','11','21','22','31']) x);
insert into public.spaces (id, slug, name) values ('1f000000-0000-4000-8000-0000000000a0', 'zz-lookups', 'Made-up group');
insert into public.memberships (space_id, user_id, role)
select '1f000000-0000-4000-8000-0000000000a0', pg_temp.u(x), (case x when '01' then 'owner' else 'member' end)::public.space_role
  from unnest(array['01','11','21','22','31']) x;
insert into public.website_registrations (space_id, season, first_name, email, whatsapp, focus) values
  ('1f000000-0000-4000-8000-0000000000a0', 'zz', 'Made-up', 'zz.wmt.lookup.one@gmail.com', '0801 111 1111', '{faith}'),
  ('1f000000-0000-4000-8000-0000000000a0', 'zz', 'Made-up', 'zz.wmt.lookup.two@gmail.com', '0802 222 2222', '{faith}'),
  ('1f000000-0000-4000-8000-0000000000a0', 'zz', 'Made-up', 'zz.wmt.lookup.three@example.test', '0803 333 3333', '{faith}');

select ok(private.place_matches('zz.wmt.lookup.one@gmail.com', 'ZzWmtLookupOne@gmail.com'), 'one account for the mailbox: the other spelling matches');
select ok(private.place_matches('zz.wmt.lookup.two@gmail.com', 'zz.wmt.lookup.two@gmail.com'), 'two accounts share a mailbox: the exact spelling matches');
select ok(not private.place_matches('zz.wmt.lookup.two@gmail.com', 'zzwmtlookuptwo@gmail.com'), 'and the other spelling doesn''t');
select ok(not private.place_matches('zz.wmt.lookup.three@example.test', 'zzwmtlookupthree@example.test'), 'outside Gmail the dots count');

select is(pg_temp.number('11'), '+2348011111111', 'member_whatsapp: the number given on the Join form, under the other spelling');
select is(pg_temp.number('21'), '+2348022222222', 'two accounts, one mailbox: the exact spelling has the number');
select is(pg_temp.number('22'), null, 'and the other account never shows it');
select is(pg_temp.number('31'), null, 'outside Gmail, another spelling has no number');
select is((select count(*) from jsonb_array_elements(pg_temp.members()) m where m->>'whatsapp' = '+2348022222222'), 1::bigint,
  'admin_members: a number shows on one person only');

create function pg_temp.signups() returns jsonb language plpgsql as $$
declare v jsonb;
begin
  perform pg_temp.as_user(pg_temp.u('01'));
  v := to_jsonb(public.admin_season_signups('1f000000-0000-4000-8000-0000000000a0'));
  execute 'reset role';
  return v;
end $$;
grant execute on function pg_temp.signups() to authenticated;
select is((select jsonb_object_agg(x->>'email', x->'joined') from jsonb_array_elements(pg_temp.signups()) x),
  jsonb_build_object('zz.wmt.lookup.one@gmail.com', true, 'zz.wmt.lookup.two@gmail.com', true, 'zz.wmt.lookup.three@example.test', false),
  'Sign-ups: a place saved with dots shows as joined for the other spelling; outside Gmail the dots count');

-- Reviewer 16:12: the mailbox index runs private.mailbox as whoever saves, and service_role may save places directly.
set local role service_role;
select lives_ok($$ insert into public.website_registrations (space_id, season, first_name, email, whatsapp, focus)
  values ('1f000000-0000-4000-8000-0000000000a0', 'zz', 'Made-up', 'zz.wmt.lookup.four@gmail.com', '0804 444 4444', '{faith}') $$,
  'service_role saves a place');
select lives_ok($$ update public.website_registrations set email = 'zz.wmt.lookup.five@gmail.com' where email = 'zz.wmt.lookup.four@gmail.com' $$,
  'and changes its email');
reset role;

select * from finish();
rollback;
