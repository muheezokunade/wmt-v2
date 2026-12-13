-- F-19 (#272): signed-out callers can't run SECURITY DEFINER functions.
--
-- A SECURITY DEFINER function runs with its owner's rights. Supabase grants anon EXECUTE directly
-- on every new function in public, so `revoke ... from public` alone (as on revoke_certificate)
-- left anon able to call it. Here every SECURITY DEFINER function in public loses EXECUTE for
-- anon and PUBLIC, except verify_certificate, which the public certificate check needs signed out.
-- Members (authenticated) and service_role keep their own grants, which every one of these
-- functions already has explicitly; the pgTAP guard f19_anon_execute keeps it this way.

revoke execute on function public.revoke_certificate(uuid) from anon, public;

do $$
declare
  f regprocedure;
begin
  for f in
    select p.oid::regprocedure
      from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.prosecdef
       and p.oid <> 'public.verify_certificate(text)'::regprocedure
  loop
    execute format('revoke execute on function %s from anon, public', f);
  end loop;
end
$$;
