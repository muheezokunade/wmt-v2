-- NO-FEE rehearsal: the made-up members' fees, and the three things they do while 870000 goes in. Local database only.
-- A third are in their 5 days' grace (they pay), the rest paid to the 20th. rehearsal.tick and rehearsal.pay answer in words
-- for an expected refusal (already paid, a checkout open), so pgbench counts only real failures (a deadlock, a lock timeout).
\set ON_ERROR_STOP on
begin;
set local session_replication_role = replica;
insert into public.member_plans (space_id, name, amount_kobo, trial_days)
select id, 'Monthly', 500000, 10 from public.spaces where slug = 'wmt'
   and not exists (select 1 from public.member_plans p where p.space_id = spaces.id and p.active);
insert into public.subscriptions (space_id, user_id, plan_id, status, current_period_start, current_period_end, next_charge_at, grace_ends_at)
select s.id, p.id, (select id from public.member_plans where space_id = s.id and active order by created_at limit 1),
       (case when p.n % 3 = 0 then 'past_due' else 'active' end)::public.subscription_status,
       now() - interval '10 days', case when p.n % 3 = 0 then now() - interval '1 day' else now() + interval '20 days' end,
       case when p.n % 3 = 0 then null else now() + interval '20 days' end,
       case when p.n % 3 = 0 then now() + interval '4 days' end
  from rehearsal.people p cross join public.spaces s where s.slug = 'wmt' and p.kind = 'member';
commit;

create or replace function rehearsal.tick(p_n int) returns text language plpgsql as $$
declare v_id uuid; v_task uuid; v_space uuid := (select id from public.spaces where slug = 'wmt');
begin
  select id into v_id from rehearsal.people where n = p_n;
  select id into v_task from public.tasks where owner_id = v_id order by title limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_id, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.set_task_done(v_task, (now() at time zone 'Africa/Lagos')::date, random() < 0.5, gen_random_uuid(), now());
  return 'ok';
exception when sqlstate 'P0001' or sqlstate '22023' or sqlstate '42501' then return sqlerrm;
end $$;
create or replace function rehearsal.pay(p_n int) returns text language plpgsql as $$
declare v_id uuid; v_space uuid := (select id from public.spaces where slug = 'wmt');
begin
  select id into v_id from rehearsal.people where n = p_n;
  perform public.begin_membership_payment(v_space, v_id, 'qa-nofee-' || p_n || '@example.test', null);
  return 'ok';
exception when sqlstate 'P0001' or sqlstate '22023' then return sqlerrm;
end $$;
-- The owner makes a member free (or starts the fee again), as the sheet does.
create or replace function rehearsal.free(p_n int, p_on boolean) returns text language plpgsql as $$
declare v_id uuid; v_owner uuid := (select id from rehearsal.people where kind = 'owner'); v_space uuid := (select id from public.spaces where slug = 'wmt');
begin
  select id into v_id from rehearsal.people where n = p_n;
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated', 'aal', 'aal2')::text, true);
  perform public.set_fee_free(v_space, v_id, p_on, 'A made-up reason');
  return 'ok';
exception when sqlstate 'P0001' or sqlstate '22023' then return sqlerrm;
end $$;
create table if not exists rehearsal.answers (at timestamptz default clock_timestamp(), what text, answer text, ms numeric);
grant all on rehearsal.answers to authenticated;
select count(*) as fees from public.subscriptions where user_id in (select id from rehearsal.people);
