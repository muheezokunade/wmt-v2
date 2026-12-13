-- F-18 financial integrity: immutable before/after read-only detector cases on ephemeral DB.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=extensions,public;
select plan(5);
insert into auth.users(id,email) values
  ('f1800000-0000-4000-8000-000000000001','f18-a@example.test'),
  ('f1800000-0000-4000-8000-000000000002','f18-b@example.test'),
  ('f1800000-0000-4000-8000-000000000003','f18-c@example.test'),
  ('f1800000-0000-4000-8000-000000000004','f18-d@example.test');
insert into public.spaces(id,slug,name) values ('f1800000-0000-4000-8000-000000000005','f18-local-only','F18 disposable');
insert into public.memberships(space_id,user_id)
select 'f1800000-0000-4000-8000-000000000005',id from auth.users where email like 'f18-_%@example.test';
insert into public.coin_ledger(space_id,user_id,amount,reason,key) values
  ('f1800000-0000-4000-8000-000000000005','f1800000-0000-4000-8000-000000000001',120,'F18 test seed','f18-a'),
  ('f1800000-0000-4000-8000-000000000005','f1800000-0000-4000-8000-000000000002',70,'F18 test seed','f18-b'),
  ('f1800000-0000-4000-8000-000000000005','f1800000-0000-4000-8000-000000000003',30,'F18 test seed','f18-c');
insert into public.xp_ledger(space_id,user_id,amount,reason,key) values
  ('f1800000-0000-4000-8000-000000000005','f1800000-0000-4000-8000-000000000002',9,'F18 test seed','f18-xp');

create function pg_temp.f18_report() returns jsonb language plpgsql as $$
declare v_report jsonb;
begin
  if to_regprocedure('private.ledger_integrity(uuid)') is null then return null; end if;
  execute 'select private.ledger_integrity($1)' into v_report using 'f1800000-0000-4000-8000-000000000005'::uuid;
  return v_report;
end $$;
select is(pg_temp.f18_report()->>'coin_mismatches','0','F-18: ledger-backed balances are clean');
update public.member_stats set coins=coins+1 where space_id='f1800000-0000-4000-8000-000000000005' and user_id='f1800000-0000-4000-8000-000000000001';
update public.member_stats set user_id='f1800000-0000-4000-8000-000000000004'
 where space_id='f1800000-0000-4000-8000-000000000005' and user_id='f1800000-0000-4000-8000-000000000003';
update public.member_stats set xp=xp+1 where space_id='f1800000-0000-4000-8000-000000000005' and user_id='f1800000-0000-4000-8000-000000000002';
select is(pg_temp.f18_report()->>'coin_mismatches','3','F-18: per-member coin drift is counted, even where net drift cancels');
select is(pg_temp.f18_report()->>'missing_stats','1','F-18: ledger-only account is not hidden by a projection-first join');
select is(pg_temp.f18_report()->>'xp_mismatches','1','F-18: XP projection mismatch is detected');
select ok(coalesce((select not has_function_privilege('anon',oid,'EXECUTE') and not has_function_privilege('authenticated',oid,'EXECUTE')
  from pg_proc where oid=to_regprocedure('private.ledger_integrity(uuid)')),false),'F-18: member and anonymous roles cannot call integrity checker');
select * from finish();
rollback;
