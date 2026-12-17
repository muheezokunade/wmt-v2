-- Disposable database only. Refuse to mix the synthetic cohort with any existing members.
do $$
begin
  if exists (select from auth.users) or exists (select from public.memberships) then
    raise exception 'F-01 requires a fresh local Supabase database';
  end if;
end $$;
-- Keep the real wall-clock scheduler out of the simulated hour.
select cron.alter_job(jobid, active := false)
from cron.job where username = current_user and active;
select set_config('wmt.test_now', '2027-03-10 22:30+01', true);
create temp table cohort on commit drop as
select n, md5('member-'||n)::uuid as member,
       md5('customer-'||n)::uuid as customer,
       md5('method-'||n)::uuid as method, 'load-'||n||'@example.test' as email,
       md5('launch')::uuid as space
from generate_series(1,1000) n;
insert into auth.users(id,email) select member,email from cohort;
update public.profiles set time_zone='Africa/Lagos', push_enabled=true where id in (select member from cohort);
insert into public.spaces(id,slug,name) values(md5('launch')::uuid,'local-launch','Local synthetic launch');
insert into public.space_settings(space_id,default_time_zone,lock_time,miss_reflection_note,miss_buddy_note,miss_pledge_kobo)
values(md5('launch')::uuid,'Africa/Lagos','23:00',true,false,500000);
insert into public.memberships(space_id,user_id,created_at)
select space,member,'2026-12-10 08:00+01' from cohort;
insert into public.coin_ledger(space_id,user_id,amount,reason,key)
select space,member,120,'Synthetic opening balance','opening' from cohort;
insert into public.push_subscriptions(user_id,endpoint,p256dh,auth)
select member,'https://push.invalid/'||n,gen_random_uuid()::text,gen_random_uuid()::text from cohort;
select private.queue_notification(space,member,'system','Fixture','Local only','/today','launch',true) from cohort;
insert into public.member_plans(id,space_id,name,amount_kobo)
values(md5('plan')::uuid,md5('launch')::uuid,'Local monthly',500000);
insert into public.billing_customers(id,space_id,user_id,email)
select customer,space,member,email from cohort;
insert into public.payment_methods(id,space_id,customer_id,authorization_code,reusable,is_default,last4)
select method,space,customer,gen_random_uuid()::text,true,true,'0000' from cohort;
insert into public.subscriptions(space_id,user_id,plan_id,payment_method_id,status,current_period_start,current_period_end,next_charge_at)
select space,member,md5('plan')::uuid,method,'active','2027-02-10 23:00+01','2027-03-10 23:00+01','2027-03-10 23:00+01' from cohort;

-- Four monthly goals, each with ten daily actions per member. Materialize
-- the previous 90 complete days at 8/10, then prepare the launch-day cohort.
create temp table actions on commit drop as
select c.n, c.space, c.member, m::date as month, a,
       md5(c.n||':goal:'||m::date)::uuid as goal,
       md5(c.n||':task:'||m::date||':'||a)::uuid as task
from cohort c
cross join generate_series(timestamp '2026-12-01',timestamp '2027-03-01',interval '1 month') m
cross join generate_series(1,10) a;
insert into public.goals(id,space_id,owner_id,month,pillar,title,target_value,target_unit)
select goal,space,member,month,'faith','Local goal',30,'actions' from actions where a=1;
insert into public.tasks(id,space_id,owner_id,goal_id,title,effective_from)
select task,space,member,goal,'Local action '||a,month from actions;

-- Use the same rules clock as pgTAP. Keep tick-lock and foreign-key checks enabled.
do $$
declare
  d date;
begin
  for offset_days in reverse 90..0 loop
    d := date '2027-03-10' - offset_days;
    perform set_config('wmt.test_now',d::text||' 22:30+01',true);
    insert into public.task_days(space_id,task_id,owner_id,day,done,ticked_at,mutation_id)
    select space,task,member,d,true,(d + time '20:00') at time zone 'Africa/Lagos',gen_random_uuid()
    from actions
    where month=date_trunc('month',d)::date
      and a <= case when offset_days>0 then 8 when n<=200 then 6 when n<=900 then 9 else 5 end;
  end loop;
end $$;
insert into public.day_results(space_id,user_id,day,status,tasks_total,tasks_done,pct,closed_at)
select space,member,date '2027-03-10'-i,'met',10,8,80,
       ((date '2027-03-10'-i) + time '23:00') at time zone 'Africa/Lagos'
from cohort cross join generate_series(1,90) i;
analyze public.task_days;
analyze public.day_results;
analyze public.tasks;
