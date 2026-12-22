-- D-20: the "more time" test member (e2e/setup-belt.mjs time) has four open missed-day donations. One for each
-- width, to ask about, and one the owner (setup-belt.mjs timeowner) has already given more time on, through
-- the same two functions the app calls. LOCAL SUPABASE ONLY, and only the two addresses made by this run.
--   psql "$DB_URL" -q -v email=... -v owner=... -f e2e/setup-more-time.sql
\set ON_ERROR_STOP on
begin;
select set_config('wmt.e2e_time_email', :'email', true), set_config('wmt.e2e_time_owner', :'owner', true);
do $$
declare
  v_email text := current_setting('wmt.e2e_time_email');
  v_owner_email text := current_setting('wmt.e2e_time_owner');
  v_user uuid := (select id from auth.users where email = v_email);
  v_owner uuid := (select id from auth.users where email = v_owner_email);
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_request uuid;
begin
  if v_email !~ '^qa-time\+[a-z0-9]+-[a-z0-9]+@example\.test$' or v_owner_email !~ '^qa-timeowner\+[a-z0-9]+-[a-z0-9]+@example\.test$' then
    raise exception 'Not the more-time test members';
  end if;
  if v_user is null or v_owner is null then raise exception 'The more-time test members have not been made (e2e/setup-belt.mjs)'; end if;
  update public.profiles
     set first_name = case when id = v_user then 'Timefix' else 'Ownerfix' end, adult_confirmed_at = coalesce(adult_confirmed_at, now()),
         time_zone = 'Africa/Lagos', family_visibility_at = coalesce(family_visibility_at, now()), gender = coalesce(gender, 'brother')
   where id in (v_user, v_owner);
  insert into public.memberships (space_id, user_id, role, status) values (v_space, v_user, 'member', 'active'), (v_space, v_owner, 'owner', 'active')
  on conflict (user_id, space_id) do update set role = excluded.role, status = 'active';
  insert into public.onboarding (space_id, user_id, step, completed_at) values (v_space, v_user, 6, now())
  on conflict (space_id, user_id) do update set step = 6, completed_at = coalesce(onboarding.completed_at, now());
  insert into public.covenant_acceptances (space_id, user_id, version) values (v_space, v_user, private.covenant_version())
  on conflict do nothing;

  -- The ids the spec opens: ...390, ...820, ...1440 and ...0001 (answered).
  insert into public.miss_items (id, space_id, owner_id, member_id, day, kind, due_at, amount_kobo)
  select ('d20e0000-0000-4000-8000-' || lpad(x.n, 12, '0'))::uuid, v_space, v_user, v_user, v_today - x.back, 'donation', now() + interval '2 days', 500000
    from (values ('390', 2), ('820', 3), ('1440', 4), ('1', 5)) x(n, back);

  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated', 'aal', 'aal1')::text, true);
  v_request := public.request_extension('donation', 'd20e0000-0000-4000-8000-000000000001', 'My salary comes in on Friday.');
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.decide_extension(v_request, true, v_today + 6, 'Thank you for asking early.');
  -- Between 11:30pm and 5am Lagos the answer waits for the end of quiet hours, so a run at night found no notification
  -- to open. The test is about the answer, not the hour: it's in the inbox now, as in the day.
  update public.notifications set send_after = now() where user_id = v_user and title = 'You have more time';
end $$;
commit;
select 'The more-time test member has four donations, one already given more time' as done;
