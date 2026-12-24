-- EMAIL-LIMIT (Reviewer, 23 Dec): sign-in codes come out of a small daily email allowance (100 on the free plan).
-- When it runs out, no code goes and the person asking doesn't even get an account, so nobody here would notice.
-- This counts the people who were sent a code in the last 24 hours. It's a floor: a code sent again counts once, and
-- staging's own codes aren't in it. Only a number leaves: never who.

create function private.sign_in_codes_24h()
returns integer
language plpgsql stable security definer set search_path = ''
as $$
begin
  -- Supabase Auth writes confirmation_sent_at for a new person's code and recovery_sent_at for a returning one's.
  return (select count(*) from auth.users u
           where greatest(u.confirmation_sent_at, u.recovery_sent_at) > now() - interval '24 hours')::integer;
end $$;

-- For the watchdog, which tells Muheez before the allowance runs out.
create function public.sign_in_codes_sent()
returns integer
language sql stable security definer set search_path = ''
as $$ select private.sign_in_codes_24h(); $$;

-- For the admin home.
create function public.admin_sign_in_codes(p_space uuid)
returns integer
language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_admin(p_space);
  return private.sign_in_codes_24h();
end $$;

revoke all on function private.sign_in_codes_24h(), public.sign_in_codes_sent(), public.admin_sign_in_codes(uuid) from public, anon, authenticated;
grant execute on function public.sign_in_codes_sent() to service_role;
grant execute on function public.admin_sign_in_codes(uuid) to authenticated;
