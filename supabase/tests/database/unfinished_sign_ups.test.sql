-- UNFINISHED-SIGN-UPS (Reviewer, #830 26 Dec 09:10): Who signed up says where each person stopped, after an hour's grace,
-- and never for anyone deactivated or moved from the old app. Made-up people in WMT's group (created here if it isn't
-- there; on a copy that has it, its own owner reads the list and only this test's rows are counted). Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(19);
create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('0f100000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid $$;
create function pg_temp.act_as_id(p uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.act_as(p text) returns void language sql as $$ select pg_temp.act_as_id(pg_temp.u(p)) $$;
select set_config('wmt.test_now', '2026-12-26 12:00+00', true);

insert into public.spaces (id, slug, name) values (pg_temp.u('a0'), 'wmt', 'We Move Tomorrow') on conflict (slug) do nothing;
create temp table wmt as select id from public.spaces where slug = 'wmt';
-- One owner per group (memberships_one_owner): the group's own, if it has one.
create temp table boss as select coalesce((select m.user_id from public.memberships m join wmt on wmt.id = m.space_id where m.role = 'owner' limit 1), pg_temp.u('e0')) as id;
grant select on wmt, boss to authenticated;
-- O owner, D an admin. S saved a place, never signed in. G signed in, never joined (no Join form). F sent the form and
-- signed in, never joined. W joined, Welcome not finished (the form). I joined from an invite, Welcome not finished (no
-- form). R saved a place 20 minutes ago. X deactivated. M moved from the old app, signed in, no membership here yet.
-- E another group's member who signed in (not WMT's to follow up). Y joined and finished.
insert into auth.users (id, email, created_at, last_sign_in_at) values
  (pg_temp.u('e0'), 'us-owner@example.test', '2026-12-01', '2026-12-26 09:00+00'),
  (pg_temp.u('e1'), 'us-admin@example.test', '2026-12-01', '2026-12-26 09:00+00'),
  (pg_temp.u('e2'), 'us-g@example.test', '2026-12-26 08:00+00', '2026-12-26 08:01+00'),
  (pg_temp.u('e3'), 'us-f@example.test', '2026-12-26 08:00+00', '2026-12-26 08:01+00'),
  (pg_temp.u('e4'), 'us-w@example.test', '2026-12-26 08:00+00', '2026-12-26 08:01+00'),
  (pg_temp.u('e5'), 'us-i@example.test', '2026-12-26 08:00+00', '2026-12-26 08:01+00'),
  (pg_temp.u('e6'), 'us-x@example.test', '2026-12-20', '2026-12-20'),
  (pg_temp.u('e7'), 'us-m@example.test', '2026-12-20', '2026-12-26 08:00+00'),
  (pg_temp.u('e8'), 'us-e@example.test', '2026-12-20', '2026-12-26 08:00+00'),
  (pg_temp.u('e9'), 'us-y@example.test', '2026-12-20', '2026-12-26 08:00+00'),
  -- N signed in, never joined, no name saved. D and Q asked for their accounts to be deleted: D saved a place, Q didn't.
  (pg_temp.u('e10'), 'us-n@example.test', '2026-12-26 08:00+00', '2026-12-26 08:01+00'),
  (pg_temp.u('e11'), 'us-d@example.test', '2026-12-26 08:00+00', '2026-12-26 08:01+00'),
  (pg_temp.u('e12'), 'us-q@example.test', '2026-12-26 08:00+00', '2026-12-26 08:01+00');
update public.profiles set first_name = null where id = pg_temp.u('e10');
update public.profiles set deletion_requested_at = '2026-12-26 09:00+00' where id in (pg_temp.u('e11'), pg_temp.u('e12'));
update public.profiles set first_name = case id when pg_temp.u('e2') then 'Ghaliyah' when pg_temp.u('e5') then 'Ibrahim' else first_name end
 where id in (pg_temp.u('e2'), pg_temp.u('e5'));
insert into public.spaces (id, slug, name) values (pg_temp.u('b0'), 'us-other', 'Other');
insert into public.memberships (space_id, user_id, role, status, created_at)
select (select id from wmt), pg_temp.u(e), r::public.space_role, st, at from (values
  ('e1', 'admin', 'active', timestamptz '2026-12-01'), ('e4', 'member', 'active', '2026-12-26 09:00+00'),
  ('e5', 'member', 'active', '2026-12-26 09:00+00'), ('e6', 'member', 'deactivated', '2026-12-20'), ('e9', 'member', 'active', '2026-12-20')) v (e, r, st, at)
on conflict (space_id, user_id) do update set role = excluded.role, status = excluded.status, created_at = excluded.created_at;
insert into public.memberships (space_id, user_id, role, created_at)
select (select id from wmt), pg_temp.u('e0'), 'owner', '2026-12-01' where (select id from boss) = pg_temp.u('e0');
-- O also owns the other group, so on a copy whose WMT group has its own owner she's in a group and not "never joined".
insert into public.memberships (space_id, user_id, role) values (pg_temp.u('b0'), pg_temp.u('e8'), 'member'), (pg_temp.u('b0'), pg_temp.u('e0'), 'owner');
insert into public.onboarding (space_id, user_id, step, completed_at)
select (select id from wmt), pg_temp.u(e), s, c from (values ('e4', 3, null::timestamptz), ('e5', 2, null), ('e9', 6, '2026-12-21'::timestamptz)) v (e, s, c)
on conflict (space_id, user_id) do update set step = excluded.step, completed_at = excluded.completed_at;
insert into migration.id_map (old_table, old_id, new_id) values ('users', 'us-old-m', pg_temp.u('e7'));
insert into public.website_registrations (space_id, season, first_name, email, whatsapp, focus, created_at)
select (select id from wmt), '2027', n, e, w, '{Career}', at from (values
  ('Sumayyah', 'us-s@example.test', '+2348010000001', timestamptz '2026-12-26 08:00+00'),
  ('Fatimah', 'us-f@example.test', '+2348010000002', '2026-12-26 07:59+00'),
  ('Wuraola', 'us-w@example.test', '+2348010000003', '2026-12-26 07:58+00'),
  ('Ruqayyah', 'us-r@example.test', '+2348010000004', '2026-12-26 11:40+00'),
  ('Xadijah', 'us-x@example.test', '+2348010000005', '2026-12-19 07:00+00'),
  ('Yasmin', 'us-y@example.test', '+2348010000006', '2026-12-19 07:00+00'),
  ('Dhakirah', 'us-d@example.test', '+2348010000007', '2026-12-19 07:00+00')) v (n, e, w, at);

-- This test's own rows: its Join forms, and the two who came in without one.
create temp table mine as select id::text as id from public.website_registrations where email like 'us-%@example.test'
  union all select pg_temp.u(e)::text from (values ('e2'), ('e5'), ('e10')) v (e);
grant select on mine to authenticated;
select pg_temp.act_as_id((select id from boss));
create temp table seen as select x from jsonb_array_elements(public.admin_season_signups((select id from wmt))) x;
create function pg_temp.stage(p_email text) returns text language sql as $$ select x ->> 'stage' from seen where x ->> 'email' = p_email $$;
select is(pg_temp.stage('us-s@example.test'), 'saved', 'UNFINISHED-1: a place saved, never signed in');
select is(pg_temp.stage('us-g@example.test'), 'signed_in', 'UNFINISHED-2: signed in, never joined, with no Join form: in the list now');
select is((select (x ->> 'first_name') || '|' || coalesce(x ->> 'whatsapp', 'no number') || '|' || (x ->> 'joined') from seen where x ->> 'email' = 'us-g@example.test'),
  'Ghaliyah|no number|false', 'UNFINISHED-3: with the name from her profile, her email and no number');
select is(pg_temp.stage('us-f@example.test'), 'signed_in', 'UNFINISHED-4: sent the form, signed in, never joined');
select is(pg_temp.stage('us-w@example.test'), 'welcome', 'UNFINISHED-5: joined, Welcome not finished');
select is((select (x ->> 'first_name') || '|' || (x ->> 'joined') from seen where x ->> 'email' = 'us-i@example.test'), 'Ibrahim|true',
  'UNFINISHED-6: joined from an invite (no form), Welcome not finished, is in the list too');
select is(pg_temp.stage('us-i@example.test'), 'welcome', 'UNFINISHED-7: as Welcome not finished');
select is(pg_temp.stage('us-r@example.test'), null, 'UNFINISHED-8: 20 minutes ago is in the list, but not yet "didn''t finish"');
select ok((select count(*) from seen where x ->> 'email' = 'us-r@example.test') = 1, 'UNFINISHED-9: (still listed)');
select is((select count(*) from seen where x ->> 'stage' is not null and x ->> 'email' in ('us-x@example.test', 'us-m@example.test', 'us-e@example.test', 'us-y@example.test', 'us-owner@example.test', 'us-admin@example.test')),
  0::bigint, 'UNFINISHED-10: never anyone deactivated, moved from the old app, in another group, finished, or staff');
select is((select count(*) from seen where x ->> 'email' in ('us-m@example.test', 'us-e@example.test')), 0::bigint,
  'UNFINISHED-11: the moved member and the other group''s member aren''t listed at all');
select is(pg_temp.stage('us-n@example.test'), 'signed_in', 'UNFINISHED-17: N, signed in with no name saved, is listed: the owner sees "No name yet" and her email');
select is((select count(*) from seen where x ->> 'stage' is not null and x ->> 'email' in ('us-d@example.test', 'us-q@example.test')), 0::bigint,
  'UNFINISHED-18: never anyone who asked for their account to be deleted, place saved or not');
select is((select string_agg((x ->> 'email') || '=' || (x ->> 'placed'), ',' order by x ->> 'email') from seen where x ->> 'email' in ('us-f@example.test', 'us-g@example.test', 'us-s@example.test')),
  'us-f@example.test=true,us-g@example.test=false,us-s@example.test=true', 'UNFINISHED-19: and whether each saved a place, for the right link');
select pg_temp.act_as('e1');
select is((select count(*) from jsonb_array_elements(public.admin_season_signups((select id from wmt))) x
            where x ->> 'stage' is not null and (x ->> 'email' is not null or x ->> 'whatsapp' is not null)), 0::bigint,
  'UNFINISHED-12: an admin sees the stages, never an email or number (OWNER-ONLY)');
select is((select count(*) from jsonb_array_elements(public.admin_season_signups((select id from wmt))) x where x ->> 'stage' is not null and x ->> 'id' in (select id from mine)), 6::bigint,
  'UNFINISHED-13: six to follow up, for the admin too');
select is((select x ->> 'first_name' from jsonb_array_elements(public.admin_season_signups((select id from wmt))) x where x ->> 'id' = pg_temp.u('e10')::text), 'No name yet',
  'UNFINISHED-15: with no first name saved, the admin sees "No name yet"');
select is((select count(*) from jsonb_array_elements(public.admin_season_signups((select id from wmt))) x where x::text like '%@%'), 0::bigint,
  'UNFINISHED-16: and no part of any email, anywhere in the list');
select pg_temp.act_as('e8');
select throws_ok($$ select public.admin_season_signups((select id from wmt)) $$, '42501', 'not_allowed', 'UNFINISHED-14: another group''s member can''t read it');
select * from finish();
rollback;
