\set ON_ERROR_STOP on
-- Staging-only, isolated fixtures. No existing member or Space is modified.
begin isolation level repeatable read;
set local statement_timeout = '60s';
set local lock_timeout = '10s';
insert into auth.users (id,instance_id,aud,role,email,email_confirmed_at,created_at,updated_at)
select ('d0500000-0000-4000-8000-0000000000'||suffix)::uuid,'00000000-0000-0000-0000-000000000000','authenticated','authenticated',
 'wmt-staging-missed-'||name||'@example.test',now(),now(),now()
from (values ('e1','member'),('e2','buddy'),('e3','reflection-only')) f(suffix,name);
update public.profiles set gender='sister' where id in
 ('d0500000-0000-4000-8000-0000000000e1','d0500000-0000-4000-8000-0000000000e2','d0500000-0000-4000-8000-0000000000e3');
insert into public.spaces (id,slug,name) values
 ('d0500000-0000-4000-8000-0000000000a1','staging-d05-full-proof','Synthetic missed day'),
 ('d0500000-0000-4000-8000-0000000000a2','staging-d05-reflection-proof','Synthetic reflection only');
insert into public.space_settings (space_id,default_time_zone,use_member_time_zone,lock_time,miss_reflection_note,reflection_note_min_seconds,miss_buddy_note,buddy_note_min_seconds,miss_notes_due_time,miss_pledge_kobo,miss_pledge_due_hours)
values
 ('d0500000-0000-4000-8000-0000000000a1','Africa/Lagos',true,'23:00',true,300,true,120,'09:00',500000,72),
 ('d0500000-0000-4000-8000-0000000000a2','Africa/Lagos',true,'23:00',true,300,false,120,'09:00',null,72);

-- Use real staging time. Choose a closed date with the following day in the same month
-- and a deadline already elapsed. No test-clock override or global job is used.
select least((now() at time zone 'Africa/Lagos')::date-2,
  (date_trunc('month',(now() at time zone 'Africa/Lagos')::date-2)+interval '25 days')::date) as missed \gset
select
  -- The day still open at this moment (days lock at 23:00): only its ticks are blocked. Late ticks for locked days get in.
  ((now()+interval '1 hour') at time zone 'Africa/Lagos')::date as open_day,
  ((:'missed'::date+1)+time '09:00') at time zone 'Africa/Lagos' as notes_due,
  ((:'missed'::date+time '23:00') at time zone 'Africa/Lagos')+interval '72 hours' as donation_due,
  ((:'missed'::date+1)+time '08:00') at time zone 'Africa/Lagos' as before_due,
  ((:'missed'::date+1)+time '10:00') at time zone 'Africa/Lagos' as after_due \gset
insert into public.memberships (space_id,user_id,role,created_at) values
 ('d0500000-0000-4000-8000-0000000000a1','d0500000-0000-4000-8000-0000000000e1','member',:'missed'::date-interval '10 days'),
 ('d0500000-0000-4000-8000-0000000000a1','d0500000-0000-4000-8000-0000000000e2','member',:'missed'::date-interval '10 days'),
 ('d0500000-0000-4000-8000-0000000000a2','d0500000-0000-4000-8000-0000000000e3','member',:'missed'::date-interval '10 days');
insert into public.buddy_families (id,space_id,name)
values ('d0500000-0000-4000-8000-0000000000f1','d0500000-0000-4000-8000-0000000000a1','Synthetic family');
insert into public.buddy_pairs (space_id,family_id,member_a,member_b,kind,started_on)
values ('d0500000-0000-4000-8000-0000000000a1','d0500000-0000-4000-8000-0000000000f1',
 'd0500000-0000-4000-8000-0000000000e1','d0500000-0000-4000-8000-0000000000e2','buddy',:'missed'::date-10);
insert into public.goals (id,space_id,owner_id,month,pillar,title,target_value,target_unit) values
 ('d0500000-0000-4000-8000-0000000000b1','d0500000-0000-4000-8000-0000000000a1','d0500000-0000-4000-8000-0000000000e1',date_trunc('month',:'missed'::date)::date,'faith','Synthetic goal',30,'actions'),
 ('d0500000-0000-4000-8000-0000000000b2','d0500000-0000-4000-8000-0000000000a2','d0500000-0000-4000-8000-0000000000e3',date_trunc('month',:'missed'::date)::date,'health','Synthetic goal',30,'actions');
insert into public.tasks (id,space_id,owner_id,goal_id,title,effective_from) values
 ('d0500000-0000-4000-8000-0000000000c1','d0500000-0000-4000-8000-0000000000a1','d0500000-0000-4000-8000-0000000000e1','d0500000-0000-4000-8000-0000000000b1','Action one',:'missed'),
 ('d0500000-0000-4000-8000-0000000000c2','d0500000-0000-4000-8000-0000000000a1','d0500000-0000-4000-8000-0000000000e1','d0500000-0000-4000-8000-0000000000b1','Action two',:'missed'),
 ('d0500000-0000-4000-8000-0000000000c3','d0500000-0000-4000-8000-0000000000a2','d0500000-0000-4000-8000-0000000000e3','d0500000-0000-4000-8000-0000000000b2','Action three',:'missed');
insert into public.coin_ledger (space_id,user_id,amount,reason,key) values
 ('d0500000-0000-4000-8000-0000000000a1','d0500000-0000-4000-8000-0000000000e1',200,'Synthetic proof','staging-d05-member-coins'),
 ('d0500000-0000-4000-8000-0000000000a1','d0500000-0000-4000-8000-0000000000e2',200,'Synthetic proof','staging-d05-buddy-coins');

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',json_build_object('sub','d0500000-0000-4000-8000-0000000000'||p_user,'role','authenticated')::text,true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.check_ok(p_ok boolean,p_label text) returns text language plpgsql as $$
begin
  if p_ok is distinct from true then raise exception 'FAIL: %',p_label; end if;
  return 'PASS: '||p_label;
end $$;
create function pg_temp.expect_error(p_sql text,p_message text) returns text language plpgsql as $$
begin
  begin execute p_sql;
  exception when sqlstate 'P0001' then
    if sqlerrm=p_message then return 'PASS: '||p_message||' denied'; end if;
    raise;
  end;
  raise exception 'Expected denial: %',p_message;
end $$;


select pg_temp.check_ok(private.close_member_day('d0500000-0000-4000-8000-0000000000a1','d0500000-0000-4000-8000-0000000000e1',:'missed')::text='missed','closed day is missed');
select pg_temp.check_ok((select count(*)=3 from public.miss_items where space_id='d0500000-0000-4000-8000-0000000000a1' and member_id='d0500000-0000-4000-8000-0000000000e1' and day=:'missed'),'exactly three items from WMT settings');
select id as reflection from public.miss_items where space_id='d0500000-0000-4000-8000-0000000000a1' and day=:'missed' and kind='reflection_note' \gset
select id as buddy from public.miss_items where space_id='d0500000-0000-4000-8000-0000000000a1' and day=:'missed' and kind='buddy_note' \gset
select id as donation from public.miss_items where space_id='d0500000-0000-4000-8000-0000000000a1' and day=:'missed' and kind='donation' \gset
select pg_temp.check_ok((select owner_id='d0500000-0000-4000-8000-0000000000e1' and due_at=:'notes_due'::timestamptz and min_seconds=300 from public.miss_items where id=:'reflection'),'reflection 300 seconds due 09:00 Lagos next day');
select pg_temp.check_ok((select owner_id='d0500000-0000-4000-8000-0000000000e2' and due_at=:'notes_due'::timestamptz and min_seconds=120 from public.miss_items where id=:'buddy'),'buddy 120 seconds due 09:00 Lagos next day');
select pg_temp.check_ok((select owner_id='d0500000-0000-4000-8000-0000000000e1' and due_at=:'donation_due'::timestamptz and amount_kobo=500000 from public.miss_items where id=:'donation'),'NGN 5000 donation due 72 hours after cutoff');
select pg_temp.check_ok(private.close_member_day('d0500000-0000-4000-8000-0000000000a2','d0500000-0000-4000-8000-0000000000e3',:'missed')::text='missed','reflection-only space closes as missed');
select pg_temp.check_ok((select count(*)=1 and bool_and(kind='reflection_note') from public.miss_items where space_id='d0500000-0000-4000-8000-0000000000a2' and day=:'missed'),'disabled buddy and donation settings create no extra items');
select pg_temp.check_ok(private.close_member_day('d0500000-0000-4000-8000-0000000000a1','d0500000-0000-4000-8000-0000000000e1',:'missed')::text='missed','closing again remains missed');
select pg_temp.check_ok((select count(*)=3 from public.miss_items where space_id='d0500000-0000-4000-8000-0000000000a1'),'closing again creates no duplicate items');

select pg_temp.act_as('e1') is null as ignored \gset
-- AUD-01: overdue is judged when the tick arrives, so a tap stamped before the deadline but sent after it is blocked.
select pg_temp.expect_error(format('select public.set_task_done(%L,%L,true,gen_random_uuid(),%L)','d0500000-0000-4000-8000-0000000000c1',:'open_day',:'before_due'),'ticking_blocked');
select pg_temp.expect_error(format('select public.set_task_done(%L,%L,true,gen_random_uuid(),%L)','d0500000-0000-4000-8000-0000000000c2',:'open_day',:'after_due'),'ticking_blocked');
select pg_temp.check_ok(public.bail_out_miss_item(:'reflection')=100,'reflection bailout costs 100 coins');
select pg_temp.expect_error(format('select public.bail_out_miss_item(%L)',:'reflection'),'not_open');
select pg_temp.check_ok(public.bail_out_miss_item(:'donation')=50,'donation bailout costs 50 coins');
select pg_temp.expect_error(format('select public.bail_out_miss_item(%L)',:'donation'),'not_open');
reset role;
select pg_temp.check_ok((select coins=50 from public.member_stats where space_id='d0500000-0000-4000-8000-0000000000a1' and user_id='d0500000-0000-4000-8000-0000000000e1'),'member ledger balance 200 minus 100 minus 50 = 50');
select pg_temp.check_ok((select count(*)=1 and sum(amount)=-100 from public.coin_ledger where space_id='d0500000-0000-4000-8000-0000000000a1' and key like 'bail:'||:'reflection'||'%'),'reflection charged exactly once');
select pg_temp.check_ok((select count(*)=1 and sum(amount)=-50 from public.coin_ledger where space_id='d0500000-0000-4000-8000-0000000000a1' and key like 'bail:'||:'donation'||'%'),'donation charged exactly once');
select pg_temp.act_as('e2') is null as ignored \gset
select pg_temp.expect_error(format('select public.bail_out_miss_item(%L)',:'buddy'),'no_bail_out');
reset role;
select pg_temp.check_ok((select coins=200 from public.member_stats where space_id='d0500000-0000-4000-8000-0000000000a1' and user_id='d0500000-0000-4000-8000-0000000000e2'),'buddy balance unchanged');
select pg_temp.check_ok((select count(*)=0 from public.coin_ledger where space_id='d0500000-0000-4000-8000-0000000000a1' and key like 'bail:'||:'buddy'||'%'),'no buddy bailout ledger entry');
rollback;
select 'PASS: transaction rolled back; no fixtures, items or ledger changes persisted';
