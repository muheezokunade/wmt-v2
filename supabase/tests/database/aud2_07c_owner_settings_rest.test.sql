-- AUD2-07c: save_owner_settings takes the rest of what an owner may change (time zone, quiet hours, built-in prayers,
-- the other modules), owner only and behind its switch. Own rows only (aud207c-*); rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(16);

insert into auth.users (id, email) select ('a207c000-0000-4000-8000-0000000000e' || n)::uuid, 'aud207c-' || n || '@example.test' from generate_series(1, 3) n;
insert into public.spaces (id, slug, name, charging) values ('a207c000-0000-4000-8000-0000000000a1', 'aud207c-one', 'Aud207c One', 'off');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone, lock_time) values ('a207c000-0000-4000-8000-0000000000a1', 'Africa/Lagos', false, '23:00');
insert into public.memberships (space_id, user_id, role, created_at) values
  ('a207c000-0000-4000-8000-0000000000a1', 'a207c000-0000-4000-8000-0000000000e1', 'owner', '2027-03-01 12:00+00'),
  ('a207c000-0000-4000-8000-0000000000a1', 'a207c000-0000-4000-8000-0000000000e2', 'admin', '2027-03-01 12:00+00'),
  ('a207c000-0000-4000-8000-0000000000a1', 'a207c000-0000-4000-8000-0000000000e3', 'member', '2027-03-01 12:00+00');
update public.profiles set time_zone = 'Africa/Lagos' where id::text like 'a207c000-%';
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', 'a207c000-0000-4000-8000-0000000000e' || n, 'role', 'authenticated', 'aal', 'aal2')::text, true),
         set_config('request.jwt.claim.sub', 'a207c000-0000-4000-8000-0000000000e' || n, true) $$;
create function pg_temp.save(p jsonb) returns jsonb language sql as $$ select public.save_owner_settings('a207c000-0000-4000-8000-0000000000a1', p) $$;
create function pg_temp.got(p_col text) returns text language plpgsql as $$
declare v text;
begin
  execute format('select %I::text from public.space_settings where space_id = %L', p_col, 'a207c000-0000-4000-8000-0000000000a1') into v;
  return v;
end $$;
-- Noon in Lagos on a quiet day: nobody's closing time is near.
select set_config('wmt.test_now', '2027-03-10 11:00:00+00', true);

-- Switched off (as it ships): refused.
update public.platform_flags set enabled = false where key = 'owner_settings';
select pg_temp.act_as(1);
select throws_ok($$ select pg_temp.save('{"quiet_start": "22:00"}') $$, 'PT503', 'feature_paused', 'AUD2-07c: switched off, quiet hours can''t be changed');
select is(pg_temp.got('quiet_start'), '23:30:00', 'AUD2-07c: and they stay as they were');

-- Switched on: each of them, through the function.
update public.platform_flags set enabled = true where key = 'owner_settings';
select lives_ok($$ select pg_temp.save('{"quiet_start": "22:00", "quiet_end": "06:00"}') $$, 'AUD2-07c: the owner changes quiet hours');
select is(pg_temp.got('quiet_start') || ' ' || pg_temp.got('quiet_end'), '22:00:00 06:00:00', 'AUD2-07c: and they stand');
select lives_ok($$ select pg_temp.save('{"default_time_zone": "Europe/London", "use_member_time_zone": true}') $$, 'AUD2-07c: the time zone, and whether members keep their own');
select is(pg_temp.got('default_time_zone') || ' ' || pg_temp.got('use_member_time_zone'), 'Europe/London true', 'AUD2-07c: both stand');
select throws_ok($$ select pg_temp.save('{"default_time_zone": "Mars/Olympus"}') $$, '22023', 'bad_change', 'AUD2-07c: a time zone that isn''t real is refused');
select throws_ok($$ select pg_temp.save('{"default_time_zone": 5}') $$, '22023', 'bad_change', 'AUD2-07c: so is one that isn''t text');
select lives_ok($$ select pg_temp.save('{"salah_built_in": true, "module_community": false, "module_seasons": false, "module_shop": false, "module_certificates": false}') $$,
  'AUD2-07c: built-in prayers and the other modules');
select is(pg_temp.got('salah_built_in') || ' ' || pg_temp.got('module_community') || ' ' || pg_temp.got('module_seasons') || ' ' || pg_temp.got('module_shop') || ' ' || pg_temp.got('module_certificates'),
  'true false false false false', 'AUD2-07c: all stand');
select is((select x -> 'settings' ->> 'quiet_start' from (select public.owner_settings('a207c000-0000-4000-8000-0000000000a1') x) y), '22:00',
  'AUD2-07c: the settings page reads them back');
select ok(exists (select 1 from public.audit_log where space_id = 'a207c000-0000-4000-8000-0000000000a1' and action = 'space_settings.update'
                   and actor_id = 'a207c000-0000-4000-8000-0000000000e1' and details -> 'changed' ? 'default_time_zone'),
  'AUD2-07c: the change is in the audit log with who made it');
select throws_ok($$ select pg_temp.save('{"weekly_review": true}') $$, '22023', 'bad_change', 'AUD2-07c: what an owner may not change is still refused');

-- A new time zone moves the closing time, so it's refused when it would close or reopen someone's day now.
select pg_temp.save('{"default_time_zone": "Africa/Lagos", "use_member_time_zone": false}');
select set_config('wmt.test_now', '2027-03-10 21:30:00+00', true);   -- 22:30 in Lagos: today still open; already 01:30 in Dubai
select throws_ok($$ select pg_temp.save('{"default_time_zone": "Asia/Dubai"}') $$, '22023', 'closing_now', 'AUD2-07c: not a time zone that would close today now');
select is(pg_temp.got('default_time_zone'), 'Africa/Lagos', 'AUD2-07c: so it stays');

-- Owner only.
select pg_temp.act_as(2);
select throws_ok($$ select pg_temp.save('{"quiet_start": "21:00"}') $$, '42501', 'not_allowed', 'AUD2-07c: an admin can''t change them');

select * from finish();
rollback;
