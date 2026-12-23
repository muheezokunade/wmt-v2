-- DELETE-SIGN-UPS (Muheez, 22 Dec): deleting an account also deletes that person's 2027 and event sign-ups.
--
-- A sign-up is made on the website without signing in, so it holds an email address and no account. The match is the
-- account's own email address, once confirmed: signing in by code or with Google confirms it. Never a phone number or a
-- name: two people can share those.
-- It happens when the account itself is deleted, by the same job, so someone is never left with one gone and not the
-- other. Payment records stay (DEC-32). Nothing is deleted by this migration.

create function private.delete_sign_ups(p_user uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_email text;
begin
  select lower(btrim(email)) into v_email from auth.users where id = p_user and email_confirmed_at is not null;
  if coalesce(v_email, '') = '' then return; end if;
  delete from public.website_registrations where lower(btrim(email)) = v_email;
  delete from public.event_registrations where email = v_email;
end;
$$;
revoke execute on function private.delete_sign_ups(uuid) from public, anon, authenticated;

do $$
declare
  def text := pg_get_functiondef('private.delete_account(uuid)'::regprocedure);
  was constant text := '  delete from auth.users where id = p_user;';
begin
  if length(def) - length(replace(def, was, '')) <> length(was) then
    raise exception 'DELETE-SIGN-UPS: private.delete_account has changed; update this migration';
  end if;
  execute replace(def, was, E'  perform private.delete_sign_ups(p_user);   -- while the account still has its email address\n' || was);
end $$;
