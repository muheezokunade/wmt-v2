-- MT-01: the test member with no Space (e2e/setup-belt.mjs space) has a name, and Spaces can be started.
-- LOCAL SUPABASE ONLY, and only a qa-space address made by this run.
--   psql "$DB_URL" -q -v email=qa-space+local-xyz@example.test -f e2e/setup-new-space.sql
\set ON_ERROR_STOP on
begin;
select set_config('wmt.e2e_space_email', :'email', true);
do $$
declare
  v_email text := current_setting('wmt.e2e_space_email');
  v_user uuid := (select id from auth.users where email = v_email);
begin
  if v_email !~ '^qa-space\+[a-z0-9]+-[a-z0-9]+@example\.test$' then raise exception 'Not a Space test member address'; end if;
  if v_user is null then raise exception 'The test member has not been made (e2e/setup-belt.mjs space)'; end if;
  update public.profiles
     set first_name = 'Spacefix', adult_confirmed_at = coalesce(adult_confirmed_at, now()), time_zone = 'Africa/Lagos',
         family_visibility_at = coalesce(family_visibility_at, now()), gender = coalesce(gender, 'sister')
   where id = v_user;
end $$;
update public.platform_flags set enabled = true where key = 'create_space';
commit;
