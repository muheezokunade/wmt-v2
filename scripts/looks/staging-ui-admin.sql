-- UI check on staging (#27, 18 Dec): the synthetic admin for one run. STAGING ONLY: the workflow refuses the production
-- project before this runs, and only qa-uicheck+<run>@example.test addresses are touched.
--   psql "$DB_URL" -v email=qa-uicheck+123@example.test -v mode=grant -f scripts/looks/staging-ui-admin.sql
--   psql "$DB_URL" -v mode=demote -f scripts/looks/staging-ui-admin.sql
-- grant: a profile, an active admin membership in the WMT Space, joining finished. demote: every qa-uicheck account
-- (this run's and any earlier run that stopped half way) goes back to an ordinary member. Nothing is deleted.
\set ON_ERROR_STOP on
\if :{?email}
\else
  \set email ''
\endif
begin;
select set_config('wmt.ui_email', :'email', true), set_config('wmt.ui_mode', :'mode', true);
do $$
declare
  v_email text := current_setting('wmt.ui_email');
  v_mode text := current_setting('wmt.ui_mode');
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_user uuid;
begin
  if v_space is null then raise exception 'The WMT Space is missing'; end if;
  if v_mode = 'demote' then
    update public.memberships m set role = 'member'
      from auth.users u
     where u.id = m.user_id and m.space_id = v_space and m.role = 'admin' and u.email ~ '^qa-uicheck\+\d+@example\.test$';
    return;
  end if;
  if v_mode <> 'grant' then raise exception 'mode is grant or demote'; end if;
  if v_email !~ '^qa-uicheck\+\d+@example\.test$' then raise exception 'Not a UI check address'; end if;
  v_user := (select id from auth.users where email = v_email);
  if v_user is null then raise exception 'Make the account first (scripts/looks/staging-ui-admin.mjs)'; end if;

  update public.profiles
     set first_name = 'Zara', gender = coalesce(gender, 'sister'), adult_confirmed_at = coalesce(adult_confirmed_at, now()),
         time_zone = 'Africa/Lagos', family_visibility_at = coalesce(family_visibility_at, now())
   where id = v_user;
  insert into public.memberships (space_id, user_id, role, status) values (v_space, v_user, 'admin', 'active')
    on conflict (user_id, space_id) do update set role = 'admin', status = 'active';
  update public.memberships set family_visibility_at = coalesce(family_visibility_at, now()) where space_id = v_space and user_id = v_user;
  insert into public.onboarding (space_id, user_id, step, completed_at) values (v_space, v_user, 6, now())
    on conflict (space_id, user_id) do update set step = 6, completed_at = coalesce(onboarding.completed_at, now());
  insert into public.covenant_acceptances (space_id, user_id, version) values (v_space, v_user, private.covenant_version())
    on conflict do nothing;
end $$;
commit;
