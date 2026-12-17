-- MG-02b: give every sign-in account that has no profile the empty profile the new-user trigger
-- would have made. Production accounts made before its migrations ran (6 Dec, before
-- private.handle_new_user existed) have none, so the app shows "open your invite link" (#447).
-- Idempotent: an existing profile is never changed, and a rerun adds nothing.
-- Reaches production only when Muheez and the Reviewer run "Database migrations" with target
-- production before the 19 Dec move. A push to main applies it to staging only.
create function private.backfill_missing_profiles()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_added integer;
begin
  insert into public.profiles (id)
  select u.id from auth.users u
   where not exists (select 1 from public.profiles p where p.id = u.id)
  on conflict (id) do nothing;
  get diagnostics v_added = row_count;
  return v_added;
end;
$$;

revoke execute on function private.backfill_missing_profiles() from public, anon, authenticated;

-- Prints how many it added in the migration's output (0 on a database that already has them all).
do $$
begin
  raise notice 'MG-02b: profiles added for older accounts: %', private.backfill_missing_profiles();
end;
$$;
