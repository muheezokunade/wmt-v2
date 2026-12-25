-- Welcome, 10:05 to 10:30 Lagos, as the app asks the database (src/routes/welcome/Welcome.tsx, lib/onboarding.ts).
\set ON_ERROR_STOP on
set client_min_messages = warning;
-- The account and membership were made at the test's moment, not the machine's.
update public.memberships set created_at = '2026-12-26 09:00+00' where user_id in (select id from rehearsal.nc where n > 0);
update public.memberships set created_at = '2026-12-01 09:00+00' where user_id in (select id from rehearsal.nc where n = 0);
do $$
declare
  r record;
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_goal jsonb;
  v_at timestamptz;
begin
  for r in select * from rehearsal.nc where n > 0 order by n loop
    v_at := '2026-12-26 09:05+00'::timestamptz + (r.n || ' minutes')::interval;
    perform set_config('wmt.test_now', v_at::text, false);
    perform rehearsal.as_user(r.id);
    execute 'set local role authenticated';
    -- 1. About me (name, Brother/Sister, 18+).
    update public.profiles set first_name = r.name, gender = r.gender, adult_confirmed_at = v_at where id = r.id;
    perform public.save_onboarding(v_space, 2, null, null);
    -- 2. What to make progress on; 3. what gets in the way.
    perform public.save_onboarding(v_space, 3, array['salah', 'fitness'], null);
    perform public.save_onboarding(v_space, 4, null, array['forget']);
    if r.kind = 'nogoals' then
      -- 4. "Save and finish later" on the plan: no goals are made, and Today opens.
      execute 'reset role';
      perform rehearsal.note(v_at, r.n, 'welcome', 'stopped at the plan with Save and finish later');
      continue;
    end if;
    -- 4. The starter plan for Pray on time and Fitness: Qur'an 2 pages after Fajr, and walk 20 minutes after Asr (December's goals).
    perform public.save_goal(jsonb_build_object('id', '', 'space_id', v_space, 'month', '2026-12-01', 'pillar', 'faith', 'title', 'Read Qur''an every day', 'why', '',
      'target_value', 60, 'target_unit', 'pages', 'actions', jsonb_build_array(jsonb_build_object('id', '', 'title', 'Read 2 pages of Qur''an', 'schedule', 'daily',
      'days', null, 'anchor', 'after_fajr', 'at_time', '', 'must', false, 'amount', 2))));
    perform public.save_goal(jsonb_build_object('id', '', 'space_id', v_space, 'month', '2026-12-01', 'pillar', 'health', 'title', 'Walk every day', 'why', '',
      'target_value', 30, 'target_unit', 'walks', 'actions', jsonb_build_array(jsonb_build_object('id', '', 'title', 'Walk for 20 minutes', 'schedule', 'daily',
      'days', null, 'anchor', 'after_asr', 'at_time', '', 'must', false, 'amount', 1))));
    perform public.save_onboarding(v_space, 5, null, null);
    -- 5. The rules: "I commit, bi'idhnillah".
    perform public.accept_covenant(v_space);
    perform public.save_onboarding(v_space, 6, null, null);
    -- 6. "I agree, my family can see my day", then the manifesto: "I've read it, Bismillah".
    perform public.give_family_consent(v_space);
    perform public.complete_onboarding(v_space);
    execute 'reset role';
    perform rehearsal.note(v_at, r.n, 'welcome', 'finished, with two goals');
  end loop;
  perform rehearsal.as_user(null);
end $$;
