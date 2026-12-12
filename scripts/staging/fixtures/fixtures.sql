-- Staging fixtures (Reviewer, #27, 12 Dec 20:00): synthetic WMT members in the states the staging
-- proofs need, created or reset in place. STAGING ONLY (the workflow refuses production).
--
--   renew   Renewfix   an active paid-plan membership, no saved card, no pending payment
--                      (staging-tools renewal_days, PAY-04/08)
--   replay  Replayfix  as renew, plus a completed test-mode membership payment and its stored,
--                      signed, applied charge.success event (staging-tools replay_test_webhook, PAY-03)
--   trial   Trialfix   trialing, on day 8 of the 10-day trial today (PAY-07)
--   story   Storyfix   as renew, with 14 closed days, so last week's and this week's story have days (D-09)
--
-- Every fixture: a wmt-staging-<kind>@example.test account (made by account.mjs before this runs),
-- an active WMT member (not an owner or admin), welcome finished, no buddy, exactly one
-- subscription, and a normal yesterday that isn't missed (renew, replay and trial: no result yet;
-- story: met). Re-running resets them, so a proof that changed one can run again.
-- Touches only these four accounts. Audited (staging_fixtures.reset). Prints no codes or secrets.
\set ON_ERROR_STOP on
begin;

create temp table fx (kind text primary key, email text not null, first_name text not null) on commit drop;
insert into fx values
  ('renew',  'wmt-staging-renew@example.test',  'Renewfix'),
  ('replay', 'wmt-staging-replay@example.test', 'Replayfix'),
  ('trial',  'wmt-staging-trial@example.test',  'Trialfix'),
  ('story',  'wmt-staging-story@example.test',  'Storyfix');

do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_plan public.member_plans;
  r record;
  v_today date;
  v_sub uuid;
  v_n integer;
  v_ref text := 'wmt-staging-fixture-replay';
  v_inv uuid;
  v_owner uuid;
  d integer;
  v_pct integer;
  v_status public.day_status;
begin
  if v_space is null then raise exception 'No WMT Space'; end if;
  select * into v_plan from public.member_plans where space_id = v_space and active order by created_at limit 1;
  if v_plan.id is null or v_plan.amount_kobo <= 0 then raise exception 'The WMT Space has no paid membership plan'; end if;
  if exists (select 1 from fx left join auth.users u on lower(u.email) = fx.email where u.id is null) then
    raise exception 'A fixture account is missing: account.mjs makes them first';
  end if;

  for r in select fx.*, u.id as uid from fx join auth.users u on lower(u.email) = fx.email order by fx.kind loop
    if r.email !~ '^wmt-staging-[a-z0-9-]+@example\.test$' then raise exception 'Not a staging fixture address'; end if;
    -- The proofs pick a member by first name: it must be this fixture's alone.
    if exists (select 1 from public.profiles p join public.memberships m on m.user_id = p.id and m.space_id = v_space
                where lower(p.first_name) = lower(r.first_name) and p.id <> r.uid and m.status = 'active') then
      raise exception 'Another WMT member is already called %: no change was made', r.first_name;
    end if;

    update public.profiles set first_name = r.first_name, gender = 'brother' where id = r.uid;
    insert into public.memberships (space_id, user_id, role, status) values (v_space, r.uid, 'member', 'active')
    on conflict (user_id, space_id) do update set role = 'member', status = 'active'
      where public.memberships.role <> 'member' or public.memberships.status <> 'active';
    insert into public.onboarding (space_id, user_id, step, completed_at) values (v_space, r.uid, 6, now())
    on conflict (space_id, user_id) do update set step = 6, completed_at = coalesce(public.onboarding.completed_at, now());

    v_today := private.member_date(v_space, r.uid);
    -- No buddy over yesterday (the renewal proof re-closes yesterday).
    update public.buddy_pairs set ended_on = greatest(started_on, v_today - 1)
     where space_id = v_space and r.uid in (member_a, member_b) and (ended_on is null or ended_on > v_today - 1);
    -- A clean yesterday and today: what a proof closed or owed there goes.
    delete from public.miss_items where space_id = v_space and member_id = r.uid and day >= v_today - 1;
    delete from public.day_results where space_id = v_space and user_id = r.uid and day >= v_today - 1;
    -- Nothing pending or open from an earlier run.
    update public.payments set status = 'abandoned' where space_id = v_space and user_id = r.uid and status = 'pending';
    update public.invoices set status = 'void' where space_id = v_space and user_id = r.uid and status = 'open';

    -- Exactly one subscription (the proofs read it with "into strict").
    select count(*) into v_n from public.subscriptions where space_id = v_space and user_id = r.uid;
    if v_n > 1 then raise exception '% has % subscriptions; the proofs need exactly one', r.first_name, v_n; end if;
    select id into v_sub from public.subscriptions where space_id = v_space and user_id = r.uid;
    if v_sub is null then
      insert into public.subscriptions (space_id, user_id, plan_id) values (v_space, r.uid, v_plan.id) returning id into v_sub;
    end if;
    if r.kind = 'trial' then
      -- Day 8 of 10 today: the trial's first day was 7 days ago, its last is the day after tomorrow.
      update public.subscriptions
         set plan_id = v_plan.id, status = 'trialing', trial_ends_at = private.lock_at(v_space, r.uid, v_today + 2),
             current_period_start = null, current_period_end = null, next_charge_at = null, payment_method_id = null,
             failed_attempts = 0, grace_ends_at = null, paused_from = null, paused_until = null,
             cancel_at_period_end = false, cancelled_at = null, ended_at = null
       where id = v_sub;
    else
      update public.subscriptions
         set plan_id = v_plan.id, status = 'active', trial_ends_at = null,
             current_period_start = now() - interval '10 days', current_period_end = now() + interval '20 days',
             next_charge_at = now() + interval '20 days', payment_method_id = null,
             failed_attempts = 0, grace_ends_at = null, paused_from = null, paused_until = null,
             cancel_at_period_end = false, cancelled_at = null, ended_at = null
       where id = v_sub;
    end if;

    if r.kind = 'replay' then
      select user_id into v_owner from public.payments where reference = v_ref;
      if v_owner is not null and v_owner <> r.uid then raise exception 'The replay payment belongs to another account'; end if;
      if v_owner is null then
        insert into public.invoices (space_id, user_id, subscription_id, kind, amount_kobo, currency, status,
                                     period_start, period_end, due_at, paid_at)
        values (v_space, r.uid, v_sub, 'membership', v_plan.amount_kobo, v_plan.currency, 'paid',
                now() - interval '10 days', now() + interval '20 days', now() - interval '10 days', now() - interval '10 days')
        returning id into v_inv;
        insert into public.payments (space_id, user_id, invoice_id, reference, amount_kobo, currency, kind, status, channel,
                                     paid_at, verified_at, gateway_response)
        values (v_space, r.uid, v_inv, v_ref, v_plan.amount_kobo, v_plan.currency, 'membership', 'success', 'card',
                now() - interval '10 days', now() - interval '10 days', 'Staging fixture (test mode)');
      end if;
      -- The stored delivery: signed, applied and test mode, as the webhook Worker leaves one. A
      -- synthetic fixture, marked as one in its metadata; no Paystack call was or will be made.
      insert into public.webhook_events (space_id, provider, event, event_key, signature_ok, payload, processed_at, result)
      values (v_space, 'paystack', 'charge.success', 'charge.success:' || v_ref, true,
              jsonb_build_object('event', 'charge.success', 'data', jsonb_build_object(
                'domain', 'test', 'reference', v_ref, 'status', 'success', 'amount', v_plan.amount_kobo,
                'currency', v_plan.currency, 'channel', 'card', 'metadata', jsonb_build_object('staging_fixture', true))),
              now() - interval '10 days', 'applied')
      on conflict (provider, event_key) do update
        set signature_ok = true, processed_at = coalesce(public.webhook_events.processed_at, excluded.processed_at),
            result = 'applied', error = null;
    end if;

    if r.kind = 'story' then
      -- 14 closed days to yesterday: mostly on track, one perfect in three, two missed (never yesterday).
      for d in 1..14 loop
        v_status := case when d in (4, 9) then 'missed' when d % 3 = 0 then 'perfect' else 'met' end;
        v_pct := case v_status when 'missed' then 40 when 'perfect' then 100 else 80 end;
        insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct)
        values (v_space, r.uid, v_today - d, v_status, 5, v_pct / 20, v_pct)
        on conflict (space_id, user_id, day) do update
          set status = excluded.status, tasks_total = 5, tasks_done = excluded.tasks_done, pct = excluded.pct, blocked = false;
      end loop;
    end if;

    insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details)
    values (v_space, null, 'staging_fixtures.reset', 'profiles', r.uid,
            jsonb_build_object('by', 'staging-fixtures', 'staging_only', true, 'fixture', r.kind));
  end loop;
end $$;

\echo 'The fixtures now:'
select fx.kind as fixture, p.first_name, fx.email,
       s.status as membership, s.payment_method_id is not null as saved_card,
       (select count(*) from public.payments x where x.user_id = p.id and x.status = 'pending') as pending_payments,
       (select count(*) from public.buddy_pairs b where p.id in (b.member_a, b.member_b) and b.ended_on is null) as buddies,
       coalesce((select r.status::text from public.day_results r where r.user_id = p.id
                  and r.day = private.member_date(r.space_id, p.id) - 1), 'not closed yet') as yesterday,
       (select count(*) from public.day_results r where r.user_id = p.id) as closed_days,
       case when fx.kind = 'replay' then (select count(*) from public.webhook_events e
              where e.event_key = 'charge.success:wmt-staging-fixture-replay' and e.signature_ok and e.processed_at is not null) end as stored_event
  from fx join auth.users u on lower(u.email) = fx.email join public.profiles p on p.id = u.id
  left join public.subscriptions s on s.user_id = p.id and s.space_id = (select id from public.spaces where slug = 'wmt')
 order by fx.kind;
commit;
