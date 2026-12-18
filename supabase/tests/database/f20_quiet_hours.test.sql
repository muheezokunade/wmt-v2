-- F-20 part 3 (#273): each Space sets its own quiet hours. Before, every Space held non-urgent
-- reminders from 23:30 to 05:00 local, whatever its members' days look like.
--
--   Space A  Lagos (UTC+1)    default quiet hours, 23:30 to 05:00
--   Space Q  Karachi (UTC+5)  quiet 21:00 to 07:00 (an early-night community)
--   Space R  UTC              quiet 13:00 to 15:00 only (an afternoon rest, nothing at night)
--   Space S  UTC              no quiet hours (start = end)
--
-- The fixtures set quiet hours in DO blocks that skip a missing column, so the run before the fix
-- reports failing checks instead of stopping.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;

select plan(9);

insert into auth.users (id, email)
select ('f2200000-0000-4000-8000-0000000000' || s || r)::uuid, 'f22-' || s || r || '@example.test'
  from unnest(array['a', 'b', 'c', 'd']) s, unnest(array['1', '3']) r;   -- 1 owner, 3 member

insert into public.spaces (id, slug, name) values
  ('f2200000-0000-4000-8000-00000000000a', 'f22-lagos', 'F22 Lagos'),
  ('f2200000-0000-4000-8000-00000000000b', 'f22-karachi', 'F22 Karachi'),
  ('f2200000-0000-4000-8000-00000000000c', 'f22-rest', 'F22 Rest'),
  ('f2200000-0000-4000-8000-00000000000d', 'f22-always', 'F22 Always');
insert into public.space_settings (space_id, default_time_zone, use_member_time_zone) values
  ('f2200000-0000-4000-8000-00000000000a', 'Africa/Lagos', false),
  ('f2200000-0000-4000-8000-00000000000b', 'Asia/Karachi', false),
  ('f2200000-0000-4000-8000-00000000000c', 'UTC', false),
  ('f2200000-0000-4000-8000-00000000000d', 'UTC', false);
insert into public.memberships (space_id, user_id, role)
select ('f2200000-0000-4000-8000-00000000000' || s)::uuid, ('f2200000-0000-4000-8000-0000000000' || s || r)::uuid,
       (case r when '1' then 'owner' else 'member' end)::public.space_role
  from unnest(array['a', 'b', 'c', 'd']) s, unnest(array['1', '3']) r;

do $$
begin
  execute $q$ update public.space_settings set quiet_start = '21:00', quiet_end = '07:00' where space_id = 'f2200000-0000-4000-8000-00000000000b' $q$;
  execute $q$ update public.space_settings set quiet_start = '13:00', quiet_end = '15:00' where space_id = 'f2200000-0000-4000-8000-00000000000c' $q$;
  execute $q$ update public.space_settings set quiet_start = '00:00', quiet_end = '00:00' where space_id = 'f2200000-0000-4000-8000-00000000000d' $q$;
exception when undefined_column then null;
end $$;

create function pg_temp.u(p text) returns uuid language sql as $$ select ('f2200000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.sp(p text) returns uuid language sql as $$ select ('f2200000-0000-4000-8000-00000000000' || p)::uuid $$;
-- When a non-urgent reminder made at p_at for a Space's member would go out.
create function pg_temp.release(p text, p_at text) returns timestamptz language sql security definer as $$
  select private.after_quiet_hours(pg_temp.sp(p), pg_temp.u(p || '3'), p_at::timestamptz)
$$;
create function pg_temp.act_as(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.quiet_start(p text) returns text language plpgsql security definer as $$
declare v text;
begin
  execute 'select quiet_start::text from public.space_settings where space_id = $1' into v using pg_temp.sp(p);
  return v;
exception when undefined_column then return null;
end $$;

-- 1. Default quiet hours are kept for a Space that sets none ------------------------------------------
select is(pg_temp.release('a', '2027-03-10 22:45+00'), '2027-03-11 04:00+00'::timestamptz,
  'Lagos, 23:45 local: held until 05:00, as before');

-- 2. An early-night Space: 21:00 to 07:00 Karachi time ----------------------------------------------
select is(pg_temp.release('b', '2027-03-10 16:30+00'), '2027-03-11 02:00+00'::timestamptz,
  'Karachi, 21:30 local: held until 07:00 the next morning');
select is(pg_temp.release('b', '2027-03-11 01:30+00'), '2027-03-11 02:00+00'::timestamptz,
  'Karachi, 06:30 local: still quiet, held until 07:00');

-- 3. A daytime-only quiet window ------------------------------------------------------------------
select is(pg_temp.release('c', '2027-03-10 13:30+00'), '2027-03-10 15:00+00'::timestamptz,
  'the afternoon-rest Space holds a 13:30 reminder until 15:00');
select is(pg_temp.release('c', '2027-03-10 23:45+00'), '2027-03-10 23:45+00'::timestamptz,
  'and sends at 23:45, since it has no night quiet hours');

-- 4. No quiet hours at all ------------------------------------------------------------------------
select is(pg_temp.release('d', '2027-03-10 02:00+00'), '2027-03-10 02:00+00'::timestamptz,
  'a Space with no quiet hours sends at 02:00');

-- 5. The reminders job uses them --------------------------------------------------------------------
select set_config('wmt.test_now', '2027-03-10 16:30+00', true);   -- 21:30 in Karachi
select private.queue_notification(pg_temp.sp('b'), pg_temp.u('b3'), 'nudge', 'Still time today', 'Test', '/today', 'f22-test');
select is((select send_after from public.notifications where user_id = pg_temp.u('b3') and dedupe_key = 'f22-test'),
  '2027-03-11 02:00+00'::timestamptz, 'a reminder queued at 21:30 in Karachi waits for that Space''s 07:00');

-- 6. Nobody changes them straight through the data API (AUD2-07) ------------------------------------------------
select pg_temp.act_as('b1');
select throws_ok($$ update public.space_settings set quiet_start = '22:00' where space_id = 'f2200000-0000-4000-8000-00000000000b' $$,
  '42501', null, 'AUD2-07: not even the owner changes quiet hours straight through the data API');
select pg_temp.act_as('b3');
do $$
begin
  execute $q$ update public.space_settings set quiet_start = '01:00' where space_id = 'f2200000-0000-4000-8000-00000000000b' $q$;
exception when undefined_column or insufficient_privilege then null;
end $$;
reset role;
select is(pg_temp.quiet_start('b'), '21:00:00', 'a member''s change does nothing either');

select * from finish();
rollback;
