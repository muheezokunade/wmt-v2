-- TH-01 states: a Space full of made-up members for the signed-in admin pages. LOCAL DATABASE ONLY
-- (scripts/looks/states/admin.mjs refuses any other address). Two people sign in: an owner and an admin, whose
-- accounts that script makes first. Everyone here is invented and has an @example.test address. Safe to run again.
--   psql "$DB_URL" -q -f e2e/setup-admin.sql
\set ON_ERROR_STOP on
begin;
do $$
declare
  v_space uuid := (select id from public.spaces where slug = 'wmt');
  v_owner uuid := (select id from auth.users where email = 'qa-th01-owner@example.test');
  v_admin uuid := (select id from auth.users where email = 'qa-th01-admin@example.test');
  v_today date := (now() at time zone 'Africa/Lagos')::date;
  v_plan uuid;
  v_family uuid;
  v_sub uuid;
  v_item uuid;
  v_payment uuid;
  m uuid[];
  i integer;
  names constant text[] := array['Halimah', 'Tunde', 'Zainab', 'Kareem', 'Abdulrahmaniyyah-Oluwaseunfunmi', 'Safiya', 'Yusuf', 'Maryam'];
  women constant boolean[] := array[true, false, true, false, true, true, false, true];
begin
  if v_space is null or v_owner is null or v_admin is null then raise exception 'Run scripts/looks/states/admin.mjs, which makes the accounts first'; end if;
  if exists (select 1 from public.problem_reports where space_id = v_space and app_version = 'th-01') then return; end if;

  for i in 1..8 loop
    m[i] := ('a1000000-0000-4000-8000-00000000000' || i)::uuid;
    insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
    values (m[i], '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'qa-th01-m' || i || '@example.test', now(), now(), now());
    update public.profiles set first_name = names[i], gender = case when women[i] then 'sister' else 'brother' end, adult_confirmed_at = now(),
           time_zone = 'Africa/Lagos', family_visibility_at = now(), created_at = now() - interval '60 days' where id = m[i];
    insert into public.memberships (space_id, user_id, role, status, created_at) values (v_space, m[i], 'member', 'active', now() - interval '60 days')
      on conflict (user_id, space_id) do nothing;
  end loop;
  update public.profiles set first_name = 'Amina', gender = 'sister', adult_confirmed_at = now() where id = v_owner;
  update public.profiles set first_name = 'Bilal', gender = 'brother', adult_confirmed_at = now() where id = v_admin;
  insert into public.memberships (space_id, user_id, role, status) values (v_space, v_owner, 'owner', 'active'), (v_space, v_admin, 'admin', 'active')
    on conflict (user_id, space_id) do update set role = excluded.role, status = 'active';
  insert into public.onboarding (space_id, user_id, step, completed_at) values (v_space, v_owner, 6, now()), (v_space, v_admin, 6, now())
    on conflict (space_id, user_id) do update set step = 6, completed_at = now();

  -- Families: one with people and a pair, one empty.
  insert into public.buddy_families (space_id, name) values (v_space, 'TH01 Ihsan') returning id into v_family;
  insert into public.buddy_family_members (space_id, family_id, user_id, joined_on) select v_space, v_family, x, v_today - 40 from unnest(array[m[1], m[3], m[5]]) x;
  insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
    values (v_space, v_family, least(m[1], m[3]), greatest(m[1], m[3]), 'buddy', v_today - 40);
  insert into public.buddy_families (space_id, name) values (v_space, 'TH01 Noor');

  -- Closed days, some blocked, so averages and "blocked 3 days running" have something to say.
  insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, blocked)
  select v_space, m[k], v_today - d, (case when k in (2, 4) then 'missed' else 'met' end)::public.day_status, 10, case when k in (2, 4) then 4 else 9 end,
         case when k in (2, 4) then 40 else 90 end, k = 4 and d <= 3
    from generate_series(1, 6) k, generate_series(1, 7) d on conflict do nothing;

  -- Missed days: waiting, overdue, due soon, sent back, cleared with coins, confirmed.
  insert into public.files (id, space_id, owner_id, kind, mime, size_bytes, duration_seconds) values
    ('a1f00000-0000-4000-8000-000000000001', v_space, m[1], 'reflection_note', 'audio/ogg', 912000, 300);
  insert into public.miss_items (space_id, owner_id, member_id, day, kind, due_at, min_seconds, amount_kobo, status, submitted_at, bailed_at, confirmed_at, note, file_id) values
    (v_space, m[1], m[1], v_today - 1, 'reflection_note', now() - interval '2 hours', 300, null, 'submitted', now() - interval '3 hours', null, null, null, 'a1f00000-0000-4000-8000-000000000001'),
    (v_space, m[3], m[1], v_today - 1, 'buddy_note', now() - interval '2 hours', 120, null, 'open', null, null, null, null, null),
    (v_space, m[1], m[1], v_today - 1, 'donation', now() + interval '58 hours', null, 500000, 'open', null, null, null, 'The receipt is cut off at the top, so we could not read the amount or the date.', null),
    (v_space, m[5], m[5], v_today - 2, 'donation', now() + interval '20 hours', null, 500000, 'open', null, null, null, null, null),
    (v_space, m[4], m[4], v_today - 2, 'reflection_note', now() - interval '26 hours', 300, null, 'bailed_out', null, now() - interval '27 hours', null, null, null),
    (v_space, m[2], m[2], v_today - 3, 'donation', now() - interval '1 hour', null, 500000, 'confirmed', now() - interval '30 hours', null, now() - interval '20 hours', null, null);

  insert into public.free_days (space_id, day, reason) values (v_space, v_today + 12, 'Eid al-Fitr'), (v_space, v_today + 13, 'Eid al-Fitr, the second day, for everyone who travels'),
    (v_space, v_today - 20, 'Independence Day') on conflict do nothing;

  insert into public.problem_reports (space_id, user_id, message, screen, app_version, created_at, handled_at) values
    (v_space, m[1], 'I ticked Fajr, but it was not ticked after I opened the app again.', '/today', 'th-01', now() - interval '3 hours', null),
    (v_space, m[5], 'A long report. ' || repeat('The page went blank and came back, and I had to write my answer again. ', 6), '/goals', 'th-01', now() - interval '1 day', null),
    (v_space, m[3], 'Fixed already.', '/you', 'th-01', now() - interval '4 days', now() - interval '3 days');

  -- Memberships and payments: paid, twice in a day, failed, refunded, late, and one who left early.
  select id into v_plan from public.member_plans where space_id = v_space and active order by created_at, id limit 1;
  if v_plan is null then
    insert into public.member_plans (space_id, name, amount_kobo, trial_days) values (v_space, 'TH01 plan', 500000, 10) returning id into v_plan;
  end if;
  for i in 1..5 loop
    insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, grace_ends_at)
    values (v_space, m[i], v_plan, (array['active', 'past_due', 'active', 'blocked', 'active'])[i]::public.subscription_status,
            now() - interval '20 days', now() + case when i in (2, 4) then interval '-2 days' else interval '10 days' end,
            now() + interval '10 days', case when i = 2 then now() + interval '3 days' end);
  end loop;
  insert into public.payments (space_id, user_id, reference, amount_kobo, status, channel, paystack_id, created_at)
  select v_space, x.u, 'th01-' || x.ref, 500000, 'pending', 'card', x.n, now() - x.ago
    from (values (m[1], 'first', 9001, interval '3 days'), (m[1], 'second', 9002, interval '2 days 23 hours'), (m[3], 'paid', 9003, interval '5 days'),
                 (m[5], 'refunded', 9004, interval '9 days'), (m[2], 'failed', 9005, interval '1 day')) x(u, ref, n, ago);
  for v_payment in select id from public.payments where reference in ('th01-first', 'th01-second', 'th01-paid', 'th01-refunded') order by created_at loop
    update public.payments set status = 'success', paid_at = created_at, verified_at = created_at where id = v_payment;
  end loop;
  update public.payments set status = 'failed', gateway_response = 'Declined' where reference = 'th01-failed';
  select id into v_payment from public.payments where reference = 'th01-refunded';
  insert into public.refunds (space_id, payment_id, amount_kobo, status, reason, paystack_refund_id, processed_at) values (v_space, v_payment, 500000, 'processed', 'refund', 9104, now());
  update public.payments set status = 'reversed' where id = v_payment;
  insert into public.subscriptions (space_id, user_id, plan_id, status, cancelled_at, ended_at) values (v_space, m[7], v_plan, 'cancelled', now(), now()) returning id into v_sub;
  insert into public.membership_exits (space_id, user_id, subscription_id, cancelled_at, access_until, in_trial, days_remaining, amount_kobo, voice_notes)
    values (v_space, m[7], v_sub, now(), now() + interval '12 days', false, 12, 6000000, 12);
  insert into public.payment_reconciliations (space_id, window_from, window_to, paystack_count, wmt_count, ok, missing_in_wmt, amount_mismatch, status_mismatch) values
    (v_space, now() - interval '48 hours', now(), 12, 11, false,
     jsonb_build_array(jsonb_build_object('reference', 'th01-sample-one', 'amount_kobo', 500000, 'paid_at', now() - interval '1 day')),
     '[{"reference": "th01-sample-two", "paystack_kobo": 500000, "wmt_kobo": 450000}]',
     '[{"reference": "th01-sample-three", "paystack_status": "reversed", "wmt_status": "success", "invoice_status": "paid"}]');

  -- Requests for more time: waiting, and answered.
  select id into v_item from public.miss_items where owner_id = m[5] and kind = 'donation';
  insert into public.extension_requests (space_id, user_id, kind, miss_item_id, reason, deadline) values
    (v_space, m[5], 'donation', v_item, 'My salary comes in on Friday, and I would like to give it from that.', now() + interval '20 hours');
  select id into v_sub from public.subscriptions where user_id = m[2];
  insert into public.extension_requests (space_id, user_id, kind, subscription_id, reason, deadline) values
    (v_space, m[2], 'renewal', v_sub, 'My card was replaced; the new one arrives next week.', now() + interval '3 days');
  select id into v_item from public.miss_items where owner_id = m[1] and kind = 'donation';
  insert into public.extension_requests (space_id, user_id, kind, miss_item_id, reason, deadline, status, note, decided_by, decided_at) values
    (v_space, m[1], 'donation', v_item, 'I am travelling.', now() + interval '2 days', 'declined', 'Please send what you can.', v_owner, now() - interval '1 hour');
end $$;
commit;
select 'Admin pages seeded' as done;
