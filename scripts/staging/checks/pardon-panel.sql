\set ON_ERROR_STOP on
-- The staging workflow checks the exact project ref before connecting.
-- All fixtures belong to a new isolated space and the entire proof rolls back.
-- Never reuse an existing account or write to the WMT space.
begin isolation level repeatable read;
set local statement_timeout = '60s';
set local lock_timeout = '10s';

insert into auth.users (id, instance_id, aud, role, email, email_confirmed_at, created_at, updated_at)
select ('d0600000-0000-4000-8000-0000000000' || suffix)::uuid,
  '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
  'wmt-staging-' || name || '@example.test', now(), now(), now()
from (values ('e1','pardon-member'), ('e2','pardon-buddy'),
  ('c1','reviewer1'), ('c2','reviewer2'), ('c3','reviewer3'), ('c4','reviewer4'), ('c5','reviewer5')) f(suffix,name);

update public.profiles set gender = 'sister'
where id in (select id from auth.users where id::text like 'd0600000-%'
  and email in ('wmt-staging-pardon-member@example.test','wmt-staging-pardon-buddy@example.test',
    'wmt-staging-reviewer1@example.test','wmt-staging-reviewer2@example.test','wmt-staging-reviewer3@example.test',
    'wmt-staging-reviewer4@example.test','wmt-staging-reviewer5@example.test'));
insert into public.spaces (id, slug, name)
values ('d0600000-0000-4000-8000-0000000000a1', 'staging-d06-pardon-proof', 'Synthetic pardon proof');
insert into public.space_settings (space_id) values ('d0600000-0000-4000-8000-0000000000a1');

select (now() at time zone 'Africa/Lagos')::date - 2 as day1,
       (now() at time zone 'Africa/Lagos')::date - 1 as day2 \gset
insert into public.memberships (space_id, user_id, created_at)
select 'd0600000-0000-4000-8000-0000000000a1', ('d0600000-0000-4000-8000-0000000000' || suffix)::uuid, now() - interval '90 days'
from unnest(array['e1','e2','c1','c2','c3','c4','c5']) suffix;
insert into public.buddy_families (id, space_id, name)
values ('d0600000-0000-4000-8000-0000000000f1','d0600000-0000-4000-8000-0000000000a1','Synthetic family');
insert into public.buddy_pairs (space_id,family_id,member_a,member_b,kind,started_on)
values ('d0600000-0000-4000-8000-0000000000a1','d0600000-0000-4000-8000-0000000000f1',
'd0600000-0000-4000-8000-0000000000e1','d0600000-0000-4000-8000-0000000000e2','buddy',:'day1'::date - 1);
insert into public.pardon_reviewers (space_id,user_id)
select 'd0600000-0000-4000-8000-0000000000a1', ('d0600000-0000-4000-8000-0000000000c' || n)::uuid from generate_series(1,5) n;
insert into public.coin_ledger (space_id,user_id,amount,reason,key)
values ('d0600000-0000-4000-8000-0000000000a1','d0600000-0000-4000-8000-0000000000e2',25,'Synthetic test','staging-d06-coins');

-- Real RPCs and auth claims, following database tests 17 and 64.
insert into public.day_results (space_id,user_id,day,status,tasks_total,tasks_done,pct)
select 'd0600000-0000-4000-8000-0000000000a1','d0600000-0000-4000-8000-0000000000e1',day,'missed',4,1,25
from unnest(array[:'day1'::date,:'day2'::date]) day;

create function pg_temp.act_as(p_user text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub','d0600000-0000-4000-8000-0000000000'||p_user,'role','authenticated')::text,true);
  execute 'set local role authenticated';
end $$;
create function pg_temp.check_ok(p_ok boolean,p_label text) returns text language plpgsql as $$
begin
  if p_ok is distinct from true then raise exception 'FAIL: %',p_label; end if;
  return 'PASS: '||p_label;
end $$;
create function pg_temp.expect_error(p_sql text,p_message text) returns text language plpgsql as $$
begin
  begin
    execute p_sql;
  exception when sqlstate 'P0001' then
    if sqlerrm = p_message then return 'PASS: '||p_message||' denied'; end if;
    raise;
  end;
  raise exception 'Expected denial: %',p_message;
end $$;

select pg_temp.act_as('e1') is null as ignored \gset
select pg_temp.expect_error(format('select public.request_pardon(%L,%L,%L)',
  'd0600000-0000-4000-8000-0000000000a1','d0600000-0000-4000-8000-0000000000e1',:'day1'),'own_pardon');
reset role;

select pg_temp.act_as('e2') is null as ignored \gset
select public.request_pardon('d0600000-0000-4000-8000-0000000000a1','d0600000-0000-4000-8000-0000000000e1',:'day1') as req1 \gset
reset role;
select pg_temp.check_ok((select coins=15 from public.member_stats where space_id='d0600000-0000-4000-8000-0000000000a1' and user_id='d0600000-0000-4000-8000-0000000000e2'),'sponsor paid 10 coins');

-- Put the buddy on the panel just for the conflict check; eligible voters remain exactly five.
insert into public.pardon_reviewers (space_id,user_id) values
('d0600000-0000-4000-8000-0000000000a1','d0600000-0000-4000-8000-0000000000e2');
select pg_temp.act_as('e2') is null as ignored \gset
select pg_temp.expect_error(format('select public.vote_pardon(%L,true)',:'req1'),'own_buddy');
reset role;
update public.pardon_reviewers set active=false where space_id='d0600000-0000-4000-8000-0000000000a1' and user_id='d0600000-0000-4000-8000-0000000000e2';

select pg_temp.act_as('c1') is null as ignored \gset
select pg_temp.check_ok(public.vote_pardon(:'req1',true)='open','one yes stays open');
reset role;
select pg_temp.act_as('c2') is null as ignored \gset
select pg_temp.check_ok(public.vote_pardon(:'req1',true)='open','two yes votes do not grant');
reset role;
select pg_temp.act_as('c3') is null as ignored \gset
select pg_temp.check_ok(public.vote_pardon(:'req1',true)='granted','three yes votes grant');
reset role;
select pg_temp.check_ok((select status='granted' from public.pardon_requests where id=:'req1'),'grant persisted inside proof');
select pg_temp.check_ok((select coins=30 from public.member_stats where space_id='d0600000-0000-4000-8000-0000000000a1' and user_id='d0600000-0000-4000-8000-0000000000e2'),'grant returns 10 plus 5');

select pg_temp.act_as('e2') is null as ignored \gset
select public.request_pardon('d0600000-0000-4000-8000-0000000000a1','d0600000-0000-4000-8000-0000000000e1',:'day2') as req2 \gset
reset role;
select pg_temp.act_as('c1') is null as ignored \gset
select pg_temp.check_ok(public.vote_pardon(:'req2',true)='open','rejection case first yes');
reset role;
select pg_temp.act_as('c2') is null as ignored \gset
select pg_temp.check_ok(public.vote_pardon(:'req2',true)='open','rejection case second yes');
reset role;
select pg_temp.act_as('c3') is null as ignored \gset
select pg_temp.check_ok(public.vote_pardon(:'req2',false)='open','two yes one no stays open');
reset role;
select pg_temp.act_as('c4') is null as ignored \gset
select pg_temp.check_ok(public.vote_pardon(:'req2',false)='open','two yes two no stays open');
reset role;
select pg_temp.act_as('c5') is null as ignored \gset
select pg_temp.check_ok(public.vote_pardon(:'req2',false)='rejected','three no votes reject');
reset role;
select pg_temp.check_ok((select status='rejected' from public.pardon_requests where id=:'req2'),'rejection persisted inside proof');
select pg_temp.check_ok((select coins=20 from public.member_stats where space_id='d0600000-0000-4000-8000-0000000000a1' and user_id='d0600000-0000-4000-8000-0000000000e2'),'rejected request refunds nothing');
rollback;
select 'PASS: transaction rolled back; no fixtures, votes, or notifications persisted';
