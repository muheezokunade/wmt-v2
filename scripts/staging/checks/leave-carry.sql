\set ON_ERROR_STOP on
-- Staging only: the workflow requires the exact staging project.
-- Isolated fixtures, actual authenticated RPCs, and no committed writes.
begin isolation level repeatable read;
set local statement_timeout = '60s';
set local lock_timeout = '10s';

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
values
 ('d0610000-0000-4000-8000-0000000000e1','00000000-0000-0000-0000-000000000000','authenticated','authenticated','wmt-staging-leave-new@example.test',now(),now(),now()),
 ('d0610000-0000-4000-8000-0000000000e2','00000000-0000-0000-0000-000000000000','authenticated','authenticated','wmt-staging-leave-carry@example.test',now(),now(),now());
insert into public.spaces (id, slug, name)
values ('d0610000-0000-4000-8000-0000000000a1','staging-d06-leave-proof','Synthetic leave proof');
insert into public.space_settings (space_id) values ('d0610000-0000-4000-8000-0000000000a1');

-- First membership supplies this month's one credit; the older membership has
-- multiple unused months. Use the database's actual member-local date, not a fake clock.
insert into public.memberships (space_id,user_id,created_at)
values
 ('d0610000-0000-4000-8000-0000000000a1','d0610000-0000-4000-8000-0000000000e1',now()),
 ('d0610000-0000-4000-8000-0000000000a1','d0610000-0000-4000-8000-0000000000e2',now()-interval '3 months');
-- Anchor membership creation to the same month as the DB's leave-credit calculation.
-- The timestamp is fixture-only; this avoids UTC/month-boundary ambiguity.
select private.member_date('d0610000-0000-4000-8000-0000000000a1','d0610000-0000-4000-8000-0000000000e1') as today \gset
update public.memberships set created_at=date_trunc('month',:'today'::date)::date + interval '12 hours'
where space_id='d0610000-0000-4000-8000-0000000000a1' and user_id='d0610000-0000-4000-8000-0000000000e1';
select (date_trunc('month',:'today'::date)+interval '1 month')::date as next1,
       (date_trunc('month',:'today'::date)+interval '1 month 1 day')::date as next2,
       (date_trunc('month',:'today'::date)+interval '1 month 2 days')::date as next3,
       (date_trunc('month',:'today'::date)+interval '2 months')::date as too_far,
       (:'today'::date-1) as yesterday \gset

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims',json_build_object('sub','d0610000-0000-4000-8000-0000000000'||p_user,'role','authenticated')::text,true);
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

select pg_temp.act_as('e1') is null as ignored \gset
select pg_temp.check_ok(public.my_leave('d0610000-0000-4000-8000-0000000000a1')->>'this_month'='1','new member has one credit this month');
select pg_temp.check_ok(public.my_leave('d0610000-0000-4000-8000-0000000000a1')->>'next_month'='2','one unused credit carries into next month (1+1=2)');
reset role;
select pg_temp.act_as('e2') is null as ignored \gset
select pg_temp.check_ok(public.my_leave('d0610000-0000-4000-8000-0000000000a1')->>'this_month'='2','multiple unused months are capped at two credits');
select pg_temp.check_ok(public.my_leave('d0610000-0000-4000-8000-0000000000a1')->>'next_month'='2','next month remains capped at two');
select pg_temp.expect_error(format('select public.book_leave(%L,%L)','d0610000-0000-4000-8000-0000000000a1',:'yesterday'),'book_ahead');
select pg_temp.expect_error(format('select public.book_leave(%L,%L)','d0610000-0000-4000-8000-0000000000a1',:'today'),'book_ahead');
select pg_temp.expect_error(format('select public.book_leave(%L,%L)','d0610000-0000-4000-8000-0000000000a1',:'too_far'),'too_far');
select pg_temp.check_ok(public.book_leave('d0610000-0000-4000-8000-0000000000a1',:'next1')=1,'first future booking leaves one credit');
select pg_temp.check_ok(public.book_leave('d0610000-0000-4000-8000-0000000000a1',:'next2')=0,'second future booking leaves zero credits');
select pg_temp.expect_error(format('select public.book_leave(%L,%L)','d0610000-0000-4000-8000-0000000000a1',:'next3'),'no_leave_left');
select pg_temp.check_ok(public.my_leave('d0610000-0000-4000-8000-0000000000a1')->>'next_month'='0','two booked credits exhaust next month');
reset role;
select pg_temp.check_ok((select count(*)=2 from public.leave_days where space_id='d0610000-0000-4000-8000-0000000000a1' and user_id='d0610000-0000-4000-8000-0000000000e2' and status='booked'),'exactly two bookings exist inside proof');
rollback;
select 'PASS: transaction rolled back; no fixtures or leave bookings persisted';
