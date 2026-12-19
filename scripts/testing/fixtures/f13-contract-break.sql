-- F-13 (#266) fixture: a migration that breaks the app that is live now, as a careless PR could.
-- Applied only to a throwaway local database in CI, after all real migrations. Each statement is a
-- break the old-app check must catch.
drop function public.verify_certificate(text);                 -- the app's certificate check is gone
alter table public.goals rename column why to reason;          -- a column the app reads is renamed
revoke execute on function public.join_space(text, text) from public, anon, authenticated;  -- no longer callable
