-- AUD2-08: a missing all-Spaces switch row means off, for every platform switch. Synthetic; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(9);

create temp table aud08_keys as
select m[1] as key
  from pg_constraint c, regexp_matches(pg_get_constraintdef(c.oid), '''([a-z0-9_]+)''', 'g') m
 where c.conname = 'platform_flags_key_check' and c.conrelid = 'public.platform_flags'::regclass;
insert into auth.users (id, email) values ('a2080000-0000-4000-8000-0000000000e1', 'aud08-owner@example.test');
insert into public.spaces (id, slug, name) values ('a2080000-0000-4000-8000-000000000001', 'aud08', 'AUD2-08, disposable');
insert into public.memberships (space_id, user_id, role) values ('a2080000-0000-4000-8000-000000000001', 'a2080000-0000-4000-8000-0000000000e1', 'owner');

-- Today, nothing that works stops.
select is(public.feature_enabled('payments_checkout', 'a2080000-0000-4000-8000-000000000001'), true, 'AUD2-08: checkouts stay on (they now have a row saying so)');
select is(public.feature_enabled('file_uploads', 'a2080000-0000-4000-8000-000000000001'), true, 'AUD2-08: uploads stay on');
select is((select count(*)::int from public.platform_flags where key in ('payments_checkout', 'file_uploads') and enabled), 2,
  'AUD2-08: both emergency stops have a row saying on');

-- Every row deleted: every switch is off, for every Space and for none.
delete from public.platform_flags;
select is((select count(*)::int from aud08_keys k where public.feature_enabled(k.key, null)), 0,
  'AUD2-08: with every all-Spaces row deleted, no switch is on for the platform');
select is((select count(*)::int from aud08_keys k where public.feature_enabled(k.key, 'a2080000-0000-4000-8000-000000000001')), 0,
  'AUD2-08: nor for a Space');
insert into public.feature_flags (space_id, key, enabled, reason) select 'a2080000-0000-4000-8000-000000000001', key, true, 'AUD2-08 probe' from aud08_keys;
select is((select count(*)::int from aud08_keys k where public.feature_enabled(k.key, 'a2080000-0000-4000-8000-000000000001')), 0,
  'AUD2-08: even where the Space''s own row says on');
delete from public.feature_flags where space_id = 'a2080000-0000-4000-8000-000000000001';
select ok((select count(*) from aud08_keys) >= 12, 'AUD2-08: every allowed switch was checked');

-- An owner can't turn a switch on for her Space where it has no all-Spaces row.
select set_config('request.jwt.claims', json_build_object('sub', 'a2080000-0000-4000-8000-0000000000e1', 'role', 'authenticated')::text, true);
set local role authenticated;
select throws_ok($$ select public.set_feature_flag('a2080000-0000-4000-8000-000000000001', 'payments_checkout', true, 'turning it on') $$,
  '42501', 'platform_paused', 'AUD2-08: an owner can''t switch on what has no all-Spaces row');
select lives_ok($$ select public.set_feature_flag('a2080000-0000-4000-8000-000000000001', 'payments_checkout', false, 'turning it off') $$,
  'AUD2-08: she can still switch it off for her Space');
reset role;

select * from finish();
rollback;
