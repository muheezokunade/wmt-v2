-- AUD2-07 (re-audit, 18 Dec): an owner changes her Space's rules only through save_owner_settings, which checks
-- the "owner settings" switch. Direct updates through the data API are refused. Own rows only (aud207-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(14);

insert into auth.users (id, email) select ('a2070000-0000-4000-8000-0000000000e' || n)::uuid, 'aud207-' || n || '@example.test' from generate_series(1, 3) n;
insert into public.spaces (id, slug, name, charging) values ('a2070000-0000-4000-8000-0000000000a1', 'aud207-one', 'Aud207 One', 'off');
insert into public.space_settings (space_id, lock_time, daily_standard_pct) values ('a2070000-0000-4000-8000-0000000000a1', '23:00', 80);
insert into public.memberships (space_id, user_id, role) values
  ('a2070000-0000-4000-8000-0000000000a1', 'a2070000-0000-4000-8000-0000000000e1', 'owner'),
  ('a2070000-0000-4000-8000-0000000000a1', 'a2070000-0000-4000-8000-0000000000e2', 'admin'),
  ('a2070000-0000-4000-8000-0000000000a1', 'a2070000-0000-4000-8000-0000000000e3', 'member');
update public.profiles set time_zone = 'Africa/Lagos' where id::text like 'a2070000-%';
-- Noon in Lagos on a quiet day: nobody's closing time is near.
select set_config('wmt.test_now', '2027-03-10 11:00:00+00', true);

-- Signed in through the data API: the authenticated role with this person's claims.
create function pg_temp.act_as(n int) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', 'a2070000-0000-4000-8000-0000000000e' || n, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  -- The older single-claim setting too, which some auth.uid() versions read.
  perform set_config('request.jwt.claim.sub', 'a2070000-0000-4000-8000-0000000000e' || n, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.setting(p_col text) returns text language plpgsql as $$
declare v text;
begin
  execute format('select %I::text from public.space_settings where space_id = %L', p_col, 'a2070000-0000-4000-8000-0000000000a1') into v;
  return v;
end $$;

-- The rights themselves: no update, insert or delete on any column, for anyone signed in or not.
select is(has_table_privilege('authenticated', 'public.space_settings', 'UPDATE'), false, 'AUD2-07: authenticated has no update on space_settings');
select is(has_any_column_privilege('authenticated', 'public.space_settings', 'UPDATE'), false, 'AUD2-07: nor on any of its columns');
select is(has_any_column_privilege('anon', 'public.space_settings', 'UPDATE'), false, 'AUD2-07: nor does anon');
select is(has_table_privilege('authenticated', 'public.space_settings', 'SELECT'), true, 'AUD2-07: members can still read their Space''s rules');

-- Switched off (as it ships): the owner can't change anything, directly or through the function.
update public.platform_flags set enabled = false where key = 'owner_settings';
select pg_temp.act_as(1);
select throws_ok($$ update public.space_settings set lock_time = '20:00' where space_id = 'a2070000-0000-4000-8000-0000000000a1' $$,
  '42501', null, 'AUD2-07: an owner''s direct update of the closing time is refused');
select throws_ok($$ update public.space_settings set slept_off = false, miss_notes_whatsapp = false where space_id = 'a2070000-0000-4000-8000-0000000000a1' $$,
  '42501', null, 'AUD2-07: so is a direct update of I slept off and WhatsApp notes (columns granted one by one before)');
select throws_ok($$ update public.space_settings set salah_built_in = true, quiet_start = '22:00' where space_id = 'a2070000-0000-4000-8000-0000000000a1' $$,
  '42501', null, 'AUD2-07: and of built-in prayers and quiet hours');
select throws_ok($$ select public.save_owner_settings('a2070000-0000-4000-8000-0000000000a1', '{"lock_time": "20:00"}') $$,
  'PT503', 'feature_paused', 'AUD2-07: through the function, it''s refused while owner settings is switched off');
reset role;
select is(pg_temp.setting('lock_time'), '23:00:00', 'AUD2-07: the closing time is unchanged');

-- Switched on: the function works for the owner, and only for her.
update public.platform_flags set enabled = true where key = 'owner_settings';
select pg_temp.act_as(1);
select lives_ok($$ select public.save_owner_settings('a2070000-0000-4000-8000-0000000000a1', '{"lock_time": "22:00"}') $$,
  'AUD2-07: switched on, the owner changes the closing time through save_owner_settings');
select throws_ok($$ update public.space_settings set lock_time = '20:00' where space_id = 'a2070000-0000-4000-8000-0000000000a1' $$,
  '42501', null, 'AUD2-07: switched on, a direct update is still refused');
reset role;
select is(pg_temp.setting('lock_time'), '22:00:00', 'AUD2-07: the change through the function stands');
select ok(exists (select 1 from public.audit_log
                   where space_id = 'a2070000-0000-4000-8000-0000000000a1' and action = 'space_settings.update'
                     and actor_id = 'a2070000-0000-4000-8000-0000000000e1' and details -> 'changed' -> 'lock_time' ->> 'to' = '22:00:00'),
  'AUD2-07: and is in the audit log with who made it');
select pg_temp.act_as(2);
select throws_ok($$ update public.space_settings set lock_time = '21:00' where space_id = 'a2070000-0000-4000-8000-0000000000a1' $$,
  '42501', null, 'AUD2-07: an admin''s direct update is refused too');
reset role;

select * from finish();
rollback;
