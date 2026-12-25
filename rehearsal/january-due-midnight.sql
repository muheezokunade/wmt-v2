-- JANUARY, again (Reviewer, #830 25 Dec 09:42, item 8): due at 00:00 on the 1st, with 880000; a late payer at 10:50pm on the 6th;
-- (10:57) one away from the 2nd to the 9th in her five days, and the refused card refused again at its February charge.
-- JANUARY (Reviewer, #830 25 Dec 08:56, item 2): the first week of January on tonight's version with 870000, from 31 December
-- 20:00 to 7 January in Lagos, the clock moved on by the test (wmt.test_now). About 80 made-up members of WMT, of every kind:
--   card   due 1 Jan, a card saved, renews                  transfer  due 1 Jan, no card; half pay on the 3rd, half never
--   refused  card refused on the 1st, works on the retry    ahead3   paid 3 months ahead           early  paid early for January
--   ask_yes / ask_no  no card, ask for more time on the 2nd; one granted to the 10th, one refused
--   free  made free by the owner (870000)                   admin    an admin
--   paused  12 paused 21 to 31 December, first day back the 1st          newcomer  joined 28 Dec, in their free days
-- Each made-up member ticks every day at 10:00 Lagos; the jobs run on their own schedule (run_job, as pg_cron does), the payments
-- Worker's renewal claim every 10 minutes, and its card answers are made up here (success, or "Insufficient funds").
-- Needs rehearsal/nofee-setup.sql with members=80 first. Local database only; it commits (a throwaway database).
\set ON_ERROR_STOP on
set client_min_messages = warning;

create table if not exists rehearsal.kinds (n int primary key, kind text not null);
create table if not exists rehearsal.seen (at timestamptz, day date, n int, kind text, what text, detail text);
create table if not exists rehearsal.noted (id uuid primary key);
truncate rehearsal.kinds, rehearsal.seen, rehearsal.noted;

-- The kinds, by member number.
insert into rehearsal.kinds
select n, case
  when n = 47 then 'late' when n = 45 then 'away'
  when n <= 24 then 'card' when n <= 48 then 'transfer' when n = 49 then 'refused' when n = 50 then 'ahead3' when n = 51 then 'early'
  when n = 52 then 'ask_yes' when n = 53 then 'ask_no' when n = 54 then 'free' when n = 55 then 'admin'
  when n <= 67 then 'paused' when n = 68 then 'newcomer' else 'card' end
  from rehearsal.people where kind = 'member';

do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_plan uuid;
  r record;
  v_cust uuid;
  v_method uuid;
begin
  perform set_config('wmt.test_now', '2026-12-28 09:00+00', false);
  -- Run again on the same database: start from nothing.
  delete from private.fee_free where user_id in (select id from rehearsal.people);
  delete from public.pauses where user_id in (select id from rehearsal.people);
  delete from public.payment_methods where customer_id in (select id from public.billing_customers where user_id in (select id from rehearsal.people));
  delete from public.billing_customers where user_id in (select id from rehearsal.people);
  delete from public.subscriptions where user_id in (select id from rehearsal.people);
  if not exists (select 1 from public.member_plans where space_id = v_space and active) then
    insert into public.member_plans (space_id, name, amount_kobo, trial_days) values (v_space, 'Monthly', 500000, 10);
  end if;
  select id into v_plan from public.member_plans where space_id = v_space and active order by created_at limit 1;
  update public.memberships set role = 'admin' where user_id = (select p.id from rehearsal.people p join rehearsal.kinds k using (n) where k.kind = 'admin');
  for r in select p.n, p.id, k.kind from rehearsal.people p join rehearsal.kinds k using (n) loop
    if r.kind in ('admin', 'newcomer') then continue; end if;
    insert into public.billing_customers (space_id, user_id, email) values (v_space, r.id, 'qa-nofee-' || r.n || '@example.test')
      returning id into v_cust;
    v_method := null;
    if r.kind in ('card', 'refused') then
      insert into public.payment_methods (space_id, customer_id, authorization_code, card_brand, last4, channel, reusable, is_default, exp_month, exp_year)
      values (v_space, v_cust, 'AUTH_jan_' || r.n, 'visa', lpad((r.n % 10000)::text, 4, '0'), 'card', true, true, 12, 2028) returning id into v_method;
    end if;
    insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, payment_method_id)
    values (v_space, r.id, v_plan, 'active',
            timestamptz '2026-12-01 08:00+00',
            (case r.kind when 'ahead3' then '2027-03-01 08:00+00' when 'early' then '2027-02-01 08:00+00' else '2026-12-31 23:00+00' end)::timestamptz,
            (case r.kind when 'ahead3' then '2027-03-01 08:00+00' when 'early' then '2027-02-01 08:00+00' else '2026-12-31 23:00+00' end)::timestamptz,
            v_method);
  end loop;
  -- The newcomer: joined on the 28th, in free days that end with the 6th (10 days).
  update public.memberships set created_at = '2026-12-28 09:00+00'
   where user_id = (select p.id from rehearsal.people p join rehearsal.kinds k using (n) where k.kind = 'newcomer');
  insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at)
  select v_space, p.id, v_plan, 'trialing', private.lock_at(v_space, p.id, date '2027-01-06')
    from rehearsal.people p join rehearsal.kinds k using (n) where k.kind = 'newcomer';
  -- The twelve paused 21 to 31 December (approved before), as the pause moves the fee.
  insert into public.pauses (space_id, user_id, start_day, end_day)
  select v_space, p.id, '2026-12-21', '2026-12-31' from rehearsal.people p join rehearsal.kinds k using (n) where k.kind = 'paused';
end $$;

-- The free member: made free by the owner on the 30th.
select set_config('wmt.test_now', '2026-12-30 12:00+00', false);
select set_config('request.jwt.claims', json_build_object('sub', (select id from rehearsal.people where kind = 'owner'), 'role', 'authenticated', 'aal', 'aal2')::text, false);
select public.set_fee_free((select id from public.spaces where slug = 'wmt'), p.id, true, 'A made-up reason')
  from rehearsal.people p join rehearsal.kinds k using (n) where k.kind = 'free';
select set_config('request.jwt.claims', '', false);

-- Every day closed and ticked up to the 30th, so the week starts clean.
do $$
declare v_space uuid := (select id from public.spaces where slug = 'wmt');
begin
  perform set_config('session_replication_role', 'replica', true);   -- history, not live ticks: no day locks
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select v_space, t.id, t.owner_id, d::date, true, d + interval '10 hours', gen_random_uuid()
    from public.tasks t join rehearsal.people p on p.id = t.owner_id cross join generate_series(date '2026-12-01', date '2026-12-30', interval '1 day') d
   where t.space_id = v_space on conflict do nothing;
  -- 31 December is still open at 20:00: its actions are ticked (as members do), the day closes at 23:00 in the run.
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select v_space, t.id, t.owner_id, date '2026-12-31', true, '2026-12-31 09:00+00', gen_random_uuid()
    from public.tasks t join rehearsal.people p on p.id = t.owner_id where t.space_id = v_space on conflict do nothing;
  -- January's plan, as every member makes it on the Goal-Setting Night: the same three actions from the 1st.
  insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
  select gen_random_uuid(), v_space, p.id, date '2027-01-01', 'faith', 'Pray on time (January)', 150, 'prayers'
    from rehearsal.people p where p.kind = 'member' and not exists (select 1 from public.goals g where g.owner_id = p.id and g.month = date '2027-01-01');
  insert into public.tasks (space_id, owner_id, goal_id, title, schedule, anchor, at_time, must, amount, effective_from)
  select v_space, g.owner_id, g.id, t.title, 'daily', t.anchor::public.time_anchor, t.at_time, t.must, 1, date '2027-01-01'
    from public.goals g
    cross join (values ('Pray Fajr on time', 'at_time', time '05:20', true), ('Read 2 pages', 'after_fajr', null::time, false),
                       ('Walk', 'evening', null::time, false)) t(title, anchor, at_time, must)
   where g.space_id = v_space and g.month = date '2027-01-01' and g.owner_id in (select id from rehearsal.people)
     and not exists (select 1 from public.tasks x where x.goal_id = g.id);
  insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, closed_at)
  select v_space, p.id, d::date, 'perfect', 3, 3, 100, false, d + interval '1 day'
    from rehearsal.people p cross join generate_series(date '2026-12-01', date '2026-12-30', interval '1 day') d where p.kind = 'member'
  on conflict do nothing;
  update public.member_stats set last_closed_day = '2026-12-30' where user_id in (select id from rehearsal.people);
end $$;
delete from public.notifications where user_id in (select id from rehearsal.people);

-- The week, minute by minute where it matters (every 10 minutes), with each job at its time.
create or replace function rehearsal.step(p_at timestamptz) returns void language plpgsql as $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_local timestamp := p_at at time zone 'Africa/Lagos';
  v_min int := extract(minute from p_at)::int;
  c record;
  r record;
  v_kind text;
  v_n int;
  v_ref text;
begin
  perform set_config('wmt.test_now', p_at::text, false);
  perform set_config('request.jwt.claims', '', false);
  -- The payments Worker: claim due renewals and answer for the card.
  for c in select * from public.claim_renewals(50) loop
    select k.kind, k.n into v_kind, v_n from public.subscriptions s join rehearsal.people p on p.id = s.user_id join rehearsal.kinds k using (n)
     where s.id = c.subscription_id;
    if v_kind = 'refused' and (p_at < '2027-01-03 00:00+00' or p_at >= '2027-01-31 23:00+00') then
      perform public.renewal_failed(c.reference, 'Insufficient Funds');
      insert into rehearsal.seen values (p_at, v_local::date, v_n, v_kind, 'card refused', c.reference);
    else
      perform public.apply_payment_success(c.reference, jsonb_build_object('status', 'success', 'amount', c.amount_kobo, 'currency', c.currency,
        'id', abs(hashtext(c.reference)), 'paid_at', p_at::text, 'channel', 'card',
        'authorization', jsonb_build_object('authorization_code', c.authorization_code, 'reusable', true, 'channel', 'card')));
      insert into rehearsal.seen values (p_at, v_local::date, v_n, v_kind, 'card charged', c.reference);
    end if;
  end loop;
  if v_min = 10 then perform private.run_job('wmt-trial-payments'); perform private.run_job('wmt-block-lapsed-memberships'); end if;
  if v_min = 40 then perform private.run_job('wmt-renewal-reminders'); end if;
  if v_min % 10 = 0 then perform private.run_job('wmt-expire-extension-requests'); end if;
  if v_min in (0, 20, 30, 50) then perform private.run_job('wmt-queue-notifications'); end if;
  if extract(hour from p_at)::int = 0 and v_min = 20 then perform private.run_job('wmt-end-cancelled-memberships'); end if;
  perform private.run_job('wmt-close-due-days');
  -- What reached each member in this step, by the test's clock (created_at is the machine's).
  insert into rehearsal.seen
  select p_at, v_local::date, p.n, k.kind, 'notice', n.title || ' — ' || coalesce(n.body, '')
    from public.notifications n join rehearsal.people p on p.id = n.user_id join rehearsal.kinds k using (n)
   where not exists (select 1 from rehearsal.noted x where x.id = n.id);
  insert into rehearsal.noted select n.id from public.notifications n where n.user_id in (select id from rehearsal.people) on conflict do nothing;

  -- 10:00 Lagos: everyone ticks today's actions; a refusal is written down.
  if extract(hour from v_local)::int = 10 and v_min = 0 then
    for r in select p.n, p.id, k.kind, t.id as task from rehearsal.people p join rehearsal.kinds k using (n)
               cross join lateral private.tasks_on(v_space, p.id, v_local::date) t loop   -- built-in prayers too (someone brought back has them)
      perform set_config('request.jwt.claims', json_build_object('sub', r.id, 'role', 'authenticated', 'aal', 'aal2')::text, false);
      begin
        perform public.set_task_done(r.task, v_local::date, true, gen_random_uuid(), p_at);
      exception when others then
        insert into rehearsal.seen values (p_at, v_local::date, r.n, r.kind, 'tick refused', sqlerrm);
      end;
    end loop;
    perform set_config('request.jwt.claims', '', false);
  end if;

  -- 2 Jan 10:30: two without a card ask for more time; at 12:00 the owner grants one to the 10th and refuses the other.
  if p_at = '2027-01-02 09:30+00' then
    for r in select p.n, p.id, k.kind, s.id as sub from rehearsal.people p join rehearsal.kinds k using (n) join public.subscriptions s on s.user_id = p.id
              where k.kind in ('ask_yes', 'ask_no') and s.status not in ('ended', 'cancelled') loop
      perform set_config('request.jwt.claims', json_build_object('sub', r.id, 'role', 'authenticated', 'aal', 'aal2')::text, false);
      begin
        perform public.request_extension('renewal', r.sub, 'Salary comes on the 9th (made up)');
        insert into rehearsal.seen values (p_at, v_local::date, r.n, r.kind, 'asked for more time', 'ok');
      exception when others then
        insert into rehearsal.seen values (p_at, v_local::date, r.n, r.kind, 'asking for more time refused', sqlerrm);
      end;
    end loop;
    perform set_config('request.jwt.claims', '', false);
  end if;
  if p_at = '2027-01-02 11:00+00' then
    perform set_config('request.jwt.claims', json_build_object('sub', (select id from rehearsal.people where kind = 'owner'), 'role', 'authenticated', 'aal', 'aal2')::text, false);
    for r in select k.kind, k.n, e.id from public.extension_requests e join rehearsal.people p on p.id = e.user_id join rehearsal.kinds k using (n)
              where e.status = 'pending' and k.kind in ('ask_yes', 'ask_no') loop
      begin
        perform public.decide_extension(r.id, r.kind = 'ask_yes', case when r.kind = 'ask_yes' then date '2027-01-10' end, 'Made-up decision');
        insert into rehearsal.seen values (p_at, v_local::date, r.n, r.kind, case when r.kind = 'ask_yes' then 'more time granted' else 'more time refused' end, 'ok');
      exception when others then
        insert into rehearsal.seen values (p_at, v_local::date, r.n, r.kind, 'deciding failed', sqlerrm);
      end;
    end loop;
    perform set_config('request.jwt.claims', '', false);
  end if;

  -- Reviewer, #830 10:57: one member without a card, deactivated by the owner on 2 January in her five days, back on the 9th.
  if p_at in ('2027-01-02 09:00+00', '2027-01-09 09:00+00') then
    perform set_config('request.jwt.claims', json_build_object('sub', (select id from rehearsal.people where kind = 'owner'), 'role', 'authenticated', 'aal', 'aal2')::text, false);
    for r in select p.n, p.id, k.kind from rehearsal.people p join rehearsal.kinds k using (n) where k.kind = 'away' loop
      begin
        if p_at = '2027-01-02 09:00+00' then perform public.deactivate_member(v_space, r.id, 'A made-up break.');
        else perform public.reactivate_member(v_space, r.id, null); end if;
        insert into rehearsal.seen values (p_at, v_local::date, r.n, r.kind, case when p_at = '2027-01-02 09:00+00' then 'deactivated' else 'brought back' end,
          (select 'deadline ' || to_char(grace_ends_at at time zone 'Africa/Lagos', 'Dy DD Mon HH24:MI') || ', due day ' || to_char(unpaid_since at time zone 'Africa/Lagos', 'Dy DD Mon HH24:MI')
             from public.subscriptions where user_id = r.id order by created_at desc limit 1));
      exception when others then
        insert into rehearsal.seen values (p_at, v_local::date, r.n, r.kind, 'deactivate/back failed', sqlerrm);
      end;
    end loop;
    perform set_config('request.jwt.claims', '', false);
  end if;
  -- FEE-DEADLINE: 6 Jan 10:50pm Lagos, ten minutes before the deadline, the late payer pays by transfer.
  if p_at = '2027-01-06 21:50+00' then
    for r in select p.n, p.id, k.kind from rehearsal.people p join rehearsal.kinds k using (n) where k.kind = 'late' loop
      v_ref := public.begin_membership_payment(v_space, r.id, 'qa-nofee-' || r.n || '@example.test', null) ->> 'reference';
      perform public.apply_payment_success(v_ref, jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN',
        'id', abs(hashtext(v_ref)), 'paid_at', p_at::text, 'channel', 'bank_transfer'));
      insert into rehearsal.seen values (p_at, v_local::date, r.n, r.kind, 'paid by transfer at 10:50pm on the 6th', v_ref);
    end loop;
  end if;
  -- 3 Jan 12:00: half the transfer payers pay (as the Worker would, once Paystack confirms).
  if p_at = '2027-01-03 11:00+00' then
    for r in select p.n, p.id, k.kind from rehearsal.people p join rehearsal.kinds k using (n) where k.kind = 'transfer' and p.n % 2 = 0 loop
      begin
        v_ref := public.begin_membership_payment(v_space, r.id, 'qa-nofee-' || r.n || '@example.test', null) ->> 'reference';
        perform public.apply_payment_success(v_ref, jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN',
          'id', abs(hashtext(v_ref)), 'paid_at', p_at::text, 'channel', 'bank_transfer'));
        insert into rehearsal.seen values (p_at, v_local::date, r.n, r.kind, 'paid by transfer', v_ref);
      exception when others then
        insert into rehearsal.seen values (p_at, v_local::date, r.n, r.kind, 'paying failed', sqlerrm);
      end;
    end loop;
  end if;
end $$;

do $$
declare t timestamptz := '2026-12-31 19:00+00';
begin
  while t <= '2027-01-15 22:50+00' loop
    perform rehearsal.step(t);
    t := t + interval '10 minutes';
  end loop;
  -- Reviewer, #830 10:57: the card that worked on the 4th is refused again at its next charge, early in February.
  -- The weeks between aren't run: everyone's actions from 16 January to 3 February are ticked, as history.
  perform set_config('session_replication_role', 'replica', true);
  insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
  select t.space_id, t.id, t.owner_id, d::date, true, d + interval '9 hours', gen_random_uuid()
    from public.tasks t join rehearsal.people p on p.id = t.owner_id cross join generate_series(date '2027-01-16', date '2027-02-03', interval '1 day') d
   where t.space_id = (select id from public.spaces where slug = 'wmt') on conflict do nothing;
  perform set_config('session_replication_role', 'origin', true);
  t := '2027-02-03 20:00+00';
  while t <= '2027-02-10 22:50+00' loop
    perform rehearsal.step(t);
    t := t + interval '10 minutes';
  end loop;
end $$;

