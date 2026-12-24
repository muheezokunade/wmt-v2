-- OWNER-ONLY (800000): the photo with a request to pause, or to change an action, follows one rule,
-- private.sees_request_photo(). Today it's the owner's; if admins are to see them too, that one function changes. One part
-- for each answer, for both requests and the file itself. Made-up people only; rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(14);

create function pg_temp.u(p text) returns uuid language sql as $$ select ('80100000-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.photos() returns text language sql as $$
  select coalesce((select e ->> 'photo_file_id' from jsonb_array_elements(public.pause_requests_for_admin('80100000-0000-4000-8000-0000000000a0')) e), '-')
    || ' ' || coalesce((select e ->> 'photo_file_id' from jsonb_array_elements(public.action_requests_for_admin('80100000-0000-4000-8000-0000000000a0')) e), '-')
    || ' ' || (select count(*) from public.files where space_id = '80100000-0000-4000-8000-0000000000a0')::text
$$;

insert into auth.users (id, email) select pg_temp.u(x), 'oop-' || x || '@example.test' from unnest(array['01','02','11']) x;
update public.profiles set first_name = 'Made-up' where id in (pg_temp.u('01'), pg_temp.u('02'), pg_temp.u('11'));
insert into public.spaces (id, slug, name) values ('80100000-0000-4000-8000-0000000000a0', 'oop-space', 'Made-up group');
insert into public.space_settings (space_id) values ('80100000-0000-4000-8000-0000000000a0');
insert into public.memberships (space_id, user_id, role) values
  ('80100000-0000-4000-8000-0000000000a0', pg_temp.u('01'), 'owner'),
  ('80100000-0000-4000-8000-0000000000a0', pg_temp.u('02'), 'admin'),
  ('80100000-0000-4000-8000-0000000000a0', pg_temp.u('11'), 'member');
insert into public.files (id, space_id, owner_id, kind, r2_key, mime, size_bytes) values
  ('80100000-0000-4000-8000-0000000000c1', '80100000-0000-4000-8000-0000000000a0', pg_temp.u('11'), 'pause_photo', 'made-up/1', 'image/jpeg', 1000),
  ('80100000-0000-4000-8000-0000000000c2', '80100000-0000-4000-8000-0000000000a0', pg_temp.u('11'), 'pause_photo', 'made-up/2', 'image/jpeg', 1000);
insert into public.pause_requests (space_id, user_id, start_day, end_day, all_actions, reason, photo_file_id)
values ('80100000-0000-4000-8000-0000000000a0', pg_temp.u('11'), current_date + 2, current_date + 9, true, 'A made-up reason that is long enough.', '80100000-0000-4000-8000-0000000000c1');
insert into public.action_requests (space_id, user_id, kind, series_id, before, reason, photo_file_id)
values ('80100000-0000-4000-8000-0000000000a0', pg_temp.u('11'), 'delete', gen_random_uuid(), '{}', 'A made-up reason that is long enough.', '80100000-0000-4000-8000-0000000000c2');

-- The answer today: the owner's.
select pg_temp.as_user(pg_temp.u('02'));
select is(pg_temp.photos(), '- - 0', 'today: an admin gets neither photo, from either list or as a file');
select is((select (e ->> 'has_photo')::boolean from jsonb_array_elements(public.pause_requests_for_admin('80100000-0000-4000-8000-0000000000a0')) e), true, 'today: but is told the pause request has one');
select is((select (e ->> 'has_photo')::boolean from jsonb_array_elements(public.action_requests_for_admin('80100000-0000-4000-8000-0000000000a0')) e), true, 'today: and the change request too');
select is((select e ->> 'reason' from jsonb_array_elements(public.action_requests_for_admin('80100000-0000-4000-8000-0000000000a0')) e), 'A made-up reason that is long enough.', 'today: with its reason');
select pg_temp.as_user(pg_temp.u('01'));
select is(pg_temp.photos(), '80100000-0000-4000-8000-0000000000c1 80100000-0000-4000-8000-0000000000c2 2', 'today: the owner gets both, and the files');
select pg_temp.as_user(pg_temp.u('11'));
select is((select count(*)::int from public.files where space_id = '80100000-0000-4000-8000-0000000000a0'), 2, 'today: the member her own');
reset role;

-- The other answer: admins see them too. Only the one function changes.
create or replace function private.sees_request_photo(p_space uuid) returns boolean language sql stable set search_path = ''
as $$ select private.has_role(p_space, '{owner,admin}') $$;
select pg_temp.as_user(pg_temp.u('02'));
select is(pg_temp.photos(), '80100000-0000-4000-8000-0000000000c1 80100000-0000-4000-8000-0000000000c2 2', 'if admins see them: an admin gets both, and the files');
select pg_temp.as_user(pg_temp.u('01'));
select is(pg_temp.photos(), '80100000-0000-4000-8000-0000000000c1 80100000-0000-4000-8000-0000000000c2 2', 'if admins see them: the owner still does');
select pg_temp.as_user(pg_temp.u('11'));
select is((select count(*)::int from public.files where space_id = '80100000-0000-4000-8000-0000000000a0'), 2, 'if admins see them: the member her own');
reset role;

-- Nothing else reads the rule's role list itself: the policy and both lists go through the function.
select ok((select qual from pg_policies where tablename = 'files' and policyname = 'files_select') like '%sees_request_photo(space_id)%', 'the files policy asks the function');
select ok(pg_get_functiondef('public.pause_requests_for_admin(uuid)'::regprocedure) like '%sees_request_photo(p_space)%', 'the pause list asks it');
select ok(pg_get_functiondef('public.action_requests_for_admin(uuid)'::regprocedure) like '%sees_request_photo(p_space)%', 'the change list asks it');
select is((select count(*)::int from pg_proc where prosrc ~ 'pause_photo' and prosrc ~ '\{owner\}' and proname <> 'sees_request_photo'), 0, 'no other function decides it');
select ok(not has_function_privilege('anon', 'private.sees_request_photo(uuid)', 'execute'), 'not callable signed out');

select * from finish();
rollback;
