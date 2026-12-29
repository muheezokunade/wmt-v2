-- ADMIN-WEEKEND: the hours as they run live (notice sweep :00, close :05, jobs :10, renewal reminders :40), and what the
-- made-up members do, by Lagos time, through the app's own calls.
create function pg_temp.leaves(p text, d date) returns text[] language sql as $$
  select case
    when d = '2026-12-31' and p = '103' then array['*']                                         -- Thursday: nothing (old rule)
    when d <> '2027-01-01' then '{}'::text[]
    when p in ('105', '106', '107', '401') then array['Isha']                                   -- only a prayer: 7 of 8
    when p in ('108', '109', '110', '121') then array['Action 1', 'Action 2']                   -- only the 80%: 6 of 8, prayers all
    when p in ('111', '112', '122') then array['Fajr', 'Action 1', 'Action 2']                  -- both
    when p in ('113', '203', '302', '402', '411') then array['*']                               -- nothing at all
    when p in ('201', '202') then array['Maghrib']                                              -- no actions of their own: 4 of 5
    when p = '301' then array['Fajr']                                                           -- back from a pause, a prayer
    when p = '120' then array['Asr']                                                            -- ticks it at 00:30 Saturday
    else '{}'::text[] end $$;
create function pg_temp.join(p text, rules boolean, welcome boolean) returns void language plpgsql as $$
begin
  insert into auth.users (id, email) values (pg_temp.u(p), 'admin-wkd-' || p || '@example.test');
  update public.profiles set first_name = pg_temp.name(p), gender = case when p::int % 2 = 0 then 'sister' else 'brother' end,
         time_zone = 'Africa/Lagos', adult_confirmed_at = private.rules_now() where id = pg_temp.u(p);
  perform private.join_membership(pg_temp.s(), pg_temp.u(p), 'member', '{}'::jsonb, null, null);
  update public.memberships set created_at = private.rules_now(), family_visibility_at = private.rules_now() where space_id = pg_temp.s() and user_id = pg_temp.u(p);
  if rules then
    perform pg_temp.as_(p);
    if to_regprocedure('public.accept_covenant(uuid, text)') is not null then
      execute 'select public.accept_covenant($1, $2)' using pg_temp.s(), '2027-01';
    else perform public.accept_covenant(pg_temp.s()); end if;
    if welcome then perform public.complete_onboarding(pg_temp.s()); end if;
    perform pg_temp.me();
  end if;
  if welcome then
    insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
    values (pg_temp.u('9' || p), pg_temp.s(), pg_temp.u(p), '2027-01-01', 'faith', 'Goal', 30, 'days');
    insert into public.tasks (space_id, owner_id, goal_id, title, effective_from, amount)
    select pg_temp.s(), pg_temp.u(p), pg_temp.u('9' || p), 'Action ' || x, (private.rules_now() at time zone 'Africa/Lagos')::date, 1 from generate_series(1, 3) x;
  end if;
  perform pg_temp.log(p, 'joined', rules::text || '/' || welcome::text);
exception when others then perform pg_temp.me(); perform pg_temp.log(p, 'join refused', sqlerrm);
end $$;
create function pg_temp.happen(p_l timestamp) returns void language plpgsql as $$
declare d date := p_l::date; h int := extract(hour from p_l); r record; v_t uuid;
begin
  -- 31 December 8:00: two sisters start excused days, back on 4 January (theirs alone; no admin should see what).
  if d = '2026-12-31' and h = 8 then
    for r in select x from unnest(array['102', '104']) x loop
      begin
        perform pg_temp.as_(r.x); perform public.start_excused('2027-01-04'); perform pg_temp.me();
        perform pg_temp.log(r.x, 'excused', 'to 4 Jan');
      exception when others then perform pg_temp.me(); perform pg_temp.log(r.x, 'excused refused', sqlerrm); end;
    end loop;
  end if;
  -- The brand new: 401-405 on 31 Dec 11:00 and 406-410 on 1 Jan 8:00 (rules, Welcome, January goals); 411-415 on 1 Jan
  -- 10:00 (rules only); 416-420 on 1 Jan 15:00 (signed up, rules not yet accepted).
  if d = '2026-12-31' and h = 11 then perform pg_temp.join(x::text, true, true) from generate_series(401, 405) x; end if;
  if d = '2027-01-01' and h = 8 then perform pg_temp.join(x::text, true, true) from generate_series(406, 410) x; end if;
  if d = '2027-01-01' and h = 10 then perform pg_temp.join(x::text, true, false) from generate_series(411, 415) x; end if;
  if d = '2027-01-01' and h = 15 then perform pg_temp.join(x::text, false, false) from generate_series(416, 420) x; end if;
  -- 1 January noon: 140 pays late by link (due 31 December). 2 January noon: 142 pays (due the 1st).
  -- Noon: everyone ticks what Today shows, leaving what they leave.
  if h = 12 then
    if d = '2027-01-01' then perform pg_temp.at(private.rules_now() + interval '15 minutes'); perform pg_temp.log('140', 'paid', pg_temp.pay('140')); end if;
    if d = '2027-01-02' then perform pg_temp.at(private.rules_now() + interval '15 minutes'); perform pg_temp.log('142', 'paid', pg_temp.pay('142')); end if;
    perform pg_temp.at(private.rules_now() + interval '5 minutes');
    for r in select m.user_id, right(m.user_id::text, 3) as p from public.memberships m where m.space_id = pg_temp.s() and m.status = 'active' and m.role = 'member' order by 2 loop
      continue when pg_temp.leaves(r.p, private.member_today(r.user_id)) = array['*'];
      perform pg_temp.log(r.p, 'tick', pg_temp.tick(r.p, pg_temp.leaves(r.p, private.member_today(r.user_id))));
    end loop;
    -- The owner and the admin tick everything too.
    perform pg_temp.tick('001'); perform pg_temp.tick('002');
  end if;
  -- 1 January 22:55: 107 ticks the Isha it left, before the day locks at 23:00.
  if d = '2027-01-01' and h = 22 then
    perform pg_temp.at(private.rules_now() + interval '55 minutes');
    perform pg_temp.log('107', 'tick Isha', pg_temp.tick('107'));
  end if;
  -- 2 January 0:30 (after Friday locked at 23:00 and closed at 0:05): 120's Asr, ticked at 22:40 on Friday on a phone that
  -- was offline, reaches us.
  if d = '2027-01-02' and h = 0 then
    perform pg_temp.at(private.rules_now() + interval '30 minutes');
    select t.id into v_t from public.tasks t where t.owner_id = pg_temp.u('120') and t.title = 'Asr' limit 1;
    begin
      perform pg_temp.as_('120'); perform public.set_task_done(v_t, '2027-01-01', true, gen_random_uuid(), '2027-01-01 22:40+01', private.rules_now()); perform pg_temp.me();
      perform pg_temp.log('120', 'late Asr', 'saved');
    exception when others then perform pg_temp.me(); perform pg_temp.log('120', 'late Asr refused', sqlerrm); end;
  end if;
end $$;
create function pg_temp.hour(v_at timestamptz) returns void language plpgsql as $$
begin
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
end $$;
create function pg_temp.run(p_from timestamptz, p_to timestamptz) returns void language plpgsql as $$
declare v_at timestamptz := p_from;
begin
  while v_at < p_to loop perform pg_temp.hour(v_at); v_at := v_at + interval '1 hour'; end loop;
end $$;
