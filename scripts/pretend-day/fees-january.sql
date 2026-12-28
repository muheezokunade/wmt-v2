-- FEES-JANUARY (Reviewer, #830 28 Dec 00:58): a pretend 1 to 20 January on #908's fee rules, local and made up, as CHANGEOVER
-- does for the prayers. Nine made-up members in a group of their own, in Lagos. The clock moves 5 minutes at a time from 9am on
-- 30 December to 11:55pm on 20 January, and at each step runs what production runs at that minute: the day close (every
-- minute), the notices (:05, :20, :35, :50), free days and fee blocks (:10), renewal reminders (:40), and the payments
-- Worker's renewals (every minute: a card charge is answered at once). Everyone ticks all their actions at 8pm each day,
-- through public.set_task_done, unless ticking is paused. Payments go through begin_membership_payment and
-- apply_payment_success, as the checkout does.
--
-- It prints, for each member: every notice with its words and the moment it was queued; the exact minute ticking stops (the
-- first minute the fee is overdue); every tick refused; what each day closes as; and what the family and the buddy see. Then
-- the checks: nobody told to pay who shouldn't be, nobody blocked before their last moment, no two notices saying the same
-- thing, nobody blocked at midnight on 1 January.
-- One transaction, rolled back: nothing stays. Run: psql "$DB" -X -q -f scripts/pretend-day/fees-january.sql
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
begin;
set local search_path = public, extensions;
do $$ begin
  if to_regproc('private.fee_deadline') is null or to_regproc('private.pays_no_fee') is null then
    raise exception 'FEES-JANUARY: #908''s fee rules (930000 and 940000) are not in this database';
  end if;
end $$;

create temp table kinds (k text primary key, n int unique, about text) on commit drop;
insert into kinds values
  ('due_pays',  1, 'returning, due 1 January by card; the card is refused (and on the retry), and they pay from Membership on the 3rd at 2pm'),
  ('due_never', 2, 'returning, due 1 January, no card; never pays'),
  ('new_pays',  3, 'new: 10 free days from 1 January; pays on the last one at 3pm'),
  ('new_never', 4, 'new: 10 free days from 1 January; never pays'),
  ('paid_jan',  5, 'paid to 31 January'),
  ('no_fee',    6, 'pays no fee'),
  ('paused',    7, 'paused 22 to 31 December, which moves the fee from 1 to 11 January; never pays'),
  ('buddy_fee', 8, 'returning, due 1 January, no card, while their buddy is blocked; sends that buddy''s note on the 1st; pays on the 4th at noon'),
  ('blocked',   9, 'buddy_fee''s buddy: missed the 31st and never sends its voice note; paid to 31 January');
create temp table notes (k text, queued timestamptz, title text, body text, urgent boolean, send_after timestamptz, nid uuid primary key) on commit drop;
create temp table ticks (k text, day date, result text) on commit drop;
create temp table events (k text, at timestamptz, what text) on commit drop;
create temp table views (k text, day date, who text, what text) on commit drop;

create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('fe000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.who(p_k text) returns uuid language sql as $$ select pg_temp.u(n) from kinds where k = p_k $$;
create function pg_temp.k(p_user uuid) returns text language sql as $$ select k from kinds where pg_temp.u(n) = p_user $$;
create function pg_temp.s() returns uuid language sql immutable as $$ select 'fe000000-0000-4000-8000-0000000000a1'::uuid $$;
create function pg_temp.plan() returns uuid language sql immutable as $$ select 'fe000000-0000-4000-8000-0000000000b1'::uuid $$;
create function pg_temp.at(p_ts timestamptz) returns void language sql as $$ select set_config('wmt.test_now', p_ts::text, true) is null $$;
create function pg_temp.lagos(p_ts timestamptz) returns text language sql as $$ select to_char(p_ts at time zone 'Africa/Lagos', 'Dy DD Mon HH24:MI') $$;
create function pg_temp.as_member(p_k text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.who(p_k), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;

-- Ticks every action of theirs that day, as the app does; 'ok n', or what refused it.
create function pg_temp.tick(p_k text, p_day date) returns text language plpgsql as $$
declare t record; n int := 0;
begin
  for t in select x.id from private.tasks_on(pg_temp.s(), pg_temp.who(p_k), p_day) x loop
    begin
      perform pg_temp.as_member(p_k);
      perform public.set_task_done(t.id, p_day, true, gen_random_uuid());
      reset role;
      n := n + 1;
    exception when others then
      reset role;
      return sqlerrm;
    end;
  end loop;
  return 'ok ' || n;
end $$;

-- Pays from Membership at this moment, as the checkout and Paystack's verify do.
create function pg_temp.pay(p_k text) returns text language plpgsql as $$
declare v jsonb; r text;
begin
  v := public.begin_membership_payment(pg_temp.s(), pg_temp.who(p_k), 'fj-' || p_k || '@example.test', null);
  r := public.apply_payment_success(v ->> 'reference', jsonb_build_object('status', 'success', 'amount', (v ->> 'amount_kobo')::bigint,
         'currency', 'NGN', 'channel', 'bank_transfer', 'fees', 17500, 'paid_at', to_char(private.rules_now() at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'),
         'id', 4100000000 + (select n from kinds where k = p_k), 'gateway_response', 'Approved',
         'customer', jsonb_build_object('customer_code', 'CUS_fj' || p_k, 'email', 'fj-' || p_k || '@example.test')));
  insert into events values (p_k, private.rules_now(), 'pays from Membership: ' || r);
  return r;
end $$;

-- New notices since the last look, with the moment they were queued.
create function pg_temp.collect() returns void language sql as $$
  insert into notes select pg_temp.k(n.user_id), private.rules_now(), n.title, n.body, n.urgent, n.send_after, n.id
    from public.notifications n where n.space_id = pg_temp.s() and not exists (select 1 from notes x where x.nid = n.id)
$$;

-- Set-up, before the run --------------------------------------------------------------------------------------------------
-- The returning members' memberships start on the morning of the 30th here, so the close has no earlier unclosed days to
-- settle (each would be a missed day owing notes): their fee dates are what make them returning.
select pg_temp.at('2026-11-20 09:00+00');
insert into auth.users (id, email) select pg_temp.u(n), 'fj-' || k || '@example.test' from kinds;
update public.profiles set first_name = 'Member ' || n, time_zone = 'Africa/Lagos', gender = 'brother',
       family_visibility_at = '2026-11-01 08:00+00'
  from kinds where id = pg_temp.u(n);
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'fees-january', 'Fees January');
insert into public.space_settings (space_id, miss_pledge_kobo, salah_built_in) values (pg_temp.s(), 500000, false);
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days) values (pg_temp.plan(), pg_temp.s(), 'Monthly', 500000, 10);
insert into public.memberships (space_id, user_id, role, created_at, family_visibility_at)
select pg_temp.s(), pg_temp.u(n), 'member', case when k like 'new%' then timestamptz '2026-12-31 10:00+00' else '2026-12-30 05:00+00' end, '2026-11-01 08:00+00'
  from kinds;
insert into private.rules_first (space_id, user_id, since, first_day, counts_from)
select pg_temp.s(), pg_temp.u(n), '2026-12-31', '2027-01-01', '2027-01-01' from kinds where k like 'new%';
insert into public.buddy_families (id, space_id, name) values ('fe000000-0000-4000-8000-0000000000f1', pg_temp.s(), 'Sample family');
insert into public.buddy_family_members (space_id, family_id, user_id, joined_on)
select pg_temp.s(), 'fe000000-0000-4000-8000-0000000000f1', pg_temp.u(n), '2026-11-01' from kinds;
insert into public.buddy_pairs (space_id, family_id, member_a, member_b, kind, started_on)
select pg_temp.s(), 'fe000000-0000-4000-8000-0000000000f1', pg_temp.who(a), pg_temp.who(b), 'buddy', '2026-11-01'
  from (values ('due_pays', 'due_never'), ('new_pays', 'new_never'), ('paid_jan', 'paused'), ('buddy_fee', 'blocked')) v (a, b);
-- Three daily actions each, in December's goal and January's.
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select ('fe000000-0000-4000-8000-0000000' || m || lpad(n::text, 4, '0'))::uuid, pg_temp.s(), pg_temp.u(n), mo, 'health', 'Goal', 30, 'days'
  from kinds, (values ('d', date '2026-12-01'), ('e', date '2027-01-01')) v (m, mo);
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from, effective_to)
select pg_temp.s(), pg_temp.u(n), ('fe000000-0000-4000-8000-0000000' || m || lpad(n::text, 4, '0'))::uuid, 'Action ' || i, mo, (mo + interval '1 month - 1 day')::date
  from kinds, (values ('d', date '2026-12-01'), ('e', date '2027-01-01')) v (m, mo), generate_series(1, 3) i;
-- Memberships. due_pays has a card; the others pay by transfer.
insert into public.billing_customers (id, space_id, user_id, email) values
  ('fe000000-0000-4000-8000-0000000000c1', pg_temp.s(), pg_temp.who('due_pays'), 'fj-due_pays@example.test');
insert into public.payment_methods (id, space_id, customer_id, authorization_code, reusable, is_default, last4, exp_month, exp_year) values
  ('fe000000-0000-4000-8000-0000000000d1', pg_temp.s(), 'fe000000-0000-4000-8000-0000000000c1', 'AUTH_fjtest', true, true, '4081', 12, 2030);
insert into public.subscriptions (space_id, user_id, plan_id, payment_method_id, status, current_period_start, current_period_end, next_charge_at, trial_ends_at)
select pg_temp.s(), pg_temp.who(k), pg_temp.plan(), case when k = 'due_pays' then 'fe000000-0000-4000-8000-0000000000d1'::uuid end, st::public.subscription_status, ps, pe, pe, te
  from (values
    ('due_pays',  'active',   timestamptz '2026-11-30 23:00+00', timestamptz '2026-12-31 23:00+00', null::timestamptz),
    ('due_never', 'active',   '2026-11-30 23:00+00', '2026-12-31 23:00+00', null),
    ('new_pays',  'trialing', null, null, '2027-01-10 22:00+00'),
    ('new_never', 'trialing', null, null, '2027-01-10 22:00+00'),
    ('paid_jan',  'active',   '2026-12-31 23:00+00', '2027-01-31 23:00+00', null),
    ('paused',    'active',   '2026-11-30 23:00+00', '2026-12-31 23:00+00', null),
    ('buddy_fee', 'active',   '2026-11-30 23:00+00', '2026-12-31 23:00+00', null),
    ('blocked',   'active',   '2026-12-31 23:00+00', '2027-01-31 23:00+00', null)) v (k, st, ps, pe, te)
 where k is not null;
update public.subscriptions set current_period_start = null, current_period_end = null, next_charge_at = null where status = 'trialing' and space_id = pg_temp.s();
insert into private.fee_free (space_id, user_id, since, reason) values (pg_temp.s(), pg_temp.who('no_fee'), '2026-11-01', 'A made-up reason.');
-- The pause, booked on 20 December: the fee moves on by its 10 days.
select pg_temp.at('2026-12-20 09:00+00');
insert into public.pauses (space_id, user_id, start_day, end_day) values (pg_temp.s(), pg_temp.who('paused'), '2026-12-22', '2026-12-31');
insert into events select 'paused', private.rules_now(), 'fee date after the pause: ' || pg_temp.lagos(next_charge_at)
  from public.subscriptions where user_id = pg_temp.who('paused');

-- The run ------------------------------------------------------------------------------------------------------------------
do $$
declare
  t timestamptz := '2026-12-30 08:00+00';   -- 9am on the 30th: the day-before reminders go from 12 to 36 hours ahead
  v_end timestamptz := '2027-01-20 22:55+00';
  m int;
  d date;
  r record;
  k text;
  v_view jsonb;
begin
  while t <= v_end loop
    perform pg_temp.at(t);
    m := extract(minute from t)::int;
    d := (t at time zone 'Africa/Lagos')::date;
    -- 8pm: everyone ticks all their actions; blocked ticks nothing (that's why he missed the 31st).
    if (t at time zone 'Africa/Lagos')::time = time '20:00' then
      for k in select x.k from kinds x where x.k <> 'blocked' or d <> '2026-12-31' loop
        insert into ticks values (k, d, pg_temp.tick(k, d));
      end loop;
    end if;
    -- The payments and the buddy note, at their moments.
    if t = '2027-01-01 07:00+00' then
      update public.miss_items set submitted_at = t, note = 'sent'
       where space_id = pg_temp.s() and owner_id = pg_temp.who('buddy_fee') and kind = 'buddy_note' and status = 'open';
      insert into events values ('buddy_fee', t, 'sends their buddy''s voice note (8am)');
    end if;
    if t = '2027-01-03 13:00+00' then perform pg_temp.pay('due_pays'); end if;
    if t = '2027-01-04 11:00+00' then perform pg_temp.pay('buddy_fee'); end if;
    if t = '2027-01-10 14:00+00' then perform pg_temp.pay('new_pays'); end if;
    -- The payments Worker, every minute: card renewals due now; the card is refused.
    for r in select * from public.claim_renewals(20) loop
      insert into events values (pg_temp.k((select user_id from public.subscriptions where id = r.subscription_id)), t, 'card charged and refused');
      perform public.renewal_failed(r.reference, 'Insufficient Funds');
    end loop;
    -- The close, every minute (as the Worker's queue runs it).
    perform private.enqueue_day_closes(t, 60, 500, pg_temp.s());
    perform private.process_day_close_batch(t, 500, pg_temp.s());
    if m in (5, 20, 35, 50) then perform private.queue_due_notifications(); end if;
    if m = 10 then perform private.trial_payments(); perform private.block_lapsed_memberships(); end if;
    if m = 40 then perform private.renewal_reminders(); end if;
    perform pg_temp.collect();
    -- 9pm: what the family and the buddy see of each member.
    if (t at time zone 'Africa/Lagos')::time = time '21:00' then
      perform pg_temp.as_member('no_fee');
      v_view := public.family_space(pg_temp.s())::jsonb;
      reset role;
      insert into views select pg_temp.k((x.value ->> 'user_id')::uuid), d, 'family',
             'pct ' || coalesce(x.value ->> 'pct', '-') || ', paused ' || coalesce(x.value ->> 'paused', '-') || ', quiet ' || coalesce(x.value ->> 'quiet_days', '-')
        from jsonb_path_query(v_view, '$.** ? (exists(@.user_id) && exists(@.pct))') x(value)
       where (x.value ->> 'me') is distinct from 'true';
      for k in select a from (values ('due_pays', 'due_never'), ('due_never', 'due_pays'), ('new_pays', 'new_never'), ('new_never', 'new_pays'),
                                     ('paused', 'paid_jan'), ('buddy_fee', 'blocked'), ('blocked', 'buddy_fee')) v (a, b) loop
        perform pg_temp.as_member((select b from (values ('due_pays', 'due_never'), ('due_never', 'due_pays'), ('new_pays', 'new_never'), ('new_never', 'new_pays'),
                                     ('paused', 'paid_jan'), ('buddy_fee', 'blocked'), ('blocked', 'buddy_fee')) w (a, b) where a = k));
        v_view := public.my_buddy(pg_temp.s())::jsonb;
        reset role;
        insert into views values (k, d, 'buddy', coalesce((v_view - 'user_id' - 'first_name' - 'avatar_url')::text, '-'));
      end loop;
    end if;
    t := t + interval '5 minutes';
  end loop;
end $$;

-- The exact minute ticking stops: the first minute the membership fee is overdue, to the minute.
create temp table stops on commit drop as
select k, (select min(x) from generate_series(timestamptz '2026-12-31 22:00+00', '2027-01-20 22:59+00', interval '1 minute') x
            where exists (select 1 from private.overdue_items(pg_temp.s(), pg_temp.who(k), x) o where o.note = 'membership fee')) as stops_at,
       (select grace_ends_at from public.subscriptions where user_id = pg_temp.who(k)) as last_moment
  from kinds;

-- The table --------------------------------------------------------------------------------------------------------------
select 'member|' || k || '|' || about from kinds order by n;
select 'event|' || k || '|' || pg_temp.lagos(at) || '|' || what from events order by k, at;
select 'notice|' || k || '|' || pg_temp.lagos(queued) || '|' || pg_temp.lagos(send_after) || '|' || case when urgent then 'urgent' else '' end || '|' || title || '|' || body
  from notes order by k, queued, title;
select 'stops|' || k || '|' || coalesce(pg_temp.lagos(stops_at), 'never') || '|' || coalesce(pg_temp.lagos(last_moment), '-') from stops order by k;
select 'refused|' || k || '|' || to_char(day, 'Dy DD Mon') || '|' || result from ticks where result not like 'ok%' order by k, day;
select 'day|' || pg_temp.k(user_id) || '|' || to_char(day, 'DD') || '|' || status::text || case when blocked then ' (blocked)' else '' end
  from public.day_results where space_id = pg_temp.s() and day between '2026-12-30' and '2027-01-20' order by user_id, day;
select 'sub|' || pg_temp.k(user_id) || '|' || status::text || '|' || coalesce(pg_temp.lagos(current_period_end), '-') from public.subscriptions where space_id = pg_temp.s() order by user_id;
select distinct on (k, who, what) 'view|' || k || '|' || who || '|' || to_char(day, 'DD') || '|' || what from views order by k, who, what, day;

-- The checks -------------------------------------------------------------------------------------------------------------
create temp table checks (n serial, ok boolean, name text) on commit drop;
insert into checks (ok, name) select count(*) = 0, 'nobody who pays no fee, or is paid to 31 January, is told to pay ('
       || coalesce(string_agg(distinct k, ', '), 'none') || ')'
  from notes where k in ('no_fee', 'paid_jan', 'blocked') and (title || body) ~* '(pay|membership|renew|fee|due today)';
insert into checks (ok, name) select coalesce(bool_and(stops_at > last_moment), true) and coalesce(bool_and(stops_at = date_trunc('minute', last_moment) + interval '1 minute'), true),
       'nobody is blocked before their last moment, and each one from the next minute (' || string_agg(k || ' ' || pg_temp.lagos(stops_at), ', ') || ')'
  from stops where stops_at is not null;
-- The same words twice on one day (a notice that comes each morning or evening is one a day).
insert into checks (ok, name) select count(*) = 0, 'no two notices say the same thing to the same person on one day (' || coalesce(string_agg(k || ': ' || title, '; '), 'none') || ')'
  from (select k, title from notes group by k, (queued at time zone 'Africa/Lagos')::date, title, body having count(*) > 1) x;
-- Two different notices about the fee in the same hour.
insert into checks (ok, name) select count(*) = 0, 'no two different fee notices reach one person within an hour (' || coalesce(string_agg(distinct k || ': ' || t1 || ' / ' || t2, '; '), 'none') || ')'
  from (select a.k, a.title as t1, b.title as t2 from notes a join notes b on b.k = a.k and b.nid <> a.nid and a.title < b.title
         and abs(extract(epoch from b.queued - a.queued)) < 3600
         and (a.title || a.body) ~* '(pay|membership|renew|due today|free days|ticking is paused)'
         and (b.title || b.body) ~* '(pay|membership|renew|due today|free days|ticking is paused)') x;
insert into checks (ok, name) select count(*) = 0, 'nobody is blocked at midnight on 1 January (' || coalesce(string_agg(k, ', '), 'none') || ')'
  from stops where stops_at < '2027-01-01 08:00+00';
insert into checks (ok, name) select count(*) = 0, 'nobody who paid is ever refused a tick (' || coalesce(string_agg(distinct k, ', '), 'none') || ')'
  from ticks where k in ('due_pays', 'new_pays', 'buddy_fee', 'paid_jan', 'no_fee') and result not like 'ok%';
insert into checks (ok, name) select count(*) = 0, 'the family and buddies never see a fee (' || coalesce(string_agg(distinct k, ', '), 'none') || ')'
  from views where what ~* '(fee|pay|membership|subscri)';
select '1..' || count(*) from checks;
select case when ok then 'ok ' else 'not ok ' end || n || ' - ' || name from checks order by n;
rollback;
