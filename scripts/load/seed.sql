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
select n, md5('member-'||n)::uuid as member, md5('goal-'||n)::uuid as goal,
       md5('task-'||n)::uuid as task, md5('customer-'||n)::uuid as customer,
       md5('method-'||n)::uuid as method, 'load-'||n||'@example.test' as email,
       md5('launch')::uuid as space
from generate_series(1,1000) n;
insert into auth.users(id,email) select member,email from cohort;
update public.profiles set time_zone='Africa/Lagos', push_enabled=true where id in (select member from cohort);
insert into public.spaces(id,slug,name) values(md5('launch')::uuid,'local-launch','Local synthetic launch');
insert into public.space_settings(space_id,default_time_zone,lock_time,miss_reflection_note,miss_buddy_note,miss_pledge_kobo)
values(md5('launch')::uuid,'Africa/Lagos','23:00',true,false,500000);
insert into public.memberships(space_id,user_id,created_at)
select space,member,'2027-03-10 08:00+01' from cohort;
insert into public.goals(id,space_id,owner_id,month,pillar,title,target_value,target_unit)
select goal,space,member,'2027-03-01','faith','Local goal',30,'actions' from cohort;
insert into public.tasks(id,space_id,owner_id,goal_id,title,effective_from)
select task,space,member,goal,'Local action','2027-03-10' from cohort;
-- Every tenth member has a second, unticked task and will miss the day.
insert into public.tasks(space_id,owner_id,goal_id,title,effective_from)
select space,member,goal,'Second action','2027-03-10' from cohort where n%10=0;
insert into public.coin_ledger(space_id,user_id,amount,reason,key)
select space,member,200,'Synthetic opening balance','opening' from cohort;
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
