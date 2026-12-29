-- UNDO-WEDNESDAY's proof: helpers for every session (pg_temp lasts one session). Made-up people only.
\set ON_ERROR_STOP 1
\set QUIET 1
\pset tuples_only on
\pset format unaligned
create schema if not exists life;
create table if not exists life.log (at timestamptz, who text, what text, value text);
create function pg_temp.u(p text) returns uuid language sql immutable as $$ select ('aa0d0000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid $$;
create function pg_temp.s() returns uuid language sql stable as $$ select id from public.spaces where slug = 'wmt' $$;
create function pg_temp.plan() returns uuid language sql stable as $$ select id from public.member_plans where space_id = pg_temp.s() and interval_months = 1 and active $$;
create function pg_temp.at(p_ts timestamptz) returns void language sql as $$ select set_config('wmt.test_now', p_ts::text, true) is null $$;
create function pg_temp.lagos() returns timestamp language sql as $$ select private.rules_now() at time zone 'Africa/Lagos' $$;
create function pg_temp.as_(p text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', pg_temp.u(p), 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.me() returns void language plpgsql as $$
begin execute 'reset role'; perform set_config('request.jwt.claims', '', true); end $$;
create function pg_temp.log(p_who text, p_what text, p_value text) returns void language sql as $$
  insert into life.log (at, who, what, value) values (private.rules_now(), p_who, p_what, coalesce(p_value, '-')) $$;
-- Tick what Today shows them, as the app does, leaving out what they leave. Each refusal once.
create function pg_temp.tick(p text, p_leave text[] default '{}') returns text language plpgsql as $$
declare t record; v_errs text[] := '{}'; v_day date := private.member_today(pg_temp.u(p)); v_n int := 0;
begin
  for t in select x.id, x.title from private.tasks_on(pg_temp.s(), pg_temp.u(p), v_day) x loop
    continue when t.title = any (p_leave);
    begin
      perform pg_temp.as_(p);
      perform public.set_task_done(t.id, v_day, true, gen_random_uuid());
      perform pg_temp.me();
      v_n := v_n + 1;
    exception when others then
      perform pg_temp.me();
      if not sqlerrm = any (v_errs) then v_errs := v_errs || sqlerrm; end if;
    end;
  end loop;
  return v_n || ' ticked' || coalesce(', refused: ' || nullif(array_to_string(v_errs, ','), ''), '');
end $$;
-- The close as the Worker runs it, until nothing is left.
create function pg_temp.close() returns void language plpgsql as $$
begin
  for i in 1..20 loop
    exit when private.enqueue_day_closes(private.rules_now(), 60, 500, pg_temp.s()) = 0;
    perform private.process_day_close_batch(private.rules_now(), 500, pg_temp.s());
  end loop;
end $$;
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
-- A payment by link that arrives at once.
create function pg_temp.pay(p text) returns text language plpgsql as $$
declare v jsonb;
begin
  v := public.begin_membership_payment(pg_temp.s(), pg_temp.u(p), 'admin-wkd-' || p || '@example.test', null);
  update public.payments set created_at = private.rules_now() where reference = v ->> 'reference';
  return public.apply_payment_success(v ->> 'reference', jsonb_build_object('status', 'success', 'amount', (v ->> 'amount_kobo')::bigint,
           'currency', v ->> 'currency', 'channel', 'bank_transfer', 'paid_at', private.rules_now(),
           'customer', jsonb_build_object('email', 'admin-wkd-' || p || '@example.test')))::text;
exception when others then return 'refused: ' || sqlerrm;
end $$;
-- A pause asked for by the member and approved by the admin half an hour later (the app's own calls).
-- PAUSE-FEE goes by when a pause is saved, and that is the real clock (28 December here), not the pretend's: so while it's
-- in, its start date is moved to the pretend's side of the real clock for the moment of the pause, and put back after
-- (pause_keeps_fee_date.test.sql does the same).
create function pg_temp.rule_from(p date) returns void language plpgsql as $$
begin
  execute format($f$create or replace function private.pause_fee_rule_from() returns date language sql immutable set search_path = '' as $b$ select %L::date $b$ $f$, p);
end $$;
create function pg_temp.pause(p text, p_from date, p_to date) returns text language plpgsql as $$
declare v_id uuid; v_shipped date; v_def text; v_out text;
begin
  if to_regproc('private.pause_fee_rule_from') is not null then
    v_def := pg_get_functiondef('private.pause_fee_rule_from()'::regprocedure);
    execute 'select private.pause_fee_rule_from()' into v_shipped;
    perform pg_temp.rule_from(case when (private.rules_now() at time zone 'Africa/Lagos')::date >= v_shipped then date '2000-01-01' else date '2999-01-01' end);
  end if;
  v_out := pg_temp.pause_now(p, p_from, p_to);
  if v_def is not null then execute v_def; end if;   -- exactly as it was
  return v_out;
end $$;
create function pg_temp.pause_now(p text, p_from date, p_to date) returns text language plpgsql as $$
declare v_id uuid;
begin
  perform pg_temp.as_(p);
  perform public.request_pause(pg_temp.s(), p_from, p_to, true, '{}', 'A made-up reason for these made-up days.', null);
  perform pg_temp.me();
  select id into v_id from public.pause_requests where user_id = pg_temp.u(p) and status = 'waiting' order by created_at desc limit 1;
  perform pg_temp.at(private.rules_now() + interval '30 minutes');
  perform pg_temp.as_('002');
  perform public.decide_pause_request(v_id, true, null);
  perform pg_temp.me();
  return (select status from public.pause_requests where id = v_id);
exception when others then perform pg_temp.me(); return 'refused: ' || sqlerrm;
end $$;
-- What a member owes and the fee dates they have, in one line: what "nobody owes something new" compares.
create function pg_temp.owes(p text) returns text language sql as $$
  select coalesce((select s.status || ' to ' || to_char(s.current_period_end at time zone 'Africa/Lagos', 'DD Mon')
                          || coalesce(' due ' || to_char(s.next_charge_at at time zone 'Africa/Lagos', 'DD Mon'), '')
                          || coalesce(' pay by ' || to_char(s.grace_ends_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI'), '')
                     from public.subscriptions s where s.space_id = pg_temp.s() and s.user_id = pg_temp.u(p) and s.status not in ('cancelled', 'ended')
                    order by s.created_at desc limit 1), 'no fee row')
      || ' · owes: ' || coalesce((select string_agg(i.kind::text || ' for ' || to_char(i.day, 'DD Mon'), ', ' order by i.day, i.kind::text)
                                    from public.miss_items i where i.space_id = pg_temp.s() and i.owner_id = pg_temp.u(p) and i.status <> 'void'), 'nothing') $$;

-- Made-up names: a first name and the member's number.
create function pg_temp.name(p text) returns text language sql immutable as $$
  select (array['Ada','Bola','Chidi','Dayo','Efe','Femi','Gbenga','Hauwa','Ife','Jide','Kemi','Lanre','Musa','Ngozi','Ola','Peju',
                'Qudus','Rafiat','Sade','Tunde','Uche','Wale','Yemi','Zainab'])[1 + (p::int % 24)] || ' ' || p $$;
