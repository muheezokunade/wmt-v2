-- ADMIN-SIGNUPS: owners and admins of a Space read who signed up for its season; nobody else does. Rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(8);
create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('5e500000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid $$;
create function pg_temp.act_as(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated', 'aal', 'aal2')::text, true);
  execute 'set local role authenticated';
end $$;
-- e0 owner of A, e1 member of A (invited Aisha), e2 owner of B, e3 signed up with capitals in her account's email and joined.
insert into auth.users (id, email) values (pg_temp.u('e0'), 'su-0@example.test'), (pg_temp.u('e1'), 'su-1@example.test'), (pg_temp.u('e2'), 'su-2@example.test'), (pg_temp.u('e3'), 'Joined@Example.test');
update public.profiles set first_name = 'Maryam' where id = pg_temp.u('e1');
insert into public.spaces (id, slug, name) values (pg_temp.u('a0'), 'signups-a', 'A'), (pg_temp.u('b0'), 'signups-b', 'B');
insert into public.memberships (space_id, user_id, role) values
  (pg_temp.u('a0'), pg_temp.u('e0'), 'owner'), (pg_temp.u('a0'), pg_temp.u('e1'), 'member'), (pg_temp.u('a0'), pg_temp.u('e3'), 'member'), (pg_temp.u('b0'), pg_temp.u('e2'), 'owner');
insert into public.friend_codes (space_id, user_id, code) values (pg_temp.u('a0'), pg_temp.u('e1'), 'ABCD2345');
insert into public.website_registrations (space_id, season, first_name, email, whatsapp, focus, friend_code, created_at) values
  (pg_temp.u('a0'), '2027', 'Aisha', 'aisha@example.test', '+2348012345678', '{Fitness,Study}', 'ABCD2345', '2026-12-20 09:00+00'),
  (pg_temp.u('a0'), '2027', 'Joined', 'joined@example.test', '+2348012345679', '{Career}', null, '2026-12-21 09:00+00'),
  (pg_temp.u('b0'), '2027', 'Other', 'other@example.test', '+2348012345670', '{Career}', null, '2026-12-21 09:00+00');

select pg_temp.act_as('e0');
create temp table seen as select public.admin_season_signups(pg_temp.u('a0')) as j;
select is(jsonb_array_length((select j from seen)), 2, 'ADMIN-SIGNUPS-1: the owner sees their own Space''s sign-ups, and only those');
select is((select j -> 0 ->> 'first_name' from seen), 'Joined', 'ADMIN-SIGNUPS-2: newest first');
select is((select j -> 1 ->> 'email' || '|' || (j -> 1 ->> 'whatsapp') || '|' || (j -> 1 ->> 'season') || '|' || (j -> 1 -> 'focus')::text from seen),
  'aisha@example.test|+2348012345678|2027|["Fitness", "Study"]', 'ADMIN-SIGNUPS-3: with what they gave');
select is((select j -> 1 ->> 'invited_by' from seen), 'Maryam', 'ADMIN-SIGNUPS-4: and whose link brought them');
select is((select (j -> 0 ->> 'joined') || (j -> 1 ->> 'joined') from seen), 'truefalse', 'ADMIN-SIGNUPS-5: and whether they are in already, whatever the capitals');
select pg_temp.act_as('e1');
select throws_ok($$ select public.admin_season_signups(pg_temp.u('a0')) $$, '42501', 'not_allowed', 'ADMIN-SIGNUPS-6: a member can''t');
select pg_temp.act_as('e2');
select throws_ok($$ select public.admin_season_signups(pg_temp.u('a0')) $$, '42501', 'not_allowed', 'ADMIN-SIGNUPS-7: nor another Space''s owner');
reset role;
select ok(not has_function_privilege('anon', 'public.admin_season_signups(uuid)', 'execute') and not has_table_privilege('authenticated', 'public.website_registrations', 'select'),
  'ADMIN-SIGNUPS-8: nor anyone signed out, and nobody reads the table itself');
select * from finish();
rollback;
