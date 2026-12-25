-- G-04: the belt test member (e2e/setup-belt.mjs): a WMT member who has finished the welcome, at 3,995 XP
-- with the belts below Green already seen, so closing their day in the app (+5 XP, close_day) crosses
-- 4,000. LOCAL SUPABASE ONLY, and only a qa-belt address made by this run.
--   psql "$DB_URL" -q -v email=qa-belt+local-xyz@example.test -f e2e/setup-belt.sql
\set ON_ERROR_STOP on
begin;
select set_config('wmt.e2e_belt_email', :'email', true);
do $$
declare
  v_email text := current_setting('wmt.e2e_belt_email');
  v_user uuid := (select id from auth.users where email = v_email);
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_xp integer;
  v_day date;
  -- The test closes its day through the app. From 10pm to 4am Lagos (a late run) Lagos's day is locked or about to lock, so
  -- the member lives in New York then, where it's late afternoon or evening and the day is still open (Reviewer, #830 23:54).
  v_tz text := case when extract(hour from now() at time zone 'Africa/Lagos') >= 22 or extract(hour from now() at time zone 'Africa/Lagos') < 4
                    then 'America/New_York' else 'Africa/Lagos' end;
begin
  if v_email !~ '^qa-belt\+[a-z0-9]+-[a-z0-9]+@example\.test$' then raise exception 'Not a belt test member address'; end if;
  if v_user is null then raise exception 'The belt test member has not been made (e2e/setup-belt.mjs)'; end if;
  update public.profiles
     set first_name = 'Beltfix', adult_confirmed_at = coalesce(adult_confirmed_at, now()), time_zone = v_tz,
         family_visibility_at = coalesce(family_visibility_at, now()), gender = coalesce(gender, 'brother')
   where id = v_user;
  -- Someone with 3,995 XP didn't join today. A member who did starts tomorrow, with nothing to tick or close yet.
  insert into public.memberships (space_id, user_id, role, status, created_at) values (v_space, v_user, 'member', 'active', now() - interval '30 days')
  on conflict (user_id, space_id) do update set status = 'active', created_at = least(memberships.created_at, excluded.created_at);
  insert into public.onboarding (space_id, user_id, step, completed_at) values (v_space, v_user, 6, now())
  on conflict (space_id, user_id) do update set step = 6, completed_at = coalesce(onboarding.completed_at, now());
  insert into public.covenant_acceptances (space_id, user_id, version) values (v_space, v_user, private.covenant_version())
  on conflict do nothing;

  -- Their actions start on the day the app shows, never before it: a day with actions and no ticks closes as missed,
  -- and once its voice note is overdue (9:00am local) closing today earns no XP, so no belt.
  v_day := (now() at time zone v_tz)::date;
  if now() < private.lock_at(v_space, v_user, v_day - 1) then v_day := v_day - 1; end if;
  update public.tasks set effective_from = v_day
   where space_id = v_space and owner_id = v_user and builtin is not null and effective_to is null;

  -- 3,995 XP through the usual gate (as staging-proofs g04-green), then the belts reached on the way seen.
  v_xp := coalesce((select xp from public.member_stats where space_id = v_space and user_id = v_user), 0);
  if v_xp >= 4000 then raise exception 'The belt test member is already past 4,000 XP'; end if;
  if v_xp < 3995 then
    insert into public.xp_ledger (space_id, user_id, amount, reason, key)
    values (v_space, v_user, 3995 - v_xp, 'staging_proof', 'e2e-belt:' || v_email);
  end if;
  if coalesce((select xp from public.member_stats where space_id = v_space and user_id = v_user), 0) <> 3995 then
    raise exception 'The XP gate held the setup XP back: nothing to test';
  end if;
  update public.member_belts set seen_at = coalesce(seen_at, now()) where space_id = v_space and user_id = v_user;
end $$;
commit;
select 'Belt test member at 3,995 XP' as done;
