-- D-09: build this member's current Monday–Sunday story using the app's real RPC.
-- The release clock and signed-in identity are local to the transaction, not app settings.
\set ON_ERROR_STOP on
begin isolation level repeatable read read only;
select set_config('wmt.staging_first_name', :'first_name', true) as _test_name \gset
do $$
declare
  v_name text := btrim(current_setting('wmt.staging_first_name'));
  v_user uuid;
  v_space uuid;
  v_tz text;
  v_monday date;
  v_sunday date;
begin
  if v_name = '' then raise exception 'Enter a synthetic member first name'; end if;
  select m.user_id, m.space_id into strict v_user, v_space
    from public.memberships m join public.spaces sp on sp.id = m.space_id and sp.slug = 'wmt'
    join public.profiles p on p.id = m.user_id join auth.users u on u.id = p.id
    where m.status = 'active' and m.role = 'member' and lower(p.first_name) = lower(v_name)
      and lower(u.email) ~ '^(qa-e2e(\+pr[0-9]+)?|wmt-staging-[a-z0-9-]+)@example\.test$';
  v_tz := private.member_time_zone(v_space,v_user);
  v_monday := date_trunc('week', now() at time zone v_tz)::date;
  v_sunday := v_monday + 6;
  perform set_config('wmt.test_now', ((v_sunday + time '18:00') at time zone v_tz)::text, true);
  -- Even a synthetic account is unsuitable if the story would read a shared family.
  if private.current_family(v_user, v_space) is not null then
    raise exception 'Use a synthetic fixture without a family';
  end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub',v_user,'role','authenticated')::text,true);
  perform set_config('wmt.story_space', v_space::text, true);
  perform set_config('wmt.story_monday', v_monday::text, true);
  perform set_config('wmt.story_sunday', v_sunday::text, true);
end $$;

set local role authenticated;
do $$
declare
  v_story jsonb := public.my_weekly_story(current_setting('wmt.story_space')::uuid);
begin
  if v_story ->> 'week_start' is distinct from current_setting('wmt.story_monday')
     or v_story ->> 'week_end' is distinct from current_setting('wmt.story_sunday') then
    raise exception 'Weekly story did not select the current Monday–Sunday range';
  end if;
  raise notice 'Current-week story (no journal text): %',
    jsonb_build_object('week_start',v_story -> 'week_start','week_end',v_story -> 'week_end',
      'days_on_track',v_story -> 'days_on_track','average',v_story -> 'average',
      'best_day',v_story -> 'best_day','prayers_done',v_story -> 'prayers_done','prayers_total',v_story -> 'prayers_total');
end $$;
rollback;
