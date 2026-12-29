-- The hours, as they run live: the notice sweep at :00, the close at :05, the jobs at :10 and the renewal reminders at :40.
-- What the made-up members do, by Lagos time, is in pg_temp.happen below. Every tick, pause, payment and report goes through
-- the app's own calls.
create function pg_temp.leaves(p text, d date) returns text[] language sql as $$
  select case when p = '12' and d = '2026-12-30' then array['*']            -- 12 ticks nothing on the 30th (missed, old rule)
              when p = '13' and d = '2027-01-01' then array['Isha']         -- 13 leaves Isha on the 1st: 7 of 8 (met before; missed after)
              when p = '14' and d = '2027-01-01' then array['Action 3']     -- 14 leaves one own action: 7 of 8, own 2 of 3
              when p = '19' and d = '2027-01-01' then array['Fajr']         -- 19 (Kuala Lumpur) leaves Fajr on the 1st
              else '{}'::text[] end $$;
create function pg_temp.happen(p_l timestamp) returns void language plpgsql as $$
declare d date := p_l::date; h int := extract(hour from p_l); r record;
begin
  -- 31 December, 10:00: 17 says the coach's answer isn't right (the Worker's call).
  if d = '2026-12-31' and h = 10 then
    perform pg_temp.log('17', 'coach report', public.coach_report_save(pg_temp.u('17'), pg_temp.s(), pg_temp.u('d1'), 'wrong', 'Not what I asked', null, 'abc123')::text);
  end if;
  -- 31 December, 11:00: 18 joins, accepts the rules (after the date was set: '2027-01') and finishes Welcome.
  -- 1 January, 10:00: 21 joins and accepts the rules, and stops there.
  for r in select x.p from (values ('18', date '2026-12-31'), ('21', date '2027-01-01')) x (p, on_day) where x.on_day = d and h = case x.p when '18' then 11 else 10 end loop
    insert into auth.users (id, email) values (pg_temp.u(r.p), 'undo-wed-' || r.p || '@example.test');
    update public.profiles set first_name = 'Made-up', gender = 'brother', time_zone = 'Africa/Lagos', adult_confirmed_at = private.rules_now() where id = pg_temp.u(r.p);
    perform private.join_membership(pg_temp.s(), pg_temp.u(r.p), 'member', '{}'::jsonb, null, null);
    update public.memberships set created_at = private.rules_now(), family_visibility_at = private.rules_now() where space_id = pg_temp.s() and user_id = pg_temp.u(r.p);
    perform pg_temp.as_(r.p);
    -- The app from Wednesday's release says which rules Welcome showed (from 31 December, the new words).
    if to_regprocedure('public.accept_covenant(uuid, text)') is not null then
      execute 'select public.accept_covenant($1, $2)' using pg_temp.s(), '2027-01';
    else
      perform public.accept_covenant(pg_temp.s());
    end if;
    if r.p = '18' then perform public.complete_onboarding(pg_temp.s()); end if;
    perform pg_temp.me();
    insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
    values (pg_temp.u('9' || right(r.p, 1)), pg_temp.s(), pg_temp.u(r.p), '2027-01-01', 'faith', 'Goal', 30, 'days');
    insert into public.tasks (space_id, owner_id, goal_id, title, effective_from, amount)
    select pg_temp.s(), pg_temp.u(r.p), pg_temp.u('9' || right(r.p, 1)), 'Action ' || x, '2027-01-01', 1 from generate_series(1, 3) x;
    perform pg_temp.log(r.p, 'joined, rules', (select string_agg(version, ',') from public.covenant_acceptances where user_id = pg_temp.u(r.p)));
  end loop;
  -- 1 January, 9:00: 15 asks to pause the 2nd to the 4th, approved at 9:30 (PAUSE-FEE on: the date doesn't move).
  if d = '2027-01-01' and h = 9 then perform pg_temp.log('15', 'pause', pg_temp.pause('15', '2027-01-02', '2027-01-04')); end if;
  -- 3 January, 9:00: 11 asks to pause the 6th to the 8th, approved at 9:30 (after the undo).
  if d = '2027-01-03' and h = 9 then perform pg_temp.log('11', 'pause', pg_temp.pause('11', '2027-01-06', '2027-01-08')); end if;
  -- Noon: 16 pays late on the 1st (due 29 December); 20 pays late on the 3rd (due the 2nd). Then everyone ticks.
  if h = 12 then
    if d = '2027-01-01' then perform pg_temp.at(private.rules_now() + interval '15 minutes'); perform pg_temp.log('16', 'paid', pg_temp.pay('16')); end if;
    if d = '2027-01-03' then perform pg_temp.at(private.rules_now() + interval '15 minutes'); perform pg_temp.log('20', 'paid', pg_temp.pay('20')); end if;
    perform pg_temp.at(private.rules_now() + interval '5 minutes');
    for r in select m.user_id, right(m.user_id::text, 2) as p from public.memberships m where m.space_id = pg_temp.s() and m.status = 'active' order by 2 loop
      continue when pg_temp.leaves(r.p, private.member_today(r.user_id)) = array['*'];
      perform pg_temp.log(r.p, 'tick', pg_temp.tick(r.p, pg_temp.leaves(r.p, private.member_today(r.user_id))));
    end loop;
  end if;
end $$;
create function pg_temp.run(p_from timestamptz, p_to timestamptz) returns void language plpgsql as $$
declare v_at timestamptz := p_from;
begin
  while v_at < p_to loop
    perform pg_temp.at(v_at);
    perform private.queue_due_notifications();
    perform pg_temp.at(v_at + interval '5 minutes');
    perform pg_temp.close();
    perform pg_temp.at(v_at + interval '10 minutes');
    perform pg_temp.jobs_10();
    perform pg_temp.at(v_at);
    perform pg_temp.happen(v_at at time zone 'Africa/Lagos');
    perform pg_temp.at(v_at + interval '40 minutes');
    perform private.renewal_reminders();
    v_at := v_at + interval '1 hour';
  end loop;
end $$;
