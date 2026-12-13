-- F-19 (#272): signing out ends a session at once.
--
-- Signing out (or ending every session, or an admin revoking them) deletes the row in auth.sessions
-- and cuts off the refresh token, but the access token already handed out stayed valid until it
-- expired (jwt_expiry = 3600, so up to an hour). PostgREST now runs session_guard.check_session() before
-- every request; it refuses a member's token whose session is no longer in auth.sessions, with
-- HTTP 401, so the app treats it like any expired sign-in.
--
-- Only signed-in members are checked. Signed-out visitors (anon) and the service role carry no
-- session and get through as before. A member token with no session_id claim is let through too:
-- Supabase Auth always sets it, and only hand-made test tokens leave it out.
-- Cost: one primary-key lookup on auth.sessions per member request.
--
-- PostgREST runs the check as the request's own role, signed-out visitors included, so the function
-- lives in a schema of its own that holds nothing else. Giving anon usage on schema private instead
-- would let it reach any later private function that forgot to revoke execute from public.

create schema if not exists session_guard;
revoke all on schema session_guard from public;
alter default privileges in schema session_guard revoke execute on functions from public;
grant usage on schema session_guard to anon, authenticated, service_role;

create or replace function session_guard.check_session()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  sid uuid;
begin
  if claims is null or claims ->> 'role' is distinct from 'authenticated' then
    return;
  end if;
  sid := nullif(claims ->> 'session_id', '')::uuid;
  if sid is null then
    return;
  end if;
  if not exists (select 1 from auth.sessions s where s.id = sid) then
    raise exception 'session_ended'
      using errcode = 'PT401',
            detail = 'This sign-in has ended. Sign in again.';
  end if;
end;
$$;

revoke execute on function session_guard.check_session() from public;
grant execute on function session_guard.check_session() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'session_guard.check_session';
notify pgrst, 'reload config';
