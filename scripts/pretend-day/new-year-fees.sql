-- NEW-YEAR-FEES (Reviewer, #830 28 Dec 11:49 and 12:26): the money over the New Year. CHANGEOVER proves the prayers from
-- 30 December to 2 January; this proves the fees from 30 December to 12 January (half 1, when most members' dates fall
-- together) and on through a quiet month to 10 February (half 2, psql -v half=2), with Ramadan's first night on the 7th. Made-up
-- members, one of each kind, in a made-up group (WMT's rules, a N5,000 month, 10 free days). Every hour the jobs run as
-- they do live (the notice sweep at :00; free days, lapsed fees and the renewals the payments Worker charges at :10; the
-- renewal reminders at :40), every tick goes through public.set_task_done, every close through the Worker's queue, every
-- pause, payment and rule through the app's own calls.
--
-- For each member and day, what it should be is worked out here by its own arithmetic from the plan (the `money` table and
-- pg_temp.expect below), never by calling the functions it checks: what they owe and the date they see at
-- 9:50pm, whether their noon ticks count, how the day closes, and which fee notices reach them that day.
--
-- Two things carry the real clock, not the pretend one, so the pretend lends them its own moment: when a pause is saved
-- (PAUSE-FEE's start date is moved to the pretend's side of it, as its own test does), and when a checkout opens (set to
-- the moment it opens, as claim_renewals does for card renewals).
-- One transaction, rolled back. Run by PRETEND_FILE=new-year-fees scripts/pretend-day/run.sh (PRETEND_HALF=2 for half 2), or
-- from Actions: Pretend day, file "new-year-fees half 1" or "half 2". The Reviewer runs both before each release.
-- DELETE AFTER 10 FEBRUARY 2027, with its choice in .github/workflows/pretend-day.yml and PRETEND_FILE in run.sh: by then
-- its dates are all past.
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned
\if :{?half}
\else
  \set half 1
\endif
begin;
select set_config('pretend.half', :'half', true) is null;
\if :{?apart}
select set_config('pretend.apart', :'apart', true) is null;
\else
select set_config('pretend.apart', '0', true) is null;
\endif
-- psql -v calm=1: CALM-PAUSED's switch on (20270222998500, where it's in).
\if :{?calm}
update public.platform_flags set enabled = true where key = 'calm_paused';
\endif
set local search_path = public, extensions;

create temp table seen (member text, day date, what text, value text) on commit drop;
-- FEE-WATCH's checks (scripts/fee-watch/checks.sql), run every morning of the pretend: all should find nothing.
\ir ../fee-watch/checks.sql
create temp table kinds (k text primary key, n int unique, about text) on commit drop;
insert into kinds values
  ('returning',     1, 'paused 22 to 31 December (made on the 21st), back on the 1st; the fee falls due on the 1st, by link; never pays'),
  ('new_joiner',    2, 'joins and accepts the rules on the 31st; the 1st is Day 1, so the 10 free days are the 1st to the 10th'),
  ('free_end_30',   3, 'free days 21 to 30 December; never pays'),
  ('paid_ahead',    4, 'already paid to 31 January'),
  ('no_fee',        5, 'marked as not paying by the owner on 20 December; a fee date of 1 January passes'),
  ('saved_card',    6, 'a saved card; renews on the 1st'),
  ('paused_before', 7, 'paused 30 December to 3 January, made on the 29th; the fee falls due on the 2nd before the pause; never pays'),
  ('paused_after',  8, 'paused 3 to 7 January, made on the 2nd; the fee falls due on the 5th before the pause; never pays'),
  ('late_4',        9, 'the fee falls due on the 1st, by link; pays at noon on the 4th, and the payment arrives at once'),
  ('late_8',       10, 'the fee falls due on the 1st, by link; opens the checkout at noon on the 8th, and the transfer arrives 40 minutes later'),
  ('paused_20jan', 11, 'the fee falls due on the 25th; paused 22 to 28 January, made on the 20th; pays at noon on the 29th'),
  ('never_pays',   12, 'the fee falls due on 15 January, by link; never pays'),
  ('day5_twice',   13, 'the fee falls due on the 1st, by link; pays on the last day the app gives, two months running'),
  ('admin',        18, 'an admin'),
  ('owner',        19, 'the group''s owner');

-- The plan. due: the day the fee falls due before any pause moves it (at 11am; at the end of the free days for a trial).
-- trial_to: the last free day. pays: the days they pay (at noon). early_from: from that day, they pay by link two days
-- before the date the app gives. last_day_payer: pays on the last day the app gives. first_day: their first counted day.
create temp table money (k text primary key, kind text, due date, trial_to date, pause_from date, pause_to date, pause_made date,
                         pays date[] default '{}', card boolean default false, first_day date default '2026-12-02',
                         early_from date, last_day_payer boolean default false) on commit drop;
insert into money (k, kind, due, trial_to, pause_from, pause_to, pause_made, pays, card, first_day, early_from, last_day_payer) values
  ('returning',     'renew',  '2026-12-22', null,         '2026-12-22', '2026-12-31', '2026-12-21', '{}',           false, '2026-12-02', null,         false),
  ('new_joiner',    'trial',  null,         '2027-01-10', null,         null,         null,         '{2027-01-13}', false, '2027-01-01', null,         false),
  ('free_end_30',   'trial',  null,         '2026-12-30', null,         null,         null,         '{}',           false, '2026-12-21', null,         false),
  ('paid_ahead',    'renew',  '2027-02-01', null,         null,         null,         null,         '{}',           false, '2026-12-02', '2027-01-13', false),
  ('no_fee',        'exempt', '2027-01-01', null,         null,         null,         null,         '{}',           false, '2026-12-02', null,         false),
  ('saved_card',    'renew',  '2027-01-01', null,         null,         null,         null,         '{}',           true,  '2026-12-02', null,         false),
  ('paused_before', 'renew',  '2027-01-02', null,         '2026-12-30', '2027-01-03', '2026-12-29', '{}',           false, '2026-12-02', null,         false),
  ('paused_after',  'renew',  '2027-01-05', null,         '2027-01-03', '2027-01-07', '2027-01-02', '{}',           false, '2026-12-02', null,         false),
  ('late_4',        'renew',  '2027-01-01', null,         null,         null,         null,         '{2027-01-04}', false, '2026-12-02', '2027-01-13', false),
  ('late_8',        'renew',  '2027-01-01', null,         null,         null,         null,         '{2027-01-08}', false, '2026-12-02', '2027-01-13', false),
  ('paused_20jan',  'renew',  '2027-01-25', null,         '2027-01-22', '2027-01-28', '2027-01-20', '{2027-01-29}', false, '2026-12-02', null,         false),
  ('never_pays',    'renew',  '2027-01-15', null,         null,         null,         null,         '{}',           false, '2026-12-02', null,         false),
  ('day5_twice',    'renew',  '2027-01-01', null,         null,         null,         null,         '{}',           false, '2026-12-02', null,         true);

-- THE RULES, by their own arithmetic (Terms; PAY-04; FEE-DEADLINE; PAUSE-FEE, Muheez 28 Dec; SAME-DATE, Muheez 28 Dec):
--   * a fee is due on its date; it can be paid until 11pm on the 5th day after; from the next day ticking pauses until it's
--     paid, and those days are missed;
--   * a renewal by card is charged on its date; by link, they're told the day before and on the day; the last day, from
--     9am; the day after it "Ticking is paused", and each later day "still paused" morning and evening;
--   * a pause made before 1 January moves the fee date on by its length; made from 1 January (PAUSE-FEE in), it doesn't;
--   * the free days end at 11pm on the 10th day, the fee is due then, and they're told two days before and when they end;
--   * a first month starts the day they pay (when the free days end, if paid during them); paid early, the next month
--     follows the paid one; a renewal paid late inside the days to pay keeps its date (SAME-DATE in); before SAME-DATE,
--     and after the last day while that's undecided, it starts the day they pay; "Your payment arrived" for a renewal
--     paid after its date;
--   * Taraweeh, from Ramadan's first night (7 February), is a bonus: it never changes the day, and it can't be ticked
--     while ticking is paused.
create function pg_temp.rule_in() returns boolean language sql as $$ select to_regproc('private.pause_fee_rule_from') is not null $$;
create function pg_temp.same_in() returns boolean language sql as $$ select to_regproc('private.same_date_period') is not null $$;
create function pg_temp.paused(p money, d date) returns boolean language sql as $$ select coalesce(d between p.pause_from and p.pause_to, false) $$;
create function pg_temp.words(d date) returns text language sql as $$ select to_char(d, 'FMDD FMMonth') $$;
create function pg_temp.dayname(d date) returns text language sql as $$ select to_char(d, 'FMDay FMDD FMMonth') $$;
-- Day by day from 28 December to 10 February: what each one should see, owe and be told, and whether they can tick.
-- Internal rows: '_deadline' and '_paid to', for the dates inside the notices.
create function pg_temp.expect(m money) returns table (day date, what text, value text) language plpgsql as $$
declare
  d date := '2026-12-28';
  st text;            -- none, trial, paid, owing, overdue
  v_due date;         -- the date the fee falls due (paid), or fell due (owing, overdue)
  v_last date;        -- the last day to pay
  v_trial date := m.trial_to;
  v_first boolean := false;   -- owing a first month (after free days)
  v_told text[];
  v_tick text;
  v_paid_now boolean;
  v_from text;
begin
  st := case when m.kind = 'exempt' then 'exempt' when m.kind = 'trial' and m.first_day > d then 'none' when m.kind = 'trial' then 'trial' else 'paid' end;
  v_due := m.due;
  if m.pause_made < d and (m.pause_made < date '2027-01-01' or not pg_temp.rule_in()) then v_due := v_due + (m.pause_to - m.pause_from + 1); end if;
  while d <= date '2027-02-10' loop
    v_told := '{}'; v_paid_now := false; v_from := st;
    if st = 'none' and d >= m.first_day then st := 'trial'; end if;
    -- 9am: a pause made today moves the date, by the rule in force.
    if m.pause_made = d and st = 'paid' and (d < date '2027-01-01' or not pg_temp.rule_in()) then v_due := v_due + (m.pause_to - m.pause_from + 1); end if;
    -- The morning's notices.
    if st = 'paid' and d = v_due - 1 then
      v_told := v_told || (case when m.card then 'Your membership renews on ' else 'Your next month starts ' end || pg_temp.dayname(v_due));
    end if;
    if st = 'trial' and d = v_trial - 2 then v_told := v_told || ('Your 10 days end ' || pg_temp.dayname(v_trial)); end if;
    if st = 'owing' and d = v_last then v_told := v_told || 'Last day to pay'::text; end if;
    if st = 'overdue' then v_told := v_told || case when d = v_last + 1 then 'Ticking is paused' else 'Ticking is still paused' end; end if;
    -- 11am: the date. A card is charged; by link, it's due.
    if st = 'paid' and d = v_due then
      if m.card then v_due := (v_due + interval '1 month')::date;
      else st := 'owing'; v_last := v_due + 5; v_first := false; v_told := v_told || 'Your membership is due today'::text; end if;
    end if;
    -- Noon: they pay.
    if d = any (m.pays) or (m.early_from <= d and st = 'paid' and not m.card and d = v_due - 2) or (m.last_day_payer and st = 'owing' and d = v_last) then
      v_paid_now := true;
      if st = 'trial' then v_due := (v_trial + interval '1 month')::date;
      elsif st in ('owing', 'overdue') and v_first then v_due := (d + interval '1 month')::date;
      elsif st = 'owing' then
        v_due := case when pg_temp.same_in() then (v_due + interval '1 month')::date else (d + interval '1 month')::date end;
        v_told := v_told || 'Your payment arrived'::text;
      elsif st = 'overdue' then   -- after the last day: SAME-DATE keeps the date unless a whole month late (Muheez, 28 Dec)
        v_due := case when pg_temp.same_in() and d < (v_due + interval '1 month')::date then (v_due + interval '1 month')::date else (d + interval '1 month')::date end;
        v_told := v_told || 'Your payment arrived'::text;
      elsif st = 'paid' then v_due := (v_due + interval '1 month')::date;
      end if;
      st := 'paid';
    end if;
    -- Noon (a transfer paid after the last day arrives after the noon ticks): the ticks.
    v_tick := case when pg_temp.paused(m, d) or d < m.first_day then '-'
                   when v_from = 'overdue' and v_paid_now then 'ticking_blocked, then yes'
                   when st = 'overdue' then 'ticking_blocked' else 'yes' end;
    -- 8 to 9pm: the evening's "still paused".
    if st = 'overdue' and d > v_last + 1 then v_told := v_told || 'Ticking is still paused'::text; end if;
    day := d;
    what := 'tick'; value := v_tick; return next;
    what := 'day'; value := case when pg_temp.paused(m, d) then 'paused' when d < m.first_day then 'doesn''t count'
                                 when st = 'overdue' then 'missed' else 'perfect' end; return next;
    what := 'shown'; value := case st when 'exempt' then 'no fee' when 'none' then 'not started' when 'trial' then 'free days to ' || pg_temp.words(v_trial)
                                      when 'paid' then 'paid to ' || pg_temp.words(v_due - 1) when 'owing' then 'pay by 11pm ' || pg_temp.words(v_last)
                                      else 'overdue' end; return next;
    what := 'owes'; value := case when st in ('owing', 'overdue') then 'N5,000' else '-' end; return next;
    what := 'taraweeh'; value := case when d < date '2027-02-07' then null when pg_temp.paused(m, d) then '-' when st = 'overdue' then 'ticking_blocked' else 'yes' end;
    if value is not null then return next; end if;
    what := '_deadline'; value := case st when 'owing' then pg_temp.dayname(v_last) when 'paid' then pg_temp.dayname(v_due + 5)
                                          when 'trial' then pg_temp.dayname(v_trial + 5) end; if value is not null then return next; end if;
    what := '_paid to'; value := case when st = 'paid' then pg_temp.words(v_due - 1) end; if value is not null then return next; end if;
    -- 11pm: the free days end; the last day to pay ends.
    if st = 'trial' and d = v_trial then
      st := 'owing'; v_due := v_trial; v_last := v_trial + 5; v_first := true; v_told := v_told || 'Your 10 days have ended'::text;
    elsif st = 'owing' and d = v_last then st := 'overdue';
    end if;
    what := 'told'; value := coalesce(nullif(array_to_string(v_told, ' | '), ''), '-'); return next;
    d := d + 1;
  end loop;
end $$;

create function pg_temp.u(n int) returns uuid language sql immutable as $$ select ('fe000000-0000-4000-8000-0000000000' || lpad(n::text, 2, '0'))::uuid $$;
create function pg_temp.who(p_k text) returns uuid language sql as $$ select pg_temp.u(n) from kinds where k = p_k $$;
create function pg_temp.s() returns uuid language sql immutable as $$ select 'fe000000-0000-4000-8000-0000000000aa'::uuid $$;
create function pg_temp.at(p_ts timestamptz) returns void language sql as $$ select set_config('wmt.test_now', p_ts::text, true) is null $$;
create function pg_temp.today() returns date language sql as $$ select (private.rules_now() at time zone 'Africa/Lagos')::date $$;
create function pg_temp.note(p_k text, p_what text, p_value text) returns void language sql as $$
  insert into seen values (p_k, pg_temp.today(), p_what, coalesce(p_value, '-')) $$;
create function pg_temp.as_member(p_k text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.who(p_k), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
-- PAUSE-FEE's start date, on the pretend's side of the real clock a pause is saved with (its own test does the same).
create temp table as_shipped (d date) on commit drop;
do $$ declare v date; begin
  if to_regproc('private.pause_fee_rule_from') is not null then execute 'select private.pause_fee_rule_from()' into v; end if;
  insert into as_shipped values (v);
end $$;
create function pg_temp.rule_from(p date) returns void language plpgsql as $$
begin
  if to_regproc('private.pause_fee_rule_from') is null then return; end if;
  execute format($f$create or replace function private.pause_fee_rule_from() returns date language sql immutable set search_path = '' as $b$ select %L::date $b$ $f$, p);
end $$;
create function pg_temp.admin_pause(p_k text) returns void language plpgsql as $$
declare m money := (select x from money x where x.k = p_k);
begin
  perform pg_temp.rule_from(case when pg_temp.today() < coalesce((select d from as_shipped), date '2027-01-01') then date '2999-01-01' else date '2000-01-01' end);
  perform pg_temp.as_member('admin');
  perform public.admin_create_pause(pg_temp.s(), pg_temp.who(p_k), m.pause_from, m.pause_to, true, '{}', 'A made-up reason for these test days.');
  execute 'reset role';
  perform pg_temp.rule_from((select d from as_shipped));
end $$;
-- Tick everything on Today, as the app does. Each refusal once.
create function pg_temp.tick(p_k text) returns text language plpgsql as $$
declare t record; v_errs text[] := '{}';
begin
  for t in select x.id from private.tasks_on(pg_temp.s(), pg_temp.who(p_k), pg_temp.today()) x loop
    begin
      perform pg_temp.as_member(p_k);
      perform public.set_task_done(t.id, pg_temp.today(), true, gen_random_uuid());
      execute 'reset role';
    exception when others then
      execute 'reset role';
      if not sqlerrm = any (v_errs) then v_errs := v_errs || sqlerrm; end if;
    end;
  end loop;
  return coalesce(nullif(array_to_string(v_errs, ','), ''), 'yes');
end $$;
-- Tick tonight's bonus (Taraweeh in Ramadan), as the app does.
create function pg_temp.tick_bonus(p_k text) returns text language plpgsql as $$
declare t record; v_errs text[] := '{}'; v_n int := 0;
begin
  for t in select x.id from private.bonus_on(pg_temp.s(), pg_temp.who(p_k), pg_temp.today()) x loop
    v_n := v_n + 1;
    begin
      perform pg_temp.as_member(p_k);
      perform public.set_task_done(t.id, pg_temp.today(), true, gen_random_uuid());
      execute 'reset role';
    exception when others then
      execute 'reset role';
      if not sqlerrm = any (v_errs) then v_errs := v_errs || sqlerrm; end if;
    end;
  end loop;
  return case when v_n = 0 then 'no Taraweeh' else coalesce(nullif(array_to_string(v_errs, ','), ''), 'yes') end;
end $$;
-- A payment by link: the checkout opens (stamped with the moment it opens, as claim_renewals stamps card renewals), and
-- the money arrives later through the call the Worker's webhook makes.
create temp table checkouts (k text primary key, reference text, amount bigint, currency text) on commit drop;
create function pg_temp.open_checkout(p_k text) returns void language plpgsql as $$
declare v jsonb;
begin
  v := public.begin_membership_payment(pg_temp.s(), pg_temp.who(p_k), 'pretend-' || p_k || '@example.test');
  update public.payments set created_at = private.rules_now() where reference = v ->> 'reference';
  insert into checkouts values (p_k, v ->> 'reference', (v ->> 'amount_kobo')::bigint, v ->> 'currency');
end $$;
create function pg_temp.money_arrives(p_k text) returns text language sql as $$
  select public.apply_payment_success(c.reference, jsonb_build_object('status', 'success', 'amount', c.amount, 'currency', c.currency,
           'channel', 'bank_transfer', 'paid_at', private.rules_now(), 'customer', jsonb_build_object('email', 'pretend-' || p_k || '@example.test')))
    from checkouts c where c.k = p_k $$;
-- The jobs at :10 (free days, lapsed fees, and the payments Worker: claim what's due, charge each saved card, which here
-- always goes through, and apply the result) and at :40 (renewal reminders).
create function pg_temp.jobs_10() returns void language plpgsql as $$
declare r record;
begin
  perform private.trial_payments();
  perform private.block_lapsed_memberships();
  for r in select * from public.claim_renewals(50) loop
    perform public.apply_payment_success(r.reference, jsonb_build_object('status', 'success', 'amount', r.amount_kobo, 'currency', r.currency,
              'channel', 'card', 'paid_at', private.rules_now(), 'authorization', jsonb_build_object('authorization_code', r.authorization_code,
              'reusable', true, 'last4', '4081', 'brand', 'visa', 'exp_month', '12', 'exp_year', '2030'), 'customer', jsonb_build_object('email', r.email)));
  end loop;
end $$;
-- The close, as the Worker runs it, until nothing is left to close (it runs again every few minutes; each run queues one
-- day a member).
create function pg_temp.close(p_at timestamptz) returns void language plpgsql as $$
begin
  perform pg_temp.at(p_at);
  for i in 1..20 loop
    exit when private.enqueue_day_closes(private.rules_now(), 60, 500, pg_temp.s()) = 0;
    perform private.process_day_close_batch(private.rules_now(), 500, pg_temp.s());
  end loop;
end $$;
-- At 9:50pm: the date Membership shows (as membershipStatus in src/lib/membershipWords.ts puts it) and what they owe.
create function pg_temp.shown(p_k text) returns text language sql as $$
  select case when private.pays_no_fee(pg_temp.s(), pg_temp.who(p_k)) then 'no fee'
              when s.id is null then 'not started'
              when s.status = 'trialing' then 'free days to ' || pg_temp.words((s.trial_ends_at at time zone 'Africa/Lagos')::date)
              when s.status = 'active' and s.current_period_end < private.rules_now() and s.next_charge_at is not null
                then 'was due ' || pg_temp.words((s.current_period_end at time zone 'Africa/Lagos')::date) || ', until ' || pg_temp.words((s.next_charge_at at time zone 'Africa/Lagos')::date)
              when s.status = 'active' then 'paid to ' || pg_temp.words(((s.current_period_end - interval '1 day') at time zone 'Africa/Lagos')::date)
              when s.status = 'past_due' then 'pay by ' || lower(to_char(s.grace_ends_at at time zone 'Africa/Lagos', 'FMHH12am')) || ' '
                                              || pg_temp.words((s.grace_ends_at at time zone 'Africa/Lagos')::date)
              when s.status = 'blocked' then 'overdue' else s.status::text end
    from (select 1) one left join lateral (select * from public.subscriptions x where x.space_id = pg_temp.s() and x.user_id = pg_temp.who(p_k)
                                             and x.status not in ('cancelled', 'ended') order by x.created_at desc limit 1) s on true $$;
create function pg_temp.owes(p_k text) returns text language sql as $$
  select coalesce((select 'N5,000' from public.subscriptions x where x.space_id = pg_temp.s() and x.user_id = pg_temp.who(p_k)
                    and x.status in ('past_due', 'blocked') limit 1), '-')
      || coalesce(' and ' || (select string_agg(kind::text, ',' order by kind::text) from public.miss_items
                               where space_id = pg_temp.s() and owner_id = pg_temp.who(p_k) and status <> 'void'), '') $$;
grant select on kinds, money, as_shipped to authenticated;
grant select, insert on seen to authenticated;
grant execute on all functions in schema pg_temp to authenticated;

-- The group: WMT's rules, a N5,000 month with 10 free days.
select pg_temp.at('2026-12-01 09:00+00');
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'new-year-fees', 'New Year fees');
insert into public.space_settings (space_id, salah_built_in, miss_reflection_note, miss_buddy_note, miss_pledge_kobo, blocked_day_is_missed, miss_notes_whatsapp)
values (pg_temp.s(), true, true, true, 500000, true, true);
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days) values ('fe000000-0000-4000-8000-0000000000ab', pg_temp.s(), 'Monthly', 500000, 10);
insert into auth.users (id, email) select pg_temp.u(n), 'pretend-' || k || '@example.test' from kinds where k <> 'new_joiner';
update public.profiles p set first_name = 'Member', gender = 'brother', time_zone = 'Africa/Lagos' from kinds k where p.id = pg_temp.u(k.n);
insert into public.memberships (space_id, user_id, created_at, role)
select pg_temp.s(), pg_temp.u(n), '2026-12-01 09:00+00', (case when k in ('admin', 'owner') then k else 'member' end)::public.space_role
  from kinds where k <> 'new_joiner';
update public.tasks set effective_from = '2026-12-02' where space_id = pg_temp.s() and builtin is not null;
insert into public.goals (id, space_id, owner_id, month, pillar, title, target_value, target_unit)
select gen_random_uuid(), pg_temp.s(), pg_temp.u(n), m::date, 'faith'::public.pillar, 'Goal', 30, 'days'
  from kinds cross join (values ('2026-12-01'), ('2027-01-01'), ('2027-02-01')) v (m) where k not in ('new_joiner', 'admin', 'owner');
insert into public.tasks (space_id, owner_id, goal_id, title, effective_from)
select g.space_id, g.owner_id, g.id, 'Action ' || x, g.month from public.goals g cross join generate_series(1, 3) x where g.space_id = pg_temp.s();
-- The week behind them: counted days (paused ones for returning), so nothing is owed going in.
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
select pg_temp.s(), pg_temp.u(n), d::date, case when k = 'returning' and d >= '2026-12-22' then 'paused' else 'met' end::public.day_status, 8, 7, 87, false, false
  from kinds cross join generate_series(date '2026-12-21', date '2026-12-27', interval '1 day') d where k <> 'new_joiner';
-- Their memberships as they stand (made-up history). The saved card has a reusable authorization (a made-up code).
insert into public.subscriptions (space_id, user_id, plan_id, status, trial_ends_at, current_period_start, current_period_end, next_charge_at, created_at)
select pg_temp.s(), pg_temp.who(m.k), 'fe000000-0000-4000-8000-0000000000ab',
       case when m.kind = 'trial' then 'trialing' else 'active' end::public.subscription_status,
       case when m.kind = 'trial' then private.lock_at(pg_temp.s(), pg_temp.who(m.k), m.trial_to) end,
       case when m.kind <> 'trial' then ((m.due - interval '1 month')::date + time '10:00') at time zone 'UTC' end,
       case when m.kind <> 'trial' then (m.due + time '10:00') at time zone 'UTC' end,
       case when m.kind <> 'trial' then (m.due + time '10:00') at time zone 'UTC' end,
       '2026-12-01 09:00+00'
  from money m where m.k <> 'new_joiner';
-- paid_ahead paid on 20 December for January: its invoice.
insert into public.invoices (space_id, user_id, subscription_id, kind, amount_kobo, currency, status, due_at, paid_at, period_start, period_end, plan_id)
select pg_temp.s(), pg_temp.who('paid_ahead'), id, 'membership', 500000, 'NGN', 'paid', '2026-12-20 10:00+00', '2026-12-20 10:00+00',
       current_period_start, current_period_end, plan_id from public.subscriptions where user_id = pg_temp.who('paid_ahead');
insert into public.billing_customers (space_id, user_id, email) values (pg_temp.s(), pg_temp.who('saved_card'), 'pretend-saved_card@example.test');
insert into public.payment_methods (space_id, customer_id, authorization_code, channel, card_brand, last4, exp_month, exp_year, reusable, is_default)
select pg_temp.s(), c.id, 'AUTH_pretend_new_year', 'card', 'visa', '4081', 12, 2030, true, true from public.billing_customers c where c.user_id = pg_temp.who('saved_card');
update public.subscriptions set payment_method_id = (select id from public.payment_methods where authorization_code = 'AUTH_pretend_new_year')
 where user_id = pg_temp.who('saved_card');
-- 20 December: the owner marks no_fee as not paying. 21 December: an admin pauses returning, 22 to 31 December.
select pg_temp.at('2026-12-20 09:00+00');
select pg_temp.as_member('owner');
select public.set_fee_free(pg_temp.s(), pg_temp.who('no_fee'), true, 'Helps run the group''s classes.') is null;
reset role;
select pg_temp.at('2026-12-21 09:00+00');
select pg_temp.admin_pause('returning');
select private.refresh_streak(pg_temp.s(), pg_temp.u(n)) is null from kinds where k <> 'new_joiner';

-- 28 December to 12 January, hour by hour: the notice sweep at :00, the jobs at :10 and :40. At 9am on their days an admin
-- makes the pauses; at 11:20 on the 31st the new joiner signs up and accepts the rules; at noon (:20) everyone who can
-- ticks everything; the late payers open their checkout at 12:15 (late_4's money arrives at once, late_8's transfer at
-- 12:56, after which they tick again); at 9:50pm what Membership shows; at 11:05pm the close.
do $$
declare
  v_at timestamptz := '2026-12-28 00:00+00';
  v_day date;
  v_h int;
  m money;
begin
  while v_at < '2027-02-11 00:00+00' loop
    v_day := (v_at at time zone 'Africa/Lagos')::date;
    v_h := extract(hour from v_at at time zone 'Africa/Lagos');
    perform pg_temp.at(v_at);
    perform private.queue_due_notifications(); perform private.queue_due_notifications();
    if v_h = 23 then perform pg_temp.close(v_at + interval '5 minutes'); end if;
    perform pg_temp.at(v_at + interval '10 minutes');
    perform pg_temp.jobs_10();
    if v_h = 9 then
      for m in select * from money where pause_made = v_day loop perform pg_temp.at(v_at + interval '20 minutes'); perform pg_temp.admin_pause(m.k); end loop;
    end if;
    if v_h = 11 and v_day = '2026-12-31' then
      perform pg_temp.at(v_at + interval '20 minutes');
      insert into auth.users (id, email) values (pg_temp.who('new_joiner'), 'pretend-new_joiner@example.test');
      update public.profiles set first_name = 'Member', gender = 'brother', time_zone = 'Africa/Lagos' where id = pg_temp.who('new_joiner');
      perform private.join_membership(pg_temp.s(), pg_temp.who('new_joiner'), 'member', '{}'::jsonb, null, null);
      perform pg_temp.as_member('new_joiner');
      perform public.accept_covenant(pg_temp.s());
      execute 'reset role';
      -- Saved with the real clock: the pretend's own moment, as for a checkout.
      update public.memberships set created_at = private.rules_now() where space_id = pg_temp.s() and user_id = pg_temp.who('new_joiner');
    end if;
    if v_h = 12 then
      -- Who pays today: on their own days; two days before the date the app gives them; or on the last day it gives them.
      perform pg_temp.at(v_at + interval '15 minutes');
      for m in select x.* from money x left join lateral (select * from public.subscriptions s where s.space_id = pg_temp.s() and s.user_id = pg_temp.who(x.k)
                                                            and s.status not in ('cancelled', 'ended') order by s.created_at desc limit 1) s on true
                where v_day = any (x.pays)
                   or (x.early_from <= v_day and not x.card and s.status = 'active' and (s.next_charge_at at time zone 'Africa/Lagos')::date = v_day + 2)
                   or (x.last_day_payer and s.status = 'past_due' and (s.grace_ends_at at time zone 'Africa/Lagos')::date = v_day) loop
        perform pg_temp.at(v_at + interval '15 minutes');
        delete from checkouts where k = m.k;
        perform pg_temp.open_checkout(m.k);
        -- late_8's transfer on the 8th takes 40 minutes (below); every other payment arrives at once.
        if not (m.k = 'late_8' and v_day = any (m.pays)) then
          perform pg_temp.at(v_at + interval '16 minutes'); perform pg_temp.note(m.k, 'paid', pg_temp.money_arrives(m.k));
        end if;
      end loop;
      perform pg_temp.at(v_at + interval '20 minutes');
      for m in select * from money where not pg_temp.paused(money, v_day) and v_day >= first_day loop
        perform pg_temp.note(m.k, 'tick', pg_temp.tick(m.k));
      end loop;
      perform pg_temp.tick('admin'); perform pg_temp.tick('owner');   -- the admins tick too (no fee for them)
    end if;
    perform pg_temp.at(v_at + interval '40 minutes');
    perform private.renewal_reminders();
    if v_h = 12 and exists (select 1 from checkouts where k = 'late_8') and exists (select 1 from money where k = 'late_8' and v_day = any (pays)) then
      perform pg_temp.at(v_at + interval '56 minutes');
      perform pg_temp.note('late_8', 'paid', pg_temp.money_arrives('late_8'));
      perform pg_temp.at(v_at + interval '57 minutes');
      perform pg_temp.note('late_8', 'tick after paying', pg_temp.tick('late_8'));
    end if;
    -- psql -v apart=1: the prayers' date (PRAYERS-APART), set at 11:45pm on the 30th as planned: from 1 January the five
    -- prayers stand apart (they tick everything, so their days don't change).
    if current_setting('pretend.apart') = '1' and v_h = 23 and v_day = '2026-12-30' then
      perform pg_temp.at(v_at + interval '45 minutes');
      update public.space_settings set prayers_apart_from = date '2027-01-01' where space_id = pg_temp.s();
    end if;
    if v_h = 7 and v_day >= '2026-12-30' then   -- 7:15am: FEE-WATCH, as it will run in January
      perform pg_temp.at(v_at + interval '15 minutes');
      perform pg_temp.note('everyone', 'watch', coalesce((select string_agg(w.kind || ' ' || w.detail, '; ')
                 from pg_temp.fee_watch(private.rules_now(), '2026-12-27 23:00+00', '2026-12-01 00:00+00') w where w.space_id = pg_temp.s()), '0'));
    end if;
    if v_h = 21 and v_day >= '2027-02-07' then   -- Ramadan's nights: Taraweeh, a bonus
      perform pg_temp.at(v_at + interval '30 minutes');
      for m in select * from money where not pg_temp.paused(money, v_day) and v_day >= first_day loop
        perform pg_temp.note(m.k, 'taraweeh', pg_temp.tick_bonus(m.k));
      end loop;
    end if;
    if v_h = 21 then
      perform pg_temp.at(v_at + interval '50 minutes');
      perform pg_temp.note(k, 'shown', pg_temp.shown(k)) from money;
      perform pg_temp.note(k, 'owes', pg_temp.owes(k)) from money;
    end if;
    v_at := v_at + interval '1 hour';
  end loop;
end $$;

-- The window: half 1, 30 December to 12 January; half 2, 13 January to 10 February.
create temp table days as
select d::date as day from generate_series(case when current_setting('pretend.half') = '2' then date '2027-01-13' else date '2026-12-30' end,
                                           case when current_setting('pretend.half') = '2' then date '2027-02-10' else date '2027-01-12' end, interval '1 day') d;
-- late_8's two tries on the 8th are one line.
update seen s set value = s.value || ', then ' || b.value
  from seen b where s.member = 'late_8' and s.what = 'tick' and b.member = 'late_8' and b.what = 'tick after paying' and b.day = s.day;
delete from seen where what in ('tick after paying', 'paid');
-- How each day closed. No row, or one with nothing to count: the day doesn't count.
insert into seen select m.k, d.day, 'day', coalesce((select case when r.status = 'no_tasks' then 'doesn''t count' else r.status::text end
                                                       from public.day_results r where r.space_id = pg_temp.s()
                                                       and r.user_id = pg_temp.who(m.k) and r.day = d.day), 'doesn''t count')
  from money m cross join days d;
-- The fee notices that reached them each day (the day they're sent, after quiet hours), in the order they came.
create temp table fee_told as
select k.k as member, (n.send_after at time zone 'Africa/Lagos')::date as day, n.title, n.body, n.dedupe_key, n.send_after
  from public.notifications n join kinds k on n.user_id = pg_temp.u(k.n)
 where n.space_id = pg_temp.s() and (n.url like '/you/membership%' or n.title like 'Ticking is%' or n.title like 'Your payment%');
insert into seen select m.k, d.day, 'told', coalesce((select string_agg(f.title, ' | ' order by f.send_after, f.title) from fee_told f
                                                        where f.member = m.k and f.day = d.day), '-')
  from money m cross join days d;
insert into seen select m.k, d.day, 'tick', '-' from money m cross join days d
 where not exists (select 1 from seen s where s.member = m.k and s.day = d.day and s.what = 'tick');
insert into seen select m.k, d.day, 'taraweeh', '-' from money m cross join days d
 where d.day >= '2027-02-07' and not exists (select 1 from seen s where s.member = m.k and s.day = d.day and s.what = 'taraweeh');
delete from seen where day not in (select day from days);

-- What should be, by the day-by-day model above.
create temp table want (member text, day date, what text, value text) on commit drop;
insert into want select m.k, e.day, e.what, e.value from money m cross join lateral pg_temp.expect(m) e where e.day in (select day from days);

-- What we saw, for the log and for the table between two releases.
select '# seen ' || member || ' · ' || to_char(day, 'DD Mon') || ' · ' || what || ': ' || value from seen order by member, what, day;

-- The checks: one per member and what, over the window; a wrong one lists its days.
create temp table checks as
select w.member, w.what, bool_and(s.value is not distinct from w.value) as same,
       string_agg(case when s.value is distinct from w.value then E'\n#   ' || to_char(w.day, 'DD Mon') || ': got ' || coalesce(s.value, '(nothing)') || E'\n#           want ' || w.value end, '' order by w.day) as wrong
  from want w left join seen s on s.member = w.member and s.day = w.day and s.what = w.what
 where w.what not like '\_%'
 group by w.member, w.what;
-- And across everyone: nobody is told the same thing twice (apart from the morning and evening "still paused"), and no fee
-- notice reaches someone who pays no fee or the admins.
insert into checks
select 'everyone', 'no notice twice', count(*) = 0, string_agg(E'\n#   ' || member || ' ' || to_char(day, 'DD Mon') || ': ' || title || ' x' || n, '')
  from (select member, day, title, count(*) n from fee_told where day in (select day from days) group by member, day, title
         having count(*) > case when title = 'Ticking is still paused' then 2 else 1 end) x;
insert into checks
select 'everyone', 'no fee notice to the free or the admins', count(*) = 0, string_agg(E'\n#   ' || member || ' ' || to_char(day, 'DD Mon') || ': ' || title, '')
  from fee_told where member in ('no_fee', 'admin', 'owner') and day in (select day from days);
-- The dates in their words: a notice that gives a last moment to pay names the deadline the model has that day, and one
-- that says what they've paid up to names the model's last paid day.
insert into checks
select m.k, 'dates in the notices', coalesce(bool_and(f.body like '%' || w.value || '%'), true),
       string_agg(case when f.body not like '%' || w.value || '%' then E'\n#   ' || to_char(f.day, 'DD Mon') || ' ' || f.title || ': "' || f.body || E'"\n#           should name ' || w.value end, '' order by f.send_after)
  from money m join fee_told f on f.member = m.k and f.day in (select day from days)
  join want w on w.member = m.k and w.day = f.day
             and w.what = case when f.body like '%by 11pm on %' then '_deadline' when f.body like '%paid up to %' then '_paid to' end
 group by m.k;
insert into checks
select 'everyone', 'FEE-WATCH finds nothing each morning', bool_and(s.value = '0'),
       string_agg(case when s.value <> '0' then E'\n#   ' || to_char(s.day, 'DD Mon') || ': ' || s.value end, '' order by s.day)
  from seen s where s.member = 'everyone' and s.what = 'watch' and s.day in (select day from days);
-- psql -v breaks=1: break one thing at a time on the last evening, and FEE-WATCH must catch each (then it's put back).
\if :{?breaks}
select pg_temp.at('2027-02-10 20:00+00');
create temp table breaks (n int, what text, want text, sql text) on commit drop;
insert into breaks values
  (1, 'a period moved twice', 'payment gave the wrong length',
   $b$update public.invoices i set period_end = i.period_end + interval '1 month' from public.payments p where p.invoice_id = i.id and p.user_id = pg_temp.who('late_4') and p.paid_at > '2027-01-20'$b$),
  (2, 'a notice missing', 'not told it was due',
   $b$delete from public.notifications where user_id = pg_temp.who('never_pays') and dedupe_key like 'renew-link:%'$b$),
  (3, 'a paid member blocked', 'paid but blocked',
   $b$update public.subscriptions set status = 'blocked', unpaid_since = private.rules_now() - interval '6 days', grace_ends_at = private.rules_now() - interval '1 day' where user_id = pg_temp.who('saved_card')$b$),
  (4, 'a fee-free member told to pay', 'no fee but billed',
   $b$insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, send_after) values (pg_temp.s(), pg_temp.who('no_fee'), 'system', 'Your membership is due today', 'Pay from Membership.', '/you/membership', 'broken:4', private.rules_now() - interval '1 hour')$b$),
  (5, 'the same notice twice', 'told twice',
   $b$insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, send_after) select space_id, user_id, kind, title, body, url, 'copy:' || id, send_after from public.notifications where user_id = pg_temp.who('never_pays') and title = 'Last day to pay'$b$),
  (6, 'told to pay after paying', 'told after paying',
   $b$insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, send_after) values (pg_temp.s(), pg_temp.who('saved_card'), 'system', 'Your membership is due today', 'Pay from Membership.', '/you/membership', 'broken:6', private.rules_now() - interval '1 hour')$b$),
  (7, 'free days that never end', 'free days not ended',
   $b$update public.subscriptions set status = 'trialing', trial_ends_at = private.rules_now() - interval '3 hours' where user_id = pg_temp.who('new_joiner')$b$),
  (8, 'due and never asked for', 'due but not asked for',
   $b$update public.subscriptions set next_charge_at = private.rules_now() - interval '3 hours' where user_id = pg_temp.who('paid_ahead')$b$),
  (9, 'less than five days to pay', 'too little time to pay',
   $b$update public.subscriptions set grace_ends_at = unpaid_since + interval '2 days' where user_id = pg_temp.who('never_pays')$b$),
  (10, 'a late payment that moved the date', 'late payment moved the date',
   $b$update public.invoices i set period_start = p.paid_at, period_end = p.paid_at + interval '1 month' from public.payments p where p.invoice_id = i.id and p.user_id = pg_temp.who('day5_twice') and p.paid_at > '2027-02-01'$b$),
  (11, 'a new pause that moved the date', 'a new pause moved the date',
   -- (a pause is saved with the real clock, so the break also gives it the pretend's day, 20 January)
   $b$update public.pauses set created_at = '2027-01-20 08:20+00' where user_id = pg_temp.who('paused_20jan');
      insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details) select z.space_id, z.user_id, 'subscription.paused_fee_moved', 'subscriptions', s.id, jsonb_build_object('days', 7, 'pause', z.id) from public.pauses z join public.subscriptions s on s.user_id = z.user_id where z.user_id = pg_temp.who('paused_20jan')$b$),
  (12, 'the blocking job missed someone', 'should be blocked',
   $b$update public.subscriptions set status = 'past_due' where user_id = pg_temp.who('never_pays')$b$),
  (13, 'a month with nothing behind it', 'period with nothing behind it',
   $b$update public.subscriptions set current_period_start = '2027-02-05 10:00+00', current_period_end = '2027-03-05 10:00+00', next_charge_at = '2027-03-05 10:00+00' where user_id = pg_temp.who('paid_ahead')$b$);
create temp table caught (n int, kinds text) on commit drop;
create function pg_temp.try_break(p_n int) returns text language plpgsql as $$
declare v text;
begin
  execute (select sql from breaks where n = p_n);
  select string_agg(distinct w.kind, ', ' order by w.kind) into v from pg_temp.fee_watch(private.rules_now(), '2026-12-27 23:00+00', '2026-12-01 00:00+00') w
   where w.space_id = pg_temp.s();
  raise exception 'put back' using detail = coalesce(v, '');
exception when others then
  if sqlerrm = 'put back' then
    get stacked diagnostics v = pg_exception_detail;
    return v;
  end if;
  raise;
end $$;
insert into caught select n, pg_temp.try_break(n) from breaks;
insert into checks
select 'FEE-WATCH', 'break ' || lpad(b.n::text, 2) || ': ' || b.what, position(b.want in c.kinds) > 0,
       E'\n#   caught: ' || coalesce(nullif(c.kinds, ''), 'nothing') || E'\n#   want:   ' || b.want
  from breaks b join caught c on c.n = b.n;
select '# break ' || b.n || ' (' || b.what || ') was caught as: ' || coalesce(nullif(c.kinds, ''), 'nothing') from breaks b join caught c on c.n = b.n order by b.n;
\endif
select '1..' || count(*) from checks;
select case when c.same then 'ok ' || row_number() over (order by c.member, c.what) || ' - ' || c.member || ' · ' || c.what
            else 'not ok ' || row_number() over (order by c.member, c.what) || ' - ' || c.member || ' · ' || c.what || c.wrong end
  from checks c order by c.member, c.what;
rollback;
