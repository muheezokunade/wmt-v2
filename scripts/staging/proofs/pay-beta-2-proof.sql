-- PAY-BETA-2 proof (#27, 19 Dec): scripts/migration/pay-beta-2-group-b.sql on synthetic moved members, then
-- checks. Synthetic data only, all in one transaction that rolls back.
-- Run from the repo root, on a local database or staging (never production):
--   psql "$DB_URL" -v ON_ERROR_STOP=0 -f scripts/staging/proofs/pay-beta-2-proof.sql
-- Each check prints t (passed) or f.
begin;
select set_config('wmt.test_now', '2026-12-20 01:00+00', true) is not null as clock_set;
create function pg_temp.wmt() returns uuid language sql as $$ select id from public.spaces where slug = 'wmt' $$;
create function pg_temp.plan() returns uuid language sql as $$
  select id from public.member_plans where space_id = pg_temp.wmt() and active and interval_months = 1 order by created_at desc limit 1 $$;
create function pg_temp.sub(p_user text) returns text language sql as $$
  select string_agg(status || coalesce(' ' || to_char(trial_ends_at at time zone 'Africa/Lagos', 'DD Mon HH24:MI'), '')
                    || coalesce(' to ' || to_char(current_period_end at time zone 'Africa/Lagos', 'DD Mon'), ''), ', ')
    from public.subscriptions where space_id = pg_temp.wmt() and user_id = p_user::uuid $$;

-- B1, B2: moved, no paid month (group B). A: moved, a paid month running to 1 Jan (group A).
-- D: moved, already past due (a live subscription of another kind). C: moved admin. E: a member never moved.
insert into auth.users (id, email) select ('0b2b0000-0000-4000-8000-0000000000' || x)::uuid, 'pay-beta-2-' || x || '@example.test'
  from unnest(array['b1', 'b2', 'a1', 'd1', 'c1', 'e1']) x;
insert into public.memberships (space_id, user_id, role)
select pg_temp.wmt(), ('0b2b0000-0000-4000-8000-0000000000' || x)::uuid, case when x = 'c1' then 'admin' else 'member' end::public.space_role
  from unnest(array['b1', 'b2', 'a1', 'd1', 'c1', 'e1']) x
on conflict (user_id, space_id) do update set role = excluded.role, status = 'active';
insert into migration.id_map (old_table, old_id, new_id)
select 'users', 'pay-beta-2-old-' || x, ('0b2b0000-0000-4000-8000-0000000000' || x)::uuid
  from unnest(array['b1', 'b2', 'a1', 'd1', 'c1']) x;
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end)
values (pg_temp.wmt(), '0b2b0000-0000-4000-8000-0000000000a1', pg_temp.plan(), 'active', '2026-12-01 23:00+01', '2027-01-01 23:00+01');
insert into public.subscriptions (space_id, user_id, plan_id, status, grace_ends_at)
values (pg_temp.wmt(), '0b2b0000-0000-4000-8000-0000000000d1', pg_temp.plan(), 'past_due', '2026-12-22 23:00+01');

-- ---- A dry run first (it must end with "DRY RUN" and change nothing), then for real.
select set_config('pay_beta2.apply', 'no', false) is not null as dry;
savepoint dry_run;
\ir ../../migration/pay-beta-2-group-b.sql
rollback to savepoint dry_run;
select pg_temp.sub('0b2b0000-0000-4000-8000-0000000000b1') is null and pg_temp.sub('0b2b0000-0000-4000-8000-0000000000b2') is null
  as "check 1: the dry run changed nothing";

select set_config('pay_beta2.apply', 'yes', false) is not null as apply;
\ir ../../migration/pay-beta-2-group-b.sql

select pg_temp.sub('0b2b0000-0000-4000-8000-0000000000b1') = 'trialing 30 Dec 23:00'
   and pg_temp.sub('0b2b0000-0000-4000-8000-0000000000b2') = 'trialing 30 Dec 23:00'
  as "check 2: group B has a trial to 30 Dec 23:00 Lagos";
select (select count(*) from public.subscriptions where user_id in ('0b2b0000-0000-4000-8000-0000000000b1', '0b2b0000-0000-4000-8000-0000000000b2')
         and plan_id = pg_temp.plan()) = 2
  as "check 3: on WMT's monthly plan";
select pg_temp.sub('0b2b0000-0000-4000-8000-0000000000a1') = 'active to 01 Jan'
  as "check 4: a paid month running is left alone";
select pg_temp.sub('0b2b0000-0000-4000-8000-0000000000d1') = 'past_due'
  as "check 5: another live subscription is left alone";
select pg_temp.sub('0b2b0000-0000-4000-8000-0000000000c1') is null and pg_temp.sub('0b2b0000-0000-4000-8000-0000000000e1') is null
  as "check 6: no trial for an admin or a member never moved";
select (select count(*) from public.audit_log where action = 'subscription.trial_started'
         and target_id in ('0b2b0000-0000-4000-8000-0000000000b1', '0b2b0000-0000-4000-8000-0000000000b2')
         and details ->> 'reason' like 'PAY-BETA-2%') = 2
  as "check 7: each trial is in the audit log";
\ir ../../migration/pay-beta-2-group-b.sql
select (select count(*) from public.subscriptions where user_id in ('0b2b0000-0000-4000-8000-0000000000b1', '0b2b0000-0000-4000-8000-0000000000b2')) = 2
  as "check 8: running it again starts no second trial";
select set_config('wmt.test_now', '2026-12-28 01:00+00', true) is not null as clock_28_dec;
select (select count(*) from public.subscriptions s where s.user_id = '0b2b0000-0000-4000-8000-0000000000b1'
         and s.status = 'trialing' and s.trial_ends_at - private.rules_now() < interval '3 days') = 1
  as "check 9: on 28 Dec its trial ends within 3 days";
rollback;
