-- F-04 defensive invariant checks. Run only on an isolated disposable database.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions,public;
select plan(23);
select ok(exists(select from pg_constraint where conrelid='public.member_stats'::regclass
    and conname='member_stats_coins_nonnegative' and condeferrable and condeferred),
  'F-04: the balance backstop allows debit-first transactions to settle');
select ok(exists(select from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='private' and p.proname='lock_coin_balance'
      and position('for update' in lower(pg_get_functiondef(p.oid)))>0),
  'F-04: existing balance is re-read under the shared balance-row lock');
select ok(position('private.lock_coin_balance(' in pg_get_functiondef('public.bail_out_miss_item(uuid)'::regprocedure)) > 0,
  'F-04: bailout checks the locked coin balance');
select ok(position('private.lock_coin_balance(' in pg_get_functiondef('public.request_pardon(uuid,uuid,date)'::regprocedure)) > 0,
  'F-04: pardon sponsorship checks the locked coin balance');

-- A single synthetic account and ordinary serial outcomes only; no app requests.
insert into auth.users(id,email) values ('f0400000-0000-4000-8000-000000000011','f04-pgtap@example.test');
insert into public.spaces(id,slug,name) values ('f0400000-0000-4000-8000-000000000012','f04-pgtap','F04 disposable assertions');
insert into public.memberships(space_id,user_id) values ('f0400000-0000-4000-8000-000000000012','f0400000-0000-4000-8000-000000000011');

create function pg_temp.f04_coin(p_key text, p_amount int) returns void language sql as $helper$
  select private.settle('coin_ledger','f0400000-0000-4000-8000-000000000012',
    'f0400000-0000-4000-8000-000000000011',p_key,p_amount,'F04 synthetic','2030-01-01');
$helper$;
create function pg_temp.f04_balance() returns int language sql as $helper$
  select coins from public.member_stats where space_id='f0400000-0000-4000-8000-000000000012'
    and user_id='f0400000-0000-4000-8000-000000000011';
$helper$;

select pg_temp.f04_coin('day:2030-01-01', 3);
select pg_temp.f04_coin('f04-fixture-spend-a', -3);
select pg_temp.f04_coin('day:2030-01-01', 0);
select pg_temp.f04_coin('day:2030-01-01', 0);
select ok(pg_temp.f04_balance()=0 and
    (select array_agg(amount order by key) from public.coin_ledger
      where space_id='f0400000-0000-4000-8000-000000000012' and key like 'day:2030-01-01:f%')=array[3],
  'F-04: full day clawback stops at zero and idempotently forgives the spent coins once');
select ok((select count(*)=1 and bool_and(details=jsonb_build_object('key','day:2030-01-01','amount',3))
      from public.audit_log where space_id='f0400000-0000-4000-8000-000000000012' and action='coins.forgiven'),
  'F-04: forgiveness has one audit receipt with the key and amount only');
select ok((private.ledger_integrity('f0400000-0000-4000-8000-000000000012')->>'ok')::boolean,
  'F-04: forgiveness leaves the scoped F-18 ledger and projection in agreement');
select pg_temp.f04_coin('day:2030-01-01', 3);
select pg_temp.f04_coin('day:2030-01-01', 3);
select ok(pg_temp.f04_balance()=0 and
    (select array_agg(amount order by key) from public.coin_ledger
      where space_id='f0400000-0000-4000-8000-000000000012' and key like 'day:2030-01-01:f%')=array[3,-3],
  'F-04: restoring a perfect day reverses forgiveness once instead of paying spent coins twice');

select pg_temp.f04_coin('day:2030-01-02', 3);
select pg_temp.f04_coin('f04-fixture-spend-b', -1);
select pg_temp.f04_coin('day:2030-01-02', 0);
select ok(pg_temp.f04_balance()=0 and
    (select amount from public.coin_ledger
      where space_id='f0400000-0000-4000-8000-000000000012' and key='day:2030-01-02:f1')=1,
  'F-04: partial clawback forgives one spent coin and collects the two unspent coins');

select pg_temp.f04_coin('buddy:fixture:2030-01-01', 1);
select pg_temp.f04_coin('f04-fixture-spend-c', -1);
select pg_temp.f04_coin('buddy:fixture:2030-01-01', 0);
select ok(pg_temp.f04_balance()=0 and
    (select amount from public.coin_ledger
      where space_id='f0400000-0000-4000-8000-000000000012' and key='buddy:fixture:2030-01-01:f1')=1,
  'F-04: buddy reward corrections use the same shortfall rule');

insert into public.miss_items(id,space_id,member_id,owner_id,day,kind,due_at,min_seconds)
values('f0400000-0000-4000-8000-000000000013','f0400000-0000-4000-8000-000000000012',
 'f0400000-0000-4000-8000-000000000011','f0400000-0000-4000-8000-000000000011','2030-01-01',
 'reflection_note', now() + interval '1 day',300);
select set_config('request.jwt.claims',jsonb_build_object('sub','f0400000-0000-4000-8000-000000000011','role','authenticated')::text,true);
select throws_ok($test$ select public.bail_out_miss_item('f0400000-0000-4000-8000-000000000013') $test$,
  'P0001','not_enough_coins','F-04: an ordinary unaffordable voluntary spend still fails cleanly');
select ok(pg_temp.f04_balance()=0 and
    not exists (select from public.coin_ledger where space_id='f0400000-0000-4000-8000-000000000012'
      and key like 'bail:f0400000-0000-4000-8000-000000000013%'),
  'F-04: a refused voluntary spend writes no ledger or forgiveness row');

select pg_temp.f04_coin('day:2030-01-03', 3);
select pg_temp.f04_coin('day:2030-01-03', 0);
select ok(pg_temp.f04_balance()=0 and
    not exists(select from public.coin_ledger where space_id='f0400000-0000-4000-8000-000000000012'
      and key like 'day:2030-01-03:f%'),
  'F-04: an unspent award is collected without forgiveness');
-- The importer appends raw legacy history and does not call settle.
insert into public.coin_ledger(space_id,user_id,amount,reason,key)
values('f0400000-0000-4000-8000-000000000012','f0400000-0000-4000-8000-000000000011',-5,'Legacy synthetic debit','f04-legacy-debit');
insert into public.coin_ledger(space_id,user_id,amount,reason,key)
values('f0400000-0000-4000-8000-000000000012','f0400000-0000-4000-8000-000000000011',10,'Legacy synthetic credit','f04-legacy-credit');
-- Force the same checks that run at commit. Valid debit-first imports pass.
set constraints public.member_stats_coins_nonnegative immediate;
select ok(pg_temp.f04_balance()=5 and
  (private.ledger_integrity('f0400000-0000-4000-8000-000000000012')->>'ok')::boolean,
  'F-04: debit-first legacy history remains importable and nets to five');

select throws_ok($test$
  update public.member_stats set coins = coins - 6
   where space_id='f0400000-0000-4000-8000-000000000012'
     and user_id='f0400000-0000-4000-8000-000000000011'
$test$, '23514', 'negative coin balance', 'a direct overdraw is refused even without the spend helper');
select throws_ok($test$
  insert into public.coin_ledger(space_id,user_id,amount,reason,key)
  values ('f0400000-0000-4000-8000-000000000012','f0400000-0000-4000-8000-000000000011',
          -6,'Synthetic unguarded debit','f04-direct-overdraw')
$test$, '23514', 'negative coin balance', 'an unguarded ledger debit cannot overdraw either');
select ok(pg_temp.f04_balance()=5 and not exists (
  select from public.coin_ledger where space_id='f0400000-0000-4000-8000-000000000012'
    and key='f04-direct-overdraw'), 'the refused debit leaves the ledger and balance unchanged');
set constraints public.member_stats_coins_nonnegative deferred;

-- Normal sequential application outcomes for two distinct obligations.
-- Concurrency is checked at the private balance-lock boundary in the separate local harness.
select pg_temp.f04_coin('f04-sequential-credit', 115);
insert into public.miss_items(id,space_id,member_id,owner_id,day,kind,due_at,min_seconds)
values('f0400000-0000-4000-8000-000000000014','f0400000-0000-4000-8000-000000000012',
 'f0400000-0000-4000-8000-000000000011','f0400000-0000-4000-8000-000000000011','2030-01-02',
 'reflection_note', now() + interval '1 day',300);
select is(public.bail_out_miss_item('f0400000-0000-4000-8000-000000000013'),100,
  'F-04: an eligible reflection item can still be paid with coins');
select throws_ok($test$ select public.bail_out_miss_item('f0400000-0000-4000-8000-000000000014') $test$,
  'P0001','not_enough_coins','F-04: another eligible item uses the remaining balance');
select ok(pg_temp.f04_balance()=20 and
  (select status='bailed_out' from public.miss_items where id='f0400000-0000-4000-8000-000000000013') and
  (select status='open' from public.miss_items where id='f0400000-0000-4000-8000-000000000014'),
  'F-04: the first item is settled, the second stays open, and the remaining balance matches');

insert into auth.users (id,email)
select ('f0400000-0000-4000-8000-0000000000'||x)::uuid,'f04-panel-'||x||'@example.test'
from unnest(array['21','22','23','24']) x;
update public.profiles set gender='sister' where id::text like 'f0400000-%';
insert into public.space_settings (space_id,standin_pardon)
values ('f0400000-0000-4000-8000-000000000012',true)
on conflict (space_id) do update set standin_pardon=excluded.standin_pardon;
insert into public.memberships (space_id,user_id)
select 'f0400000-0000-4000-8000-000000000012',id
from auth.users where id::text in (select 'f0400000-0000-4000-8000-0000000000'||x from unnest(array['21','22','23','24']) x);
insert into public.buddy_families (id,space_id,name)
values ('f0400000-0000-4000-8000-000000000025','f0400000-0000-4000-8000-000000000012','F04 fictional family');
insert into public.buddy_pairs (space_id,family_id,member_a,member_b,kind,started_on)
values ('f0400000-0000-4000-8000-000000000012','f0400000-0000-4000-8000-000000000025',
 'f0400000-0000-4000-8000-000000000011','f0400000-0000-4000-8000-000000000021','buddy','2030-01-01');
insert into public.pardon_reviewers (space_id,user_id)
select 'f0400000-0000-4000-8000-000000000012',('f0400000-0000-4000-8000-0000000000'||x)::uuid
from unnest(array['22','23','24']) x;
select set_config('wmt.test_now','2030-01-04 09:00+00',true);
insert into public.day_results (space_id,user_id,day,status,tasks_total,tasks_done,pct)
values ('f0400000-0000-4000-8000-000000000012','f0400000-0000-4000-8000-000000000021','2030-01-03','missed',4,1,25);
select lives_ok($test$ select public.request_pardon('f0400000-0000-4000-8000-000000000012',
  'f0400000-0000-4000-8000-000000000021','2030-01-03') $test$,
  'F-04: an eligible sponsor can use the remaining coins to request a pardon');
select ok(pg_temp.f04_balance()=10 and (select count(*)=1 from public.coin_ledger
  where space_id='f0400000-0000-4000-8000-000000000012' and key like 'pardon:%' and amount=-10),
  'F-04: a valid sponsorship records exactly one ten-coin expense');
select ok((private.ledger_integrity('f0400000-0000-4000-8000-000000000012')->>'ok')::boolean,
  'F-04: ordinary bail-out and pardon spending keep the ledger reconciled');

select * from finish();
rollback;
