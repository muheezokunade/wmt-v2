-- F-19 (#272): once a member signs out, or their sessions are ended, the access token from that
-- session stops working at once. PostgREST runs session_guard.check_session() before every request
-- (pgrst.db_pre_request); it refuses a member's token whose session is gone from auth.sessions.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions, public;
select plan(7);

insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000f19a', 'f19-session@example.test');
insert into auth.sessions (id, user_id, created_at, updated_at)
values ('00000000-0000-0000-0000-0000000f19a1', '00000000-0000-0000-0000-00000000f19a', now(), now());

select has_function('session_guard', 'check_session', array[]::text[], 'session_guard.check_session() exists');
select is((select p.prosecdef from pg_proc p where p.oid = to_regprocedure('session_guard.check_session()')), true,
          'it runs as its owner, so it can read auth.sessions');

select is((select count(*)::int from pg_db_role_setting s join pg_roles r on r.oid = s.setrole
           where r.rolname = 'authenticator'
             and 'pgrst.db_pre_request=session_guard.check_session' = any (s.setconfig)), 1,
          'PostgREST runs it before every request');

select set_config('request.jwt.claims', json_build_object('role', 'authenticated',
  'sub', '00000000-0000-0000-0000-00000000f19a', 'session_id', '00000000-0000-0000-0000-0000000f19a1')::text, true);
select lives_ok('select session_guard.check_session()', 'a member whose session is live gets through');

select set_config('request.jwt.claims', json_build_object('role', 'authenticated',
  'sub', '00000000-0000-0000-0000-00000000f19a', 'session_id', '00000000-0000-0000-0000-0000000f19a2')::text, true);
select throws_ok('select session_guard.check_session()', 'PT401', 'session_ended',
                 'a member whose session has ended is refused (HTTP 401)');

select set_config('request.jwt.claims', '{"role":"anon"}', true);
select lives_ok('select session_guard.check_session()', 'signed-out visitors get through as before');

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select lives_ok('select session_guard.check_session()', 'the service role gets through as before');

select * from finish();
rollback;
