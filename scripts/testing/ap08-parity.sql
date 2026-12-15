-- Only used in the fresh runner database. Roll back fixtures and DDL together.
begin;
do $$ begin
  if exists(select from auth.users) or exists(select from public.memberships) then
    raise exception 'Disposable empty database required';
  end if;
end $$;
select set_config('wmt.test_now','2027-03-10 05:45+00',true);
create temp table cohort as
select i, md5('ap08-user-'||i)::uuid as member_id, md5('ap08-goal-'||i)::uuid as goal_id,
       md5(case when i<=501 then 'ap08-1' else 'ap08-2' end)::uuid as space_id
from generate_series(1,503) i;
insert into auth.users(id,email) select member_id,'ap08-'||i||'@example.test' from cohort;
insert into public.spaces(id,slug,name)
select md5('ap08-'||i)::uuid,'ap08-'||i,'Producer test '||i from generate_series(1,2) i;
insert into public.space_settings(space_id,default_time_zone,use_member_time_zone)
select distinct space_id,'Africa/Lagos',false from cohort;
insert into public.memberships(space_id,user_id,created_at)
select space_id,member_id,'2027-03-01 10:00+00' from cohort;
insert into public.goals(id,space_id,owner_id,month,pillar,title,target_value,target_unit)
select goal_id,space_id,member_id,'2027-03-01','faith','Daily goal',30,'actions' from cohort;
insert into public.tasks(space_id,owner_id,goal_id,title,effective_from)
select space_id,member_id,goal_id,'Daily action','2027-03-01' from cohort;
insert into public.member_plans(id,space_id,name,amount_kobo)
select distinct md5('plan'||space_id)::uuid,space_id,'Local plan',500000 from cohort;
insert into public.subscriptions(id,space_id,user_id,plan_id,status,current_period_start,current_period_end,next_charge_at)
select md5('subscription'||i)::uuid,space_id,member_id,md5('plan'||space_id)::uuid,'active',
  '2027-02-11 05:45+00','2027-03-11 05:45+00','2027-03-11 05:45+00' from cohort;

create temp view produced as
select space_id,user_id,kind,title,body,url,dedupe_key,urgent,send_after,push_status
from public.notifications where kind='morning' or dedupe_key like 'renewal-reminder:%';
create temp view digest as
select md5(string_agg(to_jsonb(p)::text,'|' order by space_id,user_id,dedupe_key)) as signature
from produced p;
savepoint old_source;
select private.queue_due_notifications() as recurring, private.renewal_reminders() as renewal
\gset old_
select signature from digest
\gset old_
rollback to old_source;
\i :migration
savepoint interrupted;
select private.queue_due_notifications(), private.renewal_reminders();
rollback to interrupted;
select private.queue_due_notifications() as recurring, private.renewal_reminders() as renewal
\gset first_
select private.queue_due_notifications() as recurring, private.renewal_reminders() as renewal
\gset next_
select private.queue_due_notifications() as recurring, private.renewal_reminders() as renewal
\gset replay_
\echo before :old_recurring :old_renewal first :first_recurring :first_renewal next :next_recurring :next_renewal replay :replay_recurring :replay_renewal
select :old_recurring=503 and :old_renewal=503 and :first_recurring=500 and :first_renewal=500
  and :next_recurring=3 and :next_renewal=3 and :replay_recurring=0 and :replay_renewal=0
  and (select count(*) from produced)=1006 and (select signature from digest)=:'old_signature' as passed
\gset
\if :passed
  \echo PASS all 1006 reminder keys, messages and delivery fields match across two Spaces
\else
  do $$ begin raise exception 'Producer parity failed'; end $$;
\endif
rollback;
