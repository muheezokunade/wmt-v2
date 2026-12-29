-- SIGNUP-NEXT (Reviewer #830 10:30): a place saved with Gmail dots (or googlemail.com) is found when Google gives back another
-- spelling; one mailbox never becomes two memberships; other addresses keep matching by spelling only. Made-up addresses
-- (zz.wmt.fixture...), synthetic accounts only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(12);

insert into public.spaces (slug, name) values ('wmt', 'We Move Tomorrow') on conflict (slug) do nothing;
insert into public.space_settings (space_id) select id from public.spaces where slug = 'wmt' on conflict do nothing;
update public.space_settings set open_seasons = array_append(array_remove(open_seasons, '2096'), '2096') where space_id = (select id from public.spaces where slug = 'wmt');
update public.space_settings set open_seasons = array_remove(open_seasons, '2096') where space_id <> (select id from public.spaces where slug = 'wmt');
update public.spaces set status = 'active' where slug = 'wmt';
select set_config('gm.wmt', (select id::text from public.spaces where slug = 'wmt'), false);

-- The place was saved as zz.wmt.fixture.one@gmail.com; the account Google gives back is zzwmtfixtureone@gmail.com.
-- Two spellings of a second mailbox, each signed in (a code, then Google): only one may join.
insert into auth.users (id, email, email_confirmed_at) values
  ('1e000000-0000-4000-8000-0000000000a1', 'ZzWmtFixtureOne@gmail.com', now()),
  ('1e000000-0000-4000-8000-0000000000a2', 'zz.wmt.fixture.two@googlemail.com', now()),
  ('1e000000-0000-4000-8000-0000000000a3', 'zzwmtfixturetwo@gmail.com', now()),
  ('1e000000-0000-4000-8000-0000000000a4', 'zzwmtfixturethree@example.test', now());
insert into public.website_registrations (space_id, season, first_name, email, whatsapp, focus)
select current_setting('gm.wmt')::uuid, '2096', n, e, '+2348012345678', array['Study']
  from (values ('Fixture', 'zz.wmt.fixture.one@gmail.com'), ('Fixture', 'zz.wmt.fixture.two@gmail.com'),
               ('Fixture', 'zz.wmt.fixture.three@example.test')) v (n, e);

create function pg_temp.join(p text) returns uuid language plpgsql as $$
declare v uuid;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '1e000000-0000-4000-8000-0000000000' || p, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  v := public.join_open_season('2096');
  execute 'reset role';
  return v;
end $$;
grant execute on all functions in schema pg_temp to authenticated;

-- private.mailbox, as the app's sameMailbox.
select is(private.mailbox(' Zz.Wmt.Fixture.One@GMail.com '), 'zzwmtfixtureone@gmail.com', 'Gmail: lower case, trimmed, the dots gone');
select is(private.mailbox('zz.wmt.fixture.one@googlemail.com'), 'zzwmtfixtureone@gmail.com', 'googlemail.com is gmail.com');
select is(private.mailbox('zz.wmt.fixture@example.test'), 'zz.wmt.fixture@example.test', 'any other address keeps its dots');
select is(private.mailbox('zz.wmt+tag@gmail.com'), 'zzwmt+tag@gmail.com', 'a +tag stays as it is');
select ok(not has_function_privilege('authenticated', 'private.mailbox(text)', 'execute'), 'only the database uses it');

-- The place is found under another spelling.
select is(pg_temp.join('a1'), current_setting('gm.wmt')::uuid, 'saved with dots, signed in without: joined');
select is((select first_name from public.profiles where id = '1e000000-0000-4000-8000-0000000000a1'), 'Fixture', 'and the welcome starts with the place''s first name');
select is(pg_temp.join('a1'), current_setting('gm.wmt')::uuid, 'a second call is still fine (already in)');

-- One mailbox, two accounts: the first joins, the second is refused.
select is(pg_temp.join('a2'), current_setting('gm.wmt')::uuid, 'googlemail.com with dots: joined');
select throws_ok($$ select pg_temp.join('a3') $$, 'P0001', 'other_account', 'the same mailbox, another account: refused, never a second membership');
select is((select count(*) from public.memberships m where m.space_id = current_setting('gm.wmt')::uuid
             and m.user_id in ('1e000000-0000-4000-8000-0000000000a2', '1e000000-0000-4000-8000-0000000000a3')), 1::bigint, 'one membership for the mailbox');

-- Other addresses: spelling only, as before.
select throws_ok($$ select pg_temp.join('a4') $$, 'P0001', 'place_needed', 'outside Gmail the dots count: no place for that spelling');

select * from finish();
rollback;
