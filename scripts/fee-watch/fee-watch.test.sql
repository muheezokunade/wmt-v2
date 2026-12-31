-- FEE-WATCH's own test (Reviewer, #830 28 Dec 14:45): a small made-up group runs through 1 to 10 January on the jobs as they
-- run live (the notice sweep, free days, lapsed fees and renewals, reminders), so everything in it is as the rules say:
-- the watch finds nothing. Then eighteen things are broken one at a time, and each must be caught. Rolls back. Prints TAP.
-- psql -X -v ON_ERROR_STOP=1 -f scripts/fee-watch/fee-watch.test.sql (a throwaway local database with every migration).
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
\ir checks.sql
begin;
create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('fee0a7c0-0000-4000-8000-0000000000' || p)::uuid $$;
create function pg_temp.s() returns uuid language sql immutable as $$ select 'fee0a7c0-0000-4000-8000-0000000000a0'::uuid $$;
create function pg_temp.at(p timestamptz) returns void language sql as $$ select set_config('wmt.test_now', p::text, true) is null $$;
-- 01 the owner. 11 paid on time by link. 12 due 8 January, by link, not paid yet. 13 due 1 January, never pays (blocked
-- from the 7th). 14 in free days to the 15th. 15 pays no fee. 16 due 1 January, pays late on the 4th. 17 a saved card.
select pg_temp.at('2026-12-01 09:00+00');
insert into auth.users (id, email) select pg_temp.u(x), 'fw-test-' || x || '@example.test' from unnest(array['01','11','12','13','14','15','16','17']) x;
update public.profiles set first_name = 'Made-up', time_zone = 'Africa/Lagos' where id::text like 'fee0a7c0-%';
insert into public.spaces (id, slug, name) values (pg_temp.s(), 'fee-watch-test', 'Fee watch test');
insert into public.space_settings (space_id, salah_built_in) values (pg_temp.s(), true);
insert into public.member_plans (id, space_id, name, amount_kobo, trial_days) values (pg_temp.u('b1'), pg_temp.s(), 'Monthly', 500000, 10);
insert into public.memberships (space_id, user_id, role)
select pg_temp.s(), pg_temp.u(x), (case x when '01' then 'owner' else 'member' end)::public.space_role from unnest(array['01','11','12','13','14','15','16','17']) x;
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, trial_ends_at)
select pg_temp.s(), pg_temp.u(x), pg_temp.u('b1'), case when x = '14' then 'trialing' else 'active' end::public.subscription_status,
       case when x <> '14' then e - interval '1 month' end, case when x <> '14' then e end, case when x <> '14' then e end,
       case when x = '14' then '2027-01-15 22:00+00'::timestamptz end
  from (values ('11', '2027-01-03 10:00+00'::timestamptz), ('12', '2027-01-08 10:00+00'), ('13', '2027-01-01 10:00+00'), ('14', null),
               ('16', '2027-01-01 10:00+00'), ('17', '2027-01-05 10:00+00')) v (x, e);
insert into public.billing_customers (space_id, user_id, email) values (pg_temp.s(), pg_temp.u('17'), 'fw-test-17@example.test');
insert into public.payment_methods (space_id, customer_id, authorization_code, channel, last4, exp_month, exp_year, reusable, is_default)
select pg_temp.s(), id, 'AUTH_fw_test_17', 'card', '4081', 12, 2030, true, true from public.billing_customers where user_id = pg_temp.u('17');
update public.subscriptions set payment_method_id = (select id from public.payment_methods where authorization_code = 'AUTH_fw_test_17') where user_id = pg_temp.u('17');
update public.tasks set effective_from = '2026-12-02' where space_id = pg_temp.s() and builtin is not null;   -- their prayers
select pg_temp.at('2026-12-20 09:00+00');
select set_config('request.jwt.claims', json_build_object('sub', pg_temp.u('01'), 'role', 'authenticated')::text, true);
set local role authenticated;
select public.set_fee_free(pg_temp.s(), pg_temp.u('15'), true, 'Made-up reason.') is null;
reset role;

-- A payment by link, opened and arrived at once.
create function pg_temp.pay(p text) returns void language plpgsql as $$
declare v jsonb;
begin
  v := public.begin_membership_payment(pg_temp.s(), pg_temp.u(p), 'fw-test-' || p || '@example.test');
  update public.payments set created_at = private.rules_now() where reference = v ->> 'reference';
  perform public.apply_payment_success(v ->> 'reference', jsonb_build_object('status', 'success', 'amount', 500000, 'currency', 'NGN',
            'channel', 'bank_transfer', 'paid_at', private.rules_now()));
end $$;
-- 30 December to 10 January, hour by hour, as live: the sweep at :00, the jobs at :10 (a saved card's charge goes through),
-- reminders at :40. 11 pays two days early; 16 pays at noon on the 4th.
do $$
declare v_at timestamptz := '2026-12-30 00:00+00'; r record;
begin
  while v_at < '2027-01-10 12:00+00' loop
    perform pg_temp.at(v_at);
    perform private.queue_due_notifications();
    perform pg_temp.at(v_at + interval '10 minutes');
    perform private.trial_payments();
    perform private.block_lapsed_memberships();
    for r in select * from public.claim_renewals(50) loop
      perform public.apply_payment_success(r.reference, jsonb_build_object('status', 'success', 'amount', r.amount_kobo, 'currency', r.currency,
                'channel', 'card', 'paid_at', private.rules_now(), 'authorization', jsonb_build_object('authorization_code', r.authorization_code, 'reusable', true)));
    end loop;
    perform pg_temp.at(v_at + interval '20 minutes');
    if v_at = '2027-01-01 11:00+00' then perform pg_temp.pay('11'); end if;
    if v_at = '2027-01-04 11:00+00' then perform pg_temp.pay('16'); end if;
    perform pg_temp.at(v_at + interval '40 minutes');
    perform private.renewal_reminders();
    v_at := v_at + interval '1 hour';
  end loop;
end $$;
select pg_temp.at('2027-01-10 12:00+00');
-- 18 to 21 are newcomers who haven't ticked, so none has a membership yet: 18 has only the group's free day (30 December)
-- before Day 1; 19 has days that counted, all missed; 20 only days that didn't count. 21 moved from the old app, with days
-- that didn't count.
insert into auth.users (id, email) select pg_temp.u(x), 'fw-test-' || x || '@example.test' from unnest(array['18','19','20','21']) x;
insert into public.memberships (space_id, user_id) select pg_temp.s(), pg_temp.u(x) from unnest(array['18','19','20','21']) x;
insert into migration.id_map (old_table, old_id, new_id) values ('users', 'fee-watch-test-21', pg_temp.u('21'));
insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked)
select pg_temp.s(), pg_temp.u(x), d::date, st::public.day_status, 0, 0, 0, false, false from (values ('18', '2026-12-30', 'free'), ('18', '2026-12-31', 'no_tasks'),
  ('19', '2026-12-30', 'free'), ('19', '2027-01-01', 'missed'), ('19', '2027-01-02', 'missed'), ('20', '2027-01-01', 'no_tasks'), ('21', '2026-12-30', 'free')) v (x, d, st);

create temp table checks (n serial, name text, ok boolean, detail text) on commit drop;
create function pg_temp.found() returns text language sql as $$
  select string_agg(distinct w.kind, ', ' order by w.kind) from pg_temp.fee_watch(private.rules_now(), '2026-12-31 23:00+00', '2026-12-01 00:00+00') w
   where w.space_id = pg_temp.s() $$;
insert into checks (name, ok, detail) select 'as the rules say, the watch finds nothing', pg_temp.found() is null, pg_temp.found();

create temp table breaks (n int, what text, want text, sql text) on commit drop;
insert into breaks values
  (1, 'a period moved twice', 'payment gave the wrong length',
   $b$update public.invoices i set period_end = i.period_end + interval '1 month' from public.payments p where p.invoice_id = i.id and p.user_id = pg_temp.u('16')$b$),
  (2, 'a notice missing', 'not told it was due',
   $b$delete from public.notifications where user_id = pg_temp.u('12') and dedupe_key like 'renew-link:%'$b$),
  (3, 'a paid member blocked', 'paid but blocked',
   $b$update public.subscriptions set status = 'blocked', unpaid_since = private.rules_now() - interval '6 days', grace_ends_at = private.rules_now() - interval '1 day' where user_id = pg_temp.u('11')$b$),
  (4, 'a fee-free member told to pay', 'no fee but billed',
   $b$insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, send_after) values (pg_temp.s(), pg_temp.u('15'), 'system', 'Your membership is due today', 'Pay from Membership.', '/you/membership', 'broken:4', private.rules_now() - interval '1 hour')$b$),
  (5, 'the same notice twice', 'told twice',
   $b$insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, send_after) select space_id, user_id, kind, title, body, url, 'copy:' || id, send_after from public.notifications where user_id = pg_temp.u('13') and title = 'Last day to pay'$b$),
  (6, 'told to pay after paying', 'told after paying',
   $b$insert into public.notifications (space_id, user_id, kind, title, body, url, dedupe_key, send_after) values (pg_temp.s(), pg_temp.u('16'), 'system', 'Last day to pay', 'Pay on your Membership page.', '/you/membership', 'broken:6', private.rules_now() - interval '1 hour')$b$),
  (7, 'free days that never end', 'free days not ended',
   $b$update public.subscriptions set trial_ends_at = private.rules_now() - interval '3 hours' where user_id = pg_temp.u('14')$b$),
  (8, 'due and never asked for', 'due but not asked for',
   $b$update public.subscriptions set next_charge_at = private.rules_now() - interval '3 hours' where user_id = pg_temp.u('11')$b$),
  (9, 'less than five days to pay', 'too little time to pay',
   $b$update public.subscriptions set grace_ends_at = unpaid_since + interval '2 days' where user_id = pg_temp.u('12')$b$),
  -- 16 came from before (no invoice, like everyone from the old app): the date comes from its "due today" notice.
  (10, 'a late payment that moved the date', 'late payment moved the date',
   $b$update public.invoices i set period_start = p.paid_at, period_end = p.paid_at + interval '1 month' from public.payments p where p.invoice_id = i.id and p.user_id = pg_temp.u('16')$b$),
  (11, 'a new pause that moved the date', 'a new pause moved the date',
   $b$insert into public.pauses (id, space_id, user_id, start_day, end_day, created_at) values (pg_temp.u('c1'), pg_temp.s(), pg_temp.u('11'), '2027-01-12', '2027-01-14', '2027-01-09 09:00+00');
      insert into public.audit_log (space_id, actor_id, action, target_table, target_id, details, created_at)
      select pg_temp.s(), pg_temp.u('11'), 'subscription.paused_fee_moved', 'subscriptions', id, jsonb_build_object('days', 3, 'pause', pg_temp.u('c1')), '2027-01-09 09:00+00'
        from public.subscriptions where user_id = pg_temp.u('11')$b$),
  (12, 'the blocking job missed someone', 'should be blocked',
   $b$update public.subscriptions set status = 'past_due' where user_id = pg_temp.u('13')$b$),
  (13, 'a month with nothing behind it', 'period with nothing behind it',
   $b$update public.subscriptions set current_period_start = '2027-01-06 10:00+00', current_period_end = '2027-02-06 10:00+00', next_charge_at = '2027-02-06 10:00+00' where user_id = pg_temp.u('17')$b$),
  (14, 'a late payment whose date can''t be found', 'late payment, date not known',
   $b$delete from public.notifications where user_id = pg_temp.u('16') and (dedupe_key like 'renew-link:%' or dedupe_key like 'renewal-failed:%');
      update public.invoices i set period_start = p.paid_at, period_end = p.paid_at + interval '1 month' from public.payments p where p.invoice_id = i.id and p.user_id = pg_temp.u('16')$b$),
  (15, 'a paying member with no membership', 'no membership at all',
   $b$insert into public.day_results (space_id, user_id, day, status, tasks_total, tasks_done, pct, must_missed, blocked) values (pg_temp.s(), pg_temp.u('11'), '2027-01-09', 'met', 5, 4, 80, false, false);
      update public.subscriptions set status = 'ended' where user_id = pg_temp.u('11')$b$),
  (16, 'a month over with nothing due', 'month over, nothing due',
   $b$update public.subscriptions set current_period_end = private.rules_now() - interval '3 hours', next_charge_at = null where user_id = pg_temp.u('11')$b$),
  (17, 'a newcomer who ticked, and whose free days never started', 'no membership at all',
   $b$set local session_replication_role = replica;
      insert into public.task_days (space_id, task_id, owner_id, day, done, ticked_at, mutation_id)
      select t.space_id, t.id, t.owner_id, '2027-01-10', true, private.rules_now(), gen_random_uuid() from public.tasks t where t.owner_id = pg_temp.u('18') limit 1;
      set local session_replication_role = origin$b$),
  (18, 'someone from the old app whose membership didn''t come with them', 'no membership at all',
   $b$update public.day_results set status = 'missed' where user_id = pg_temp.u('21')$b$);
create function pg_temp.try_break(p_n int) returns text language plpgsql as $$
declare v text;
begin
  execute (select sql from breaks where n = p_n);
  raise exception 'put back' using detail = coalesce(pg_temp.found(), '');
exception when others then
  if sqlerrm = 'put back' then get stacked diagnostics v = pg_exception_detail; return v; end if;
  raise;
end $$;
insert into checks (name, ok, detail)
select 'break ' || b.n || ': ' || b.what || ' is caught', position(b.want in c) > 0, 'caught: ' || coalesce(nullif(c, ''), 'nothing') || '; want: ' || b.want
  from breaks b cross join lateral pg_temp.try_break(b.n) c order by b.n;
-- And PAUSE-FEE's kind only where PAUSE-FEE is in.
update checks set ok = true, detail = detail || ' (PAUSE-FEE not in this database)' where name like 'break 11:%' and to_regproc('private.pause_fee_rule_from') is null;
-- SAME-DATE's kind only where SAME-DATE is in.
update checks set ok = true, detail = detail || ' (SAME-DATE not in this database)' where (name like 'break 10:%' or name like 'break 14:%') and to_regproc('private.same_date_period') is null;
select '1..' || count(*) from checks;
select case when ok then 'ok ' else 'not ok ' end || n || ' - ' || name || case when ok then '' else E'\n#   ' || coalesce(detail, '') end from checks order by n;
rollback;
