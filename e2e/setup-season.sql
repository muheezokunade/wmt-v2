-- G-02 (Reviewer, #27, 13 Dec 16:10: "yes, a test season on staging, named clearly, synthetic members
-- only; fine to leave it in place"): "QA season (staging only)" in WMT, ENDED, with Storyfix
-- (wmt-staging-story@example.test, staging-fixtures.yml) as a finisher in "QA season family (staging
-- only)". e2e/season.spec.ts signs in as Storyfix and checks the family standings and Share my season.
-- STAGING ONLY (the e2e job refuses production first). Safe to run again; deletes nothing.
--   psql "$DB_URL" -q -f e2e/setup-season.sql
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_story uuid := (select id from auth.users where email = 'wmt-staging-story@example.test');
  v_end date;
  v_start date;
  v_on integer;
  v_counted integer;
  v_season uuid;
  v_family uuid;
begin
  if v_space is null then raise exception 'The WMT Space is missing'; end if;
  if v_story is null then
    raise notice 'Storyfix is not on staging (run staging-fixtures.yml reset): no QA season set up.';
    return;
  end if;

  -- Ended, so Share my season shows: the 14 days up to Storyfix's latest on-track day before today, or
  -- that day alone if 14 would put them under 80% (the finish line). So Storyfix always finishes.
  select max(day) into v_end from public.day_results
   where space_id = v_space and user_id = v_story and day < v_today and status in ('met', 'perfect');
  if v_end is null then
    raise notice 'Storyfix has no on-track day yet (run staging-fixtures.yml reset): no QA season set up.';
    return;
  end if;
  v_start := v_end - 13;
  select count(*) filter (where status in ('met', 'perfect')), count(*) filter (where status in ('met', 'perfect', 'missed'))
    into v_on, v_counted from public.day_results
   where space_id = v_space and user_id = v_story and day between v_start and v_end;
  if v_on * 100 < 80 * v_counted then v_start := v_end; end if;

  select id into v_season from public.seasons where space_id = v_space and title = 'QA season (staging only)';
  if v_season is null then
    insert into public.seasons (space_id, title, rule, starts_on, ends_on)
    values (v_space, 'QA season (staging only)', 'A staging test season for the e2e checks. Synthetic members only.', v_start, v_end)
    returning id into v_season;
  else
    update public.seasons set starts_on = v_start, ends_on = v_end where id = v_season;
  end if;

  -- Storyfix's family, so families have points. Only if Storyfix has none yet.
  if not exists (select 1 from public.buddy_family_members where space_id = v_space and user_id = v_story and left_on is null) then
    insert into public.buddy_families (space_id, name) values (v_space, 'QA season family (staging only)')
    on conflict (space_id, name) do nothing;
    select id into v_family from public.buddy_families where space_id = v_space and name = 'QA season family (staging only)';
    insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
    values (v_space, v_family, v_story, v_start);
  end if;

  raise notice 'QA season (staging only): % to %; Storyfix finished: %', v_start, v_end,
    (select finished from private.season_points(v_season) where user_id = v_story);
end $$;
commit;
