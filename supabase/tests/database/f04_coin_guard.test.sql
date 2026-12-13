-- F-04 defensive invariant checks. Run only on an isolated disposable database.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path = extensions,public;
select plan(4);
select ok(exists(select from pg_constraint where conrelid='public.member_stats'::regclass
    and conname='member_stats_coins_nonnegative' and contype='c' and convalidated
    and pg_get_constraintdef(oid) ~ 'coins\s*>=\s*0'),
  'F-04: validated database backstop prevents a negative coin balance');
select ok(exists(select from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='private' and p.proname='lock_coin_balance'
      and position('for update' in lower(pg_get_functiondef(p.oid)))>0),
  'F-04: existing balance is re-read under the shared balance-row lock');
select ok(position('private.lock_coin_balance(' in pg_get_functiondef('public.bail_out_miss_item(uuid)'::regprocedure)) > 0,
  'F-04: bailout checks the locked coin balance');
select ok(position('private.lock_coin_balance(' in pg_get_functiondef('public.request_pardon(uuid,uuid,date)'::regprocedure)) > 0,
  'F-04: pardon sponsorship checks the locked coin balance');
select * from finish();
rollback;
